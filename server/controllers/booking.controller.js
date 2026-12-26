import { BookingModel } from "../models/booking.model.js";
import { CustomerModel } from "../models/customer.model.js";
import { AvailabilityModel } from "../models/availability.model.js";
import { checkSlotAvailability } from "./availability.controller.js";
import { sendEmail } from "../utils/sendEmail.js";
import { YachtModel } from "../models/yacht.model.js";
import { sendNotification } from "../services/notification.service.js";
import { EmployeeModel } from "../models/employee.model.js";
import { BookingHistoryModel } from "../models/bookingHistory.model.js";
import { logBooking, diffText } from "../services/bookingHistory.service.js";
import { syncDayLayout } from "../utils/daySlots.js";
import { autoConvertLeadsForBooking } from "./lead.controller.js";
import {
  notifyBookingStatus,
  notifyBookingUpdated,
  snapshot,
} from "../services/bookingWhatsApp.service.js";

// "Update" (no WhatsApp) vs "Update & Notify": the Update Booking page sends skipWhatsApp: true for a plain update
const silentRequested = (req) => req.body?.skipWhatsApp === true || req.body?.skipWhatsApp === "true";

export const createBooking = async (req, res, next) => {
  try {
    const {
      yachtId,
      date,
      startTime,
      endTime,
      customerId,
      quotedAmount,
      numPeople,
      onBehalfEmployeeId,
      extraDetails,
      companyNote,
      tokenAmount,
      bookingStatus: incomingBookingStatus,
      sailingHours,
      anchoringHours,
      calculatedAmount,
      skipWhatsApp,
    } = req.body;

    console.log("inc booking body : ", req.body);
    console.log("incomingBookingStatus:", incomingBookingStatus);
    const loggedInEmployeeId = req.user.id;
    let employeeId = loggedInEmployeeId;
    let createdBy = null;
    let isOnBehalf = false;

    // 1️⃣ Fetch yacht
    const yacht = await YachtModel.findById(yachtId).select("_id company name");
    if (!yacht) {
      return res.status(404).json({ success: false, message: "Yacht not found" });
    }

    console.log("Yacht", yacht);
    const companyId = yacht.company;

    // 2️⃣ Handle on-behalf logic (ADMIN ONLY)
    if (
      req.user.type === "admin" &&
      onBehalfEmployeeId &&
      onBehalfEmployeeId !== loggedInEmployeeId
    ) {
      const targetEmployee = await EmployeeModel.findOne({
        _id: onBehalfEmployeeId,
        company: companyId,
      });

      if (!targetEmployee) {
        return res.status(403).json({
          success: false,
          message: "Invalid employee selected",
        });
      }

      createdBy = loggedInEmployeeId;
      employeeId = onBehalfEmployeeId;
      isOnBehalf = true;

      console.log("On behalf of", isOnBehalf);
    }

    // 3️⃣ Booking & trip status
    let bookingStatus = "pending";
    let tripStatus = "pending";

    if (req.user.type === "admin") {
      bookingStatus =
        incomingBookingStatus === "confirmed" ? "confirmed" : "pending";
      tripStatus = bookingStatus === "confirmed" ? "initiated" : "pending";
    }
    // everyone else (agent / staff) creates a PENDING booking; an admin confirms it

    // 4️⃣ Trip end datetime
    const [year, month, day] = date.split("-");
    const [endHour, endMinute] = endTime.split(":");
    const tripEnd = new Date(year, month - 1, day, endHour, endMinute);


    // Reject bookings for past date/time
    const [startHour, startMinute] = startTime.split(":");
    const tripStart = new Date(year, month - 1, day, Number(startHour), Number(startMinute));
    if (tripStart < new Date()) {
      return res.status(400).json({
        success: false,
        message: "Cannot create a booking for a past date or time.",
      });
    }
    console.log("Before avail");
    // 5️⃣ Slot availability (NOW correct employeeId)
    const { available, conflictSlot, reason } = await checkSlotAvailability({
      yachtId,
      date,
      startTime,
      endTime,
      employeeId,
      userType: req.user.type,
    });

    if (!available) {
      return res.status(400).json({ success: false, message: reason });
    }
    console.log("avail ", available);

    // 6️⃣ Create booking
    const booking = await BookingModel.create({
      customerId,
      employeeId,
      createdBy,
      isOnBehalf,
      yachtId,
      company: companyId,
      date,
      startTime,
      endTime,
      quotedAmount,
      pendingAmount: quotedAmount,
      status: bookingStatus,
      tripStatus,
      numPeople,
      extraDetails,
      ...(companyNote !== undefined && { companyNote: String(companyNote).trim() }),
      ...(tokenAmount && { tokenAmount: Number(tokenAmount) }),
      ...(sailingHours != null && { sailingHours: Number(sailingHours) }),
      ...(anchoringHours != null && { anchoringHours: Number(anchoringHours) }),
      ...(calculatedAmount != null && { calculatedAmount: Number(calculatedAmount) }),
    });
    console.log("booking", booking);

    // 7️⃣ Update availability
    if (conflictSlot) {
      conflictSlot.status = "booked";
      conflictSlot.appliedBy = employeeId;
      conflictSlot.bookingId = booking._id;
      conflictSlot.deleteAfter = tripEnd;
      await conflictSlot.save();
    } else {
      await AvailabilityModel.create({
        yachtId,
        date,
        startTime,
        endTime,
        status: "booked",
        appliedBy: employeeId,
        bookingId: booking._id,
        deleteAfter: tripEnd,
      });
    }

    // 8️⃣ Keep the day's slot layout in line with this booking's exact times
    //    (server-side, so it does not depend on the client's stale copy).
    try {
      await syncDayLayout(yachtId, date);
    } catch (syncErr) {
      console.error("syncDayLayout failed (booking still created):", syncErr);
    }

    let roles;
    let title;
    if (bookingStatus === "confirmed") {
      roles = ["onsite"];
      title = "Booking CONFIRMED";
    } else {
      roles = ["admin", "onsite"];
      title = "Booking PENDING";
    }

    await sendNotification({
      company: companyId,
      roles: roles,
      title: title,
      message: `${yacht.name}\n${date} ${startTime} – ${endTime}`,
      type: "booking_created",
      bookingId: booking._id,
      excludeUserId: req.user.id,
    });

    // WhatsApp: first message to the customer, pending or confirmed (waits ~30s so the
    // advance payment recorded right after creation is included).
    // (skipped when the user chose "Create" without WhatsApp)
    if (!skipWhatsApp) notifyBookingStatus(booking._id, { initial: true });

    // Auto-convert any open lead in this company with a matching customer phone number
    let convertedLeadsCount = 0;
    try {
      const cust = await CustomerModel.findById(customerId).select("contact alternateContact").lean();
      convertedLeadsCount = await autoConvertLeadsForBooking(req, {
        companyId,
        phones: [cust?.contact, cust?.alternateContact].filter(Boolean),
        booking,
      });
    } catch (leadErr) {
      console.error("Auto-convert matching lead failed (booking still created):", leadErr);
    }

    logBooking(req, booking, "created", `Booking created as ${booking.status}`);
    res.status(201).json({ success: true, booking, convertedLeadsCount });
  } catch (err) {
    console.error("Create booking error:", err);
    next(err);
  }
};

// Used for updating status
export const updateBooking = async (req, res, next) => {
  try {
    const { transactionId, amount, status } = req.body;
    const bookingId = req.params.id;

    if (!transactionId) {
      return res.status(400).json({ error: "transactionId is required" });
    }

    const booking = await BookingModel.findById(bookingId);
    if (!booking) return res.status(404).json({ error: "Booking not found" });

    // ✅ determine tripStatus
    let tripStatus = booking.tripStatus;

    if (status === "cancelled") {
      tripStatus = "cancelled";
    } else if (status === "confirmed") {
      const bookingEnd = new Date(
        `${booking.date.toISOString().split("T")[0]}T${booking.endTime}`
      );
      tripStatus = bookingEnd < new Date() ? "success" : "initiated";
    }

    const updatedBooking = await BookingModel.findByIdAndUpdate(
      bookingId,
      {
        $push: { transactionId },
        pendingAmount: Math.max(booking.pendingAmount - amount, 0),
        ...(status && { status }),
        tripStatus,
      },
      { new: true }
    ).populate("customerId employeeId transactionId");

    // WhatsApp: only on a real status change
    if (status && status !== booking.status && !silentRequested(req)) {
      notifyBookingStatus(bookingId, { waitForPayment: status === "confirmed" });
    }

    const parts = [];
    if (status && status !== booking.status) parts.push(`Status: ${booking.status} → ${status}`);
    if (amount) parts.push(`Payment ₹${Number(amount).toLocaleString("en-IN")} recorded`);
    logBooking(req, booking, status && status !== booking.status ? "status" : "payment", parts.join("; "));

    return res.status(200).json(updatedBooking);
  } catch (error) {
    next(error);
  }
};

// Staff (onsite) see: today's/past (and completed) bookings, next 7 days (Upcoming), New Today (created today IST),
// all pending & cancelled bookings, and any booking they created themselves — never other people's further-future confirmed bookings.
const IST_OFFSET_MS = 5.5 * 3600 * 1000;
const getIstVisibilityBounds = () => {
  const todayStr = new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);
  const startOfTodayIST = new Date(`${todayStr}T00:00:00+05:30`);
  const startOfTodayBookingUTC = new Date(`${todayStr}T00:00:00.000Z`);
  const startOfAfter7DaysBookingUTC = new Date(startOfTodayBookingUTC.getTime() + 8 * 86400000);
  return { startOfTodayIST, startOfAfter7DaysBookingUTC };
};
const staffCanSee = (user, booking) => {
  if (user.type !== "onsite") return true;
  if (String(booking.employeeId?._id || booking.employeeId) === String(user.id)) return true;
  if (booking.status === "pending" || booking.status === "cancelled") return true;
  const { startOfTodayIST, startOfAfter7DaysBookingUTC } = getIstVisibilityBounds();
  if (booking.createdAt && new Date(booking.createdAt) >= startOfTodayIST) return true;
  return Boolean(booking.date && new Date(booking.date) < startOfAfter7DaysBookingUTC);
};

export const getBookings = async (req, res) => {
  try {
    const { date, status, employeeId: filterEmployee } = req.query;

    const { company, id: loggedInEmployeeId, type } = req.user;

    const filter = { company };

    // 📅 DATE FILTER
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    if (date) {
      const start = new Date(date);
      const end = new Date(date);
      end.setDate(end.getDate() + 1);
      filter.date = { $gte: start, $lt: end };
    } else {
      filter.date = { $gte: today };
    }

    // 📌 STATUS FILTER
    if (status) {
      filter.status = status;
    }

    // EMPLOYEE FILTER
    if (filterEmployee) filter.employeeId = filterEmployee;

    // 🔐 ROLE-BASED ACCESS CONTROL
    if (type === "backdesk") {
      filter.employeeId = loggedInEmployeeId;
    }
    if (type === "onsite") {
      const { startOfTodayIST, startOfAfter7DaysBookingUTC } = getIstVisibilityBounds();
      filter.$and = [
        {
          $or: [
            { date: { $lt: startOfAfter7DaysBookingUTC } },
            { createdAt: { $gte: startOfTodayIST } },
            { status: { $in: ["pending", "cancelled"] } },
            { employeeId: loggedInEmployeeId },
          ],
        },
      ];
    }

    const bookings = await BookingModel.find(filter)
      .populate("yachtId", "name boardingLocation contactPersonName contactPersonNumber")
      .populate("customerId", "name contact email alternateContact")
      .populate("employeeId", "name type")
      .populate("company", "name disclaimer")
      .populate("transactionIds")
      .sort({ date: 1, startTime: 1 });

    // ⏱ AUTO UPDATE tripStatus (response level)
    const now = new Date();
    const updatedBookings = bookings.map((b) => {
      const bookingEnd = new Date(
        `${b.date.toISOString().split("T")[0]}T${b.endTime}`
      );

      let tripStatus = b.tripStatus;
      if (b.status === "cancelled") tripStatus = "cancelled";
      else if (b.status === "confirmed" && bookingEnd < now)
        tripStatus = "success";
      else if (b.status === "confirmed") tripStatus = "initiated";
      else tripStatus = "pending";

      return {
        ...b.toObject(),
        tripStatus,
      };
    });

    res.json({ success: true, bookings: updatedBookings });
  } catch (error) {
    console.error("❌ Error fetching bookings:", error);
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getBookingById = async (req, res) => {
  try {
    const booking = await BookingModel.findById(req.params.id).populate(
      "customerId employeeId transactionId"
    );

    if (!booking) {
      return res.status(404).json({ error: "Booking not found" });
    }

    // 🔐 Backdesk access restriction
    if (
      req.user.type === "backdesk" &&
      booking.employeeId._id.toString() !== req.user.id
    ) {
      return res.status(403).json({
        error: "You are not allowed to view this booking",
      });
    }
    if (!staffCanSee(req.user, booking)) {
      return res.status(403).json({ error: "You are not allowed to view this future booking" });
    }

    res.json(booking);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

export const getPublicBookingByTicket = async (req, res) => {
  try {
    const { id } = req.params;
    const ticketNo = id;
    console.log("tkt : ", ticketNo);
    if (!ticketNo || ticketNo.length !== 5) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid ticket number" });
    }

    const ticket = ticketNo.toUpperCase();
    console.log("Searching ticket:", ticket);

    // 1️⃣ Try new system (FAST)
    let booking = await BookingModel.findOne({ ticketNo: ticket })
      .select("-companyNote")
      .populate("yachtId", "name boardingLocation contactPersonName contactPersonNumber")
      .populate("company : ", "name disclaimer")
      .populate("customerId", "name contact email alternateContact")
      .populate("employeeId", "name type");

    if (booking) {
      return res.json({ success: true, booking });
    }

    // 2️⃣ Fallback for old bookings
    const fallback = await BookingModel.aggregate([
      { $addFields: { idStr: { $toString: "$_id" } } },
      { $match: { idStr: { $regex: `${ticket}$`, $options: "i" } } },
      { $limit: 1 },
    ]);

    if (!fallback.length) {
      return res
        .status(404)
        .json({ success: false, message: "Booking not found" });
    }

    booking = await BookingModel.findById(fallback[0]._id)
      .select("-companyNote")
      .populate("yachtId", "name boardingLocation contactPersonName contactPersonNumber")
      .populate("company : ", "name disclaimer")
      .populate("customerId", "name contact email alternateContact")
      .populate("employeeId", "name type");

    if (!booking) {
      return res
        .status(404)
        .json({ success: false, message: "Booking not found" });
    }

    console.log("Fallback booking found:", booking._id);

    res.json({ success: true, booking });
  } catch (err) {
    console.error("Error in getPublicBookingByTicket:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// Used to update YachtRelatedInfo
export const updateBookingYachtInfo = async (req, res, next) => {
  try {
    const { bookingId } = req.params;
    const { yachtId, date, startTime, endTime } = req.body;

    // 1️⃣ Fetch booking
    const booking = await BookingModel.findById(bookingId);
    if (!booking) {
      return res
        .status(404)
        .json({ success: false, message: "Booking not found" });
    }

    // 2️⃣ Fetch yacht
    const yacht = await YachtModel.findById(yachtId).select("_id company name");
    if (!yacht) {
      return res
        .status(404)
        .json({ success: false, message: "Yacht not found" });
    }

    // 3️⃣ Permission check (basic)
    if (
      req.user.type !== "admin" &&
      booking.employeeId.toString() !== req.user.id
    ) {
      return res
        .status(403)
        .json({ success: false, message: "Unauthorized" });
    }

    // 4️⃣ Trip end datetime
    const [year, month, day] = date.split("-");
    const [endHour, endMinute] = endTime.split(":");
    const tripEnd = new Date(year, month - 1, day, endHour, endMinute);


    // Reject reschedule to a past date/time
    const [startHourU, startMinuteU] = startTime.split(":");
    const tripStartU = new Date(year, month - 1, day, Number(startHourU), Number(startMinuteU));
    if (tripStartU < new Date()) {
      return res.status(400).json({
        success: false,
        message: "Cannot reschedule a booking to a past date or time.",
      });
    }
    // 5️⃣ Check slot availability (ignore current booking)
    const { available, conflictSlot, reason } = await checkSlotAvailability({
      yachtId,
      date,
      startTime,
      endTime,
      employeeId: booking.employeeId,
      ignoreBookingId: booking._id,
    });

    if (!available) {
      return res.status(400).json({ success: false, message: reason });
    }

    // Snapshot BEFORE we change anything (used for the WhatsApp "what changed")
    const oldYacht = await YachtModel.findById(booking.yachtId).select("name").lean();
    const waBefore = snapshot(booking, oldYacht?.name);

    // 6️⃣ Remove old availability slot
    await AvailabilityModel.findOneAndDelete({
      bookingId: booking._id,
    });

    // 7️⃣ Update booking
    booking.yachtId = yachtId;
    booking.company = yacht.company;
    booking.date = date;
    booking.startTime = startTime;
    booking.endTime = endTime;

    await booking.save();

    // 8️⃣ Create or update new availability slot
    if (conflictSlot) {
      conflictSlot.status = "booked";
      conflictSlot.appliedBy = booking.employeeId;
      conflictSlot.bookingId = booking._id;
      conflictSlot.deleteAfter = tripEnd;
      await conflictSlot.save();
    } else {
      await AvailabilityModel.create({
        yachtId,
        date,
        startTime,
        endTime,
        status: "booked",
        appliedBy: booking.employeeId,
        bookingId: booking._id,
        deleteAfter: tripEnd,
      });
    }

    try {
      await syncDayLayout(yachtId, date);
    } catch (syncErr) {
      console.error("syncDayLayout failed (booking still updated):", syncErr);
    }

    // WhatsApp: yacht / date / time change (no message if nothing really changed)
    if (!silentRequested(req)) notifyBookingUpdated(booking._id, waBefore, snapshot(booking, yacht.name));

    logBooking(req, booking, "rescheduled", diffText(waBefore, snapshot(booking, yacht.name), [["yachtName", "Yacht"], ["date", "Date"], ["startTime", "Start"], ["endTime", "End"]]));

    res.status(200).json({
      success: true,
      message: "Booking updated successfully",
      booking,
    });
  } catch (err) {
    console.error("Update booking error:", err);
    next(err);
  }
};

export const updateBookingExtraDetails = async (req, res, next) => {
  try {
    const { bookingId } = req.params;
    const { extraDetails, numPeople, onBehalfEmployeeId, companyNote } = req.body;

    console.log("Extra update is called");

    if (
      extraDetails === undefined &&
      numPeople === undefined &&
      onBehalfEmployeeId === undefined &&
      companyNote === undefined
    ) {
      return res
        .status(400)
        .json({ success: false, message: "Extra details, PAX, Company Note, or On Behalf employee required" });
    }

    // 1️⃣ Fetch booking
    const booking = await BookingModel.findById(bookingId);
    if (!booking) {
      return res
        .status(404)
        .json({ success: false, message: "Booking not found" });
    }

    let agentDiff = "";
    if (onBehalfEmployeeId !== undefined) {
      if (req.user.type !== "admin") {
        return res.status(403).json({
          success: false,
          message: "Only admin can update On Behalf Of",
        });
      }

      const targetEmployee = await EmployeeModel.findOne({
        _id: onBehalfEmployeeId,
        company: booking.company,
      }).select("_id name type");

      if (!targetEmployee) {
        return res.status(403).json({
          success: false,
          message: "Invalid employee selected",
        });
      }

      const prevEmpId = String(booking.employeeId || "");
      const nextEmpId = String(targetEmployee._id);
      if (prevEmpId !== nextEmpId) {
        const prevEmp = prevEmpId
          ? await EmployeeModel.findById(prevEmpId).select("name").lean()
          : null;
        booking.employeeId = targetEmployee._id;
        if (nextEmpId !== String(req.user.id)) {
          booking.createdBy = booking.createdBy || req.user.id;
          booking.isOnBehalf = true;
        } else {
          booking.createdBy = null;
          booking.isOnBehalf = false;
        }
        await AvailabilityModel.updateOne(
          { bookingId: booking._id },
          { $set: { appliedBy: targetEmployee._id } }
        );
        agentDiff = `Agent: ${prevEmp?.name || "Unknown"} → ${targetEmployee.name}`;
      }
    }

    const waBefore = snapshot(booking);
    const prevCompanyNote = String(booking.companyNote || "");
    if (extraDetails !== undefined) booking.extraDetails = extraDetails;
    if (numPeople !== undefined) booking.numPeople = Number(numPeople);
    if (companyNote !== undefined) booking.companyNote = String(companyNote).trim();
    await booking.save();
    await booking.populate("employeeId", "name type");

    // WhatsApp: group size / inclusions changed (internal agent reassignment and companyNote do not notify customer)
    if (
      (extraDetails !== undefined || numPeople !== undefined) &&
      !silentRequested(req)
    ) {
      notifyBookingUpdated(booking._id, waBefore, snapshot(booking));
    }

    const detailDiff = diffText(
      { ...waBefore, companyNote: prevCompanyNote },
      { ...snapshot(booking), companyNote: String(booking.companyNote || "") },
      [
        ["numPeople", "Guests"],
        ["extraDetails", "Extra details", "edited"],
        ["companyNote", "Company note", "edited"],
      ]
    );
    const historyNote = [detailDiff, agentDiff].filter(Boolean).join("; ");
    logBooking(req, booking, "details", historyNote);

    res.status(200).json({
      success: true,
      message: "Booking details updated successfully",
      booking,
    });
  } catch (err) {
    console.error("Update extra details error:", err);
    next(err);
  }
};

// -------------------------
// Admin-only: Update Booking Amounts
// PATCH /bookings/:bookingId/amounts
// -------------------------
export const updateBookingAmounts = async (req, res, next) => {
  try {
    const { bookingId } = req.params;

    // 1️⃣ Admin only guard
    if (req.user.type !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Only admin can update booking amounts",
      });
    }

    const { quotedAmount, tokenAmount } = req.body;

    // 2️⃣ At least one field must be provided
    if (quotedAmount === undefined && tokenAmount === undefined) {
      return res.status(400).json({
        success: false,
        message: "Provide at least quotedAmount or tokenAmount to update",
      });
    }

    // 3️⃣ Validate values if provided
    if (quotedAmount !== undefined && Number(quotedAmount) <= 0) {
      return res.status(400).json({
        success: false,
        message: "quotedAmount must be greater than 0",
      });
    }

    if (tokenAmount !== undefined && Number(tokenAmount) < 0) {
      return res.status(400).json({
        success: false,
        message: "tokenAmount cannot be negative",
      });
    }

    // 4️⃣ Fetch booking with transactions
    const booking = await BookingModel.findById(bookingId).populate(
      "transactionIds"
    );

    if (!booking) {
      return res
        .status(404)
        .json({ success: false, message: "Booking not found" });
    }

    // 5️⃣ Block edit if cancelled
    if (booking.status === "cancelled") {
      return res.status(400).json({
        success: false,
        message: "Cannot update amounts for a cancelled booking",
      });
    }

    const waBefore = snapshot(booking);

    // 6️⃣ Calculate totalPaid from existing transactions
    const totalPaid = booking.transactionIds.reduce((sum, txn) => {
      return sum + (txn.amount || 0);
    }, 0);

    // 7️⃣ If quotedAmount is being changed, recalculate pendingAmount
    if (quotedAmount !== undefined) {
      const newQuotedAmount = Number(quotedAmount);

      // Cannot set quotedAmount less than what's already paid
      if (newQuotedAmount < totalPaid) {
        return res.status(400).json({
          success: false,
          message: `quotedAmount cannot be less than total already paid (₹${totalPaid})`,
        });
      }

      booking.quotedAmount = newQuotedAmount;
      booking.pendingAmount = newQuotedAmount - totalPaid;
    }

    // 8️⃣ Update tokenAmount independently (just a reference target, no recalculation)
    if (tokenAmount !== undefined) {
      booking.tokenAmount = Number(tokenAmount);
    }

    await booking.save();

    // WhatsApp: price / token edit (off unless WA_NOTIFY_AMOUNTS=true)
    if (!silentRequested(req)) notifyBookingUpdated(booking._id, waBefore, snapshot(booking));

    // 9️⃣ Return fully populated booking
    const updatedBooking = await BookingModel.findById(bookingId)
      .populate("customerId", "name contact email")
      .populate("employeeId", "name type")
      .populate("transactionIds")
      .populate("yachtId", "name")
      .populate("company", "name");

    logBooking(req, booking, "amounts", diffText(waBefore, snapshot(booking), [["quotedAmount", "Quoted", "money"], ["tokenAmount", "Token", "money"]]));

    return res.status(200).json({
      success: true,
      message: "Booking amounts updated successfully",
      totalPaid,
      booking: updatedBooking,
    });
  } catch (err) {
    console.error("updateBookingAmounts error:", err);
    next(err);
  }
};
// ─────────────────────────────────────────────────────────────────────────────
// GET /bookings/past  — past bookings for the Reports page
//   Query params:
//     startDate  YYYY-MM-DD  (default: 30 days ago)
//     endDate    YYYY-MM-DD  (default: yesterday)
//     status     pending | confirmed | cancelled
//     yachtId    ObjectId
// ─────────────────────────────────────────────────────────────────────────────
export const getPastBookings = async (req, res) => {
  try {
    const { startDate, endDate, status, yachtId } = req.query;
    const { company, id: loggedInEmployeeId, type } = req.user;

    // Build date range — default last 30 days, no upper cap (future dates allowed)
    const defaultStart = new Date();
    defaultStart.setDate(defaultStart.getDate() - 30);
    defaultStart.setHours(0, 0, 0, 0);

    const from = startDate ? new Date(startDate) : defaultStart;

    const dateFilter = { $gte: from };
    if (endDate) {
      const to = new Date(endDate);
      to.setDate(to.getDate() + 1); // inclusive
      dateFilter.$lt = to;
    }

    const filter = {
      company,
      date: dateFilter,
    };

    if (status) filter.status = status;
    if (yachtId) filter.yachtId = yachtId;

    // Backdesk only sees their own bookings
    if (type === "backdesk") {
      filter.employeeId = loggedInEmployeeId;
    }

    const bookings = await BookingModel.find(filter)
      .populate("yachtId", "name boardingLocation contactPersonName contactPersonNumber runningCost")
      .populate("customerId", "name contact email alternateContact")
      .populate("employeeId", "name type")
      .populate("company", "name disclaimer")
      .populate("transactionIds")
      .sort({ date: -1, startTime: -1 }); // newest first for reports

    // Derive tripStatus at response time (same logic as getBookings)
    const nowMs = Date.now();
    const result = bookings.map((b) => {
      const bookingEnd = new Date(`${b.date.toISOString().split("T")[0]}T${b.endTime}+05:30`);
      let tripStatus;
      if (b.status === "cancelled")                            tripStatus = "cancelled";
      else if (b.status === "confirmed" && bookingEnd < nowMs) tripStatus = "success";
      else if (b.status === "confirmed")                       tripStatus = "initiated";
      else                                                     tripStatus = "pending";

      return { ...b.toObject(), tripStatus };
    });

    res.json({ success: true, bookings: result, total: result.length });
  } catch (error) {
    console.error("❌ Error fetching past bookings:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};
// -------------------------
// Settle / Un-settle a booking (Reports page)
// PATCH /bookings/:bookingId/settle
// Body: { settledAmount: number } to settle, or { settledAmount: null } to unsettle
// -------------------------
export const settleBooking = async (req, res, next) => {
  try {
    const { bookingId } = req.params;
    const { settledAmount } = req.body;

    const booking = await BookingModel.findById(bookingId);
    if (!booking) return res.status(404).json({ success: false, message: "Booking not found" });

    if (settledAmount === null || settledAmount === undefined) {
      // Un-settle
      booking.settledAmount = null;
    } else {
      const amt = Number(settledAmount);
      if (isNaN(amt) || amt < 0) return res.status(400).json({ success: false, message: "Invalid amount" });
      booking.settledAmount = amt;
    }

    await booking.save();
    logBooking(req, booking, "settled", booking.settledAmount === null ? "Un-settled" : `Settled ₹${Number(booking.settledAmount).toLocaleString("en-IN")}`);
    res.json({ success: true, booking });
  } catch (err) {
    next(err);
  }
};

/* ───────────── history: who did what on a booking ───────────── */
export const getBookingHistory = async (req, res, next) => {
  try {
    const booking = await BookingModel.findById(req.params.id).select("employeeId company date").lean();
    if (!booking) return res.status(404).json({ error: "Booking not found" });

    const mine = [].concat(req.user.company || []).map(String);
    if (!mine.includes(String(booking.company))) return res.status(403).json({ error: "Not allowed" });
    if (req.user.type === "backdesk" && String(booking.employeeId) !== String(req.user.id)) {
      return res.status(403).json({ error: "You are not allowed to view this booking" });
    }
    if (!staffCanSee(req.user, booking)) return res.status(403).json({ error: "Not allowed" });

    const history = await BookingHistoryModel.find({ booking: booking._id }).sort({ at: -1 }).limit(200).lean();
    res.json({ success: true, history });
  } catch (err) {
    next(err);
  }
};


/* ───────────── dashboard numbers: counts only, no booking details ─────────────
   Staff cannot list future bookings, but their dashboard still shows correct totals. */
export const getBookingStats = async (req, res, next) => {
  try {
    const { company, id, type } = req.user;
    const IST = 5.5 * 3600 * 1000;
    const ymd = (d) => new Date(d.getTime() + IST).toISOString().slice(0, 10);
    const now = new Date();
    const todayStr = ymd(now);
    const next7Str = ymd(new Date(now.getTime() + 7 * 86400000));
    const monthStr = todayStr.slice(0, 7);

    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const filter = { company, date: { $gte: start } }; // same set the bookings list uses
    if (type === "backdesk") filter.employeeId = id;

    const rows = await BookingModel.find(filter).select("date endTime status createdAt").lean();

    const s = { today: 0, upcoming7Days: 0, month: 0, createdToday: 0, confirmed: 0, pending: 0, cancelled: 0, completed: 0 };
    rows.forEach((b) => {
      if (b.status === "cancelled") { s.cancelled++; return; }
      const bd = b.date.toISOString().slice(0, 10);
      const done = !!b.endTime && new Date(`${bd}T${b.endTime}:00+05:30`) < now;
      if (done) s.completed++;
      if (bd === todayStr) s.today++;
      if (!done && bd > todayStr && bd <= next7Str) s.upcoming7Days++;
      if (!done && bd.slice(0, 7) === monthStr) s.month++;
      if (ymd(new Date(b.createdAt)) === todayStr) s.createdToday++;
      if (!done && b.status === "confirmed") s.confirmed++;
      if (!done && b.status === "pending") s.pending++;
    });
    res.json({ success: true, stats: s });
  } catch (err) {
    next(err);
  }
};
