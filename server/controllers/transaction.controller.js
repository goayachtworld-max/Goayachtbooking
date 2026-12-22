import mongoose from "mongoose";
import { TransactionModel } from "../models/transaction.model.js";
import { BookingModel } from "../models/booking.model.js";
import { deleteAvailabilityForBooking } from "./availability.controller.js";
import { EmployeeModel } from "../models/employee.model.js";
import { sendNotification } from "../services/notification.service.js";
import { notifyBookingStatus } from "../services/bookingWhatsApp.service.js";
import { logBooking } from "../services/bookingHistory.service.js";

const isTripCompletedIST = (b) => {
  if (!b?.date || !b?.endTime) return false;
  const ymd = b.date instanceof Date ? b.date.toISOString().split("T")[0] : String(b.date).split("T")[0];
  return new Date(`${ymd}T${b.endTime}:00+05:30`) < new Date();
};

export const createTransactionAndUpdateBooking = async (req, res, next) => {
  const session = await mongoose.startSession();

  let transaction = null;
  let populatedBooking = null;
  let statusBefore = null; // booking.status before this request (to detect a real cancellation)

  const { bookingId, type, amount, paymentProof, status, skipWhatsApp, note } = req.body;

  // Staff are view-only, except:
  // 1) recording advance payment on a booking they JUST created (< 10 min)
  // 2) recording payment / confirming status on a completed, non-cancelled company booking
  if (req.user.type === "onsite") {
    const own = await BookingModel.findById(bookingId)
      .select("employeeId createdAt company status date endTime")
      .lean();
    const justCreated = own && Date.now() - new Date(own.createdAt).getTime() < 10 * 60 * 1000;
    const isInitialAdvance =
      type === "advance" && !status && own && String(own.employeeId) === String(req.user.id) && justCreated;
    const isCompletedTripPayment =
      own &&
      (req.user.company || []).map(String).includes(String(own.company)) &&
      own.status !== "cancelled" &&
      isTripCompletedIST(own) &&
      (!status || status === "confirmed" || status === own.status);

    if (!isInitialAdvance && !isCompletedTripPayment) {
      session.endSession();
      return res.status(403).json({ success: false, message: "Staff have view-only access to bookings" });
    }
  }
  const incStatus = req.body.status;
  try {
    session.startTransaction();

    const employeeId = req.user.id;
    // -----------------------------
    // 1️⃣ CREATE TRANSACTION
    // -----------------------------
    if (amount > 0) {
      const created = await TransactionModel.create(
        [
          {
            bookingId,
            type,
            employeeId,
            amount,
            note: typeof note === "string" ? note.trim() : "",
            paymentProof: req.cloudinaryUrl || paymentProof,
            date: new Date().toISOString(),
          },
        ],
        { session }
      );

      transaction = created[0];
    }

    // -----------------------------
    // 2️⃣ UPDATE BOOKING
    // -----------------------------
    const booking = await BookingModel.findById(bookingId).session(session);

    if (!booking) {
      throw new Error("Booking not found");
    }

    const updatedPendingAmount = booking.pendingAmount - amount;
    if (updatedPendingAmount < 0) {
      throw new Error("Amount cannot exceed pending amount");
    }

    statusBefore = booking.status;

    if (status) {
      booking.status = status;
    }

    booking.pendingAmount = updatedPendingAmount;

    if (transaction) {
      booking.transactionIds.push(transaction._id);
    }

    await booking.save({ session });

    // -----------------------------
    // 3️⃣ DELETE AVAILABILITY IF CANCELLED
    // -----------------------------
    if (booking.status === "cancelled") {
      await deleteAvailabilityForBooking(booking, session);
    }

    // -----------------------------
    // 4️⃣ POPULATE BOOKING
    // -----------------------------
    populatedBooking = await BookingModel.findById(booking._id)
      .populate("customerId")
      .populate("employeeId")
      .populate("transactionIds")
      .populate("company")
      .populate("yachtId")
      .session(session);

    // -----------------------------
    // 5️⃣ COMMIT TRANSACTION
    // -----------------------------
    await session.commitTransaction();
    session.endSession();

  } catch (error) {
    if (session.inTransaction()) {
      await session.abortTransaction();
    }
    session.endSession();
    return next(error);
  }

  // ====================================================
  // 🚫 OUTSIDE TRANSACTION (SIDE EFFECTS ONLY)
  // ====================================================

  // history: the payment, and the status change it caused (if any)
  logBooking(
    req,
    populatedBooking,
    "payment",
    `${type} payment ₹${Number(amount).toLocaleString("en-IN")} recorded` +
      (transaction?.note ? ` (${transaction.note})` : "") +
      (populatedBooking?.status && populatedBooking.status !== statusBefore ? `; Status: ${statusBefore} → ${populatedBooking.status}` : "")
  );

  // WhatsApp: customer gets a message only when this request really changed the status
  // (not when Create Booking was used without WhatsApp: its advance payment must stay silent too)
  if (!skipWhatsApp && populatedBooking?.status && populatedBooking.status !== statusBefore) {
    notifyBookingStatus(populatedBooking._id, {
      waitForPayment: populatedBooking.status === "confirmed",
    });
  }

  try {
    if (incStatus) {
      const bookingCreator = await EmployeeModel.findById(
        populatedBooking.employeeId
      ).select("type name");

      if (
        bookingCreator?.type === "backdesk" &&
        (req.user.type === "admin" || req.user.type === "onsite")
      ) {
        let formattedUserType = "Admin"
        if(req.user.type === "onsite"){
          formattedUserType = "Staff"
        }
        const date = new Date(populatedBooking.date);
        const formattedDate = date.toISOString().split('T')[0];
        await sendNotification({
          company: populatedBooking.company,
          roles: ["onsite"],
          recipientUserId: bookingCreator._id,
          title: `Booking ${incStatus.toUpperCase()}`,
          message: `${populatedBooking.yachtId.name}
${formattedDate} ${populatedBooking.startTime} – ${populatedBooking.endTime}`,
          type: "booking_status_updated",
          bookingId: populatedBooking._id,
          excludeUserId: req.user.id,
        });

      }
    }
  } catch (notifyError) {
    console.error("⚠️ Notification error:", notifyError.message);
  }

  // -----------------------------
  // 6️⃣ SEND RESPONSE
  // -----------------------------
  return res.status(201).json({
    success: true,
    message: "Transaction created & booking updated successfully",
    transaction,
    booking: populatedBooking,
  });
};


export const createTransaction = async (req, res, next) => {
  try {
    const employeeId = req.user.id; // ✅ take employeeId from authMiddleware token
    const { bookingId, amount, type, paymentProof, note } = req.body;

    // ✅ Create Transaction
    const transaction = await TransactionModel.create({
      bookingId,
      type,
      amount,
      note: typeof note === "string" ? note.trim() : "",
      paymentProof: req.cloudinaryUrl || paymentProof,
      employeeId,
      date: new Date(),
    });

    // ✅ Update Booking pending amount + add transaction reference
    const updatedBooking = await BookingModel.findByIdAndUpdate(
      bookingId,
      {
        $push: { transactionIds: transaction._id },
        $inc: { pendingAmount: -amount },
      },
      { new: true }
    ).populate("customerId employeeId transactionIds");

    logBooking(req, updatedBooking, "payment", `${req.body.type || "payment"} payment ₹${Number(amount).toLocaleString("en-IN")} recorded`);

    res.status(201).json({
      success: true,
      transaction,
      updatedBooking,
    });
  } catch (error) {
    next(error);
  }
};

export const getTransactions = async (req, res) => {
  try {
    const transactions = await TransactionModel.find().populate("employeeId");
    res.json(transactions);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

export const getTransactionById = async (req, res) => {
  try {
    const transaction = await TransactionModel.findById(req.params.id).populate("employeeId");
    if (!transaction) return res.status(404).json({ error: "Transaction not found" });
    res.json(transaction);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

export const updateTransaction = async (req, res, next) => {
  console.log("🔵 [updateTransaction] HIT — params:", req.params, "body:", req.body);
  try {
    const { id } = req.params;
    const { amount: incomingAmount, note: incomingNote } = req.body;

    // 1️⃣ Fetch transaction
    const transaction = await TransactionModel.findById(id);
    if (!transaction) {
      return res.status(404).json({ error: "Transaction not found" });
    }

    const oldAmount = transaction.amount;
    const oldNote   = transaction.note || "";
    const newAmount = incomingAmount !== undefined && incomingAmount !== null ? Number(incomingAmount) : oldAmount;

    if (isNaN(newAmount) || newAmount < 0) {
      return res.status(400).json({ error: "Invalid amount" });
    }

    const diff = newAmount - oldAmount;

    // 2️⃣ Fetch booking
    const booking = await BookingModel.findById(transaction.bookingId);
    if (!booking) {
      return res.status(404).json({ error: "Booking not found" });
    }

    const newPending = booking.pendingAmount - diff;
    if (newPending < 0) {
      return res.status(400).json({ error: "Edited amount would exceed the quoted amount" });
    }

    // 3️⃣ Save transaction
    transaction.amount = newAmount;
    if (incomingNote !== undefined) {
      transaction.note = String(incomingNote).trim().slice(0, 300);
    }
    const savedTxn = await transaction.save();

    // 4️⃣ Update booking
    const updatedBooking = await BookingModel.findByIdAndUpdate(
      transaction.bookingId,
      { $inc: { pendingAmount: -diff } },
      { new: true }
    );

    const logParts = [];
    if (diff !== 0) {
      logParts.push(`Payment edited: ₹${Number(oldAmount).toLocaleString("en-IN")} → ₹${Number(newAmount).toLocaleString("en-IN")}`);
    }
    if (incomingNote !== undefined && savedTxn.note !== oldNote) {
      logParts.push(savedTxn.note ? `Payment note: ${savedTxn.note}` : "Payment note cleared");
    }
    if (logParts.length) {
      logBooking(req, updatedBooking, "payment", logParts.join("; "));
    }

    return res.status(200).json({
      success: true,
      message: "Transaction updated successfully",
      transaction: savedTxn,
      newPendingAmount: updatedBooking?.pendingAmount,
    });

  } catch (error) {
    console.log("🔴 [updateTransaction] CAUGHT ERROR:", error.message, error.stack);
    return next(error);
  }
};