import React, { useEffect, useState, useRef, useMemo } from "react";
import { INCLUSIONS, DEFAULT_INCLUSIONS, PAID_NAMES, PAID_ADDONS } from "../utils/addons";
import { useLocation, useNavigate } from "react-router-dom";
import BookingDatePicker from "../components/BookingDatePicker";
import { createBookingAPI } from "../services/operations/bookingAPI";
import {
  createCustomerAPI,
  getCustomerByContactAPI,
  searchCustomersByNameAPI,
} from "../services/operations/customerAPI";
import { getAllYachtsAPI, updateDaySlots } from "../services/operations/yautAPI";
import { adjustSlots } from "../utils/slotEngine";
import { toast } from "react-hot-toast";
import { createTransactionAndUpdateBooking } from "../services/operations/transactionAPI";
import { getEmployeesForBookingAPI } from "../services/operations/employeeAPI";
import YachtSelect from "../components/YachtSelect";
import { convertLeadAPI, checkLeadDuplicateAPI } from "../services/operations/leadAPI";
import { formatBookingDate } from "../utils/formatDate";

function CreateBooking() {
  const navigate = useNavigate();
  const location = useLocation();
  const prefill = location.state || {};


  const user = JSON.parse(localStorage.getItem("user"));
  const isAdmin = user?.type === "admin";
  const [formData, setFormData] = useState({
    name: prefill.leadName || "",
    contact: prefill.leadContact || "",
    govtId: "",
    email: prefill.leadEmail || "",
    yachtId: prefill.yachtId || "",
    totalAmount: prefill.leadAmount ? String(prefill.leadAmount) : "",
    date: prefill.date || "",
    startTime: prefill.startTime || "",
    endTime: prefill.endTime || "",
    numPeople: prefill.leadPax ? String(prefill.leadPax) : "",
    advanceAmount: "",
    advanceNote: "",
    onBehalfEmployeeId: user?._id,
    extraDetails: "",
    bookingStatus: (location.state?.source === "bookings") ? "pending" : (isAdmin ? "confirmed" : "pending"),
    tokenAmount: ""
  });

  // Quotation mode: coming from Bookings page AND status is pending
  const isQuotation = prefill.source === "bookings" && formData.bookingStatus !== "confirmed";

  const [yachts, setYachts] = useState([]);
  const [startTimeOptions, setStartTimeOptions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [runningCost, setRunningCost] = useState(0);
  const [runningCostMargin, setRunningCostMargin] = useState(0);

  const [customerSuggestions, setCustomerSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [crossLeadWarn, setCrossLeadWarn] = useState("");
  const [crossBookingWarn, setCrossBookingWarn] = useState("");
  const crossCheckReqRef = useRef(0);
  const typingTimeoutRef = useRef(null);
  const sendWaRef = useRef(false); // which submit button was pressed: false = create only, true = create + WhatsApp
  const originalSlotRef = useRef({ start: "", end: "" }); // stores the clean slot times before any custom override
  const [employees, setEmployees] = useState([]);
  const [showExtraDetails, setShowExtraDetails] = useState(!!prefill.leadNotes);
  const [
    customTimeEnabled, setCustomTimeEnabled] = useState(false);
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [daySlotList, setDaySlotList] = useState([]);
  const [selectedSlotIndex, setSelectedSlotIndex] = useState(-1);

  // Dynamic pricing
  const [sailingHours, setSailingHours] = useState("");
  const [anchoringHours, setAnchoringHours] = useState("");
  const [calculatedAmount, setCalculatedAmount] = useState(null);
  const [calculatedSettleAmount, setCalculatedSettleAmount] = useState(null);

  const extraOptions = { inclusions: INCLUSIONS, paidServices: PAID_NAMES };

  const [selectedExtras, setSelectedExtras] = useState(DEFAULT_INCLUSIONS);

  const [manualNotes, setManualNotes] = useState(prefill.leadNotes || "");
  const [companyNote, setCompanyNote] = useState("");

  const handleExtraToggle = (label) => {
    setSelectedExtras((prev) =>
      prev.includes(label)
        ? prev.filter((i) => i !== label)
        : [...prev, label]
    );
  };


  useEffect(() => {
    if (!isAdmin) return;

    const fetchEmployees = async () => {
      const token = localStorage.getItem("authToken");
      const res = await getEmployeesForBookingAPI(token);
      setEmployees(res?.data?.employees || []);
    };

    fetchEmployees();
  }, []);


  const hhmmToMinutes = (time = "00:00") => {
    const [h, m] = time.split(":").map(Number);
    return h * 60 + m;
  };

  // Given a total slot duration and a yacht's default split, return proportional sailing/anchoring hours.
  // Falls back to 50/50 if no defaults are set.
  const splitHoursForSlot = (totalHrs, yacht) => {
    const fmt = (v) => v % 1 === 0 ? String(v) : parseFloat(v.toFixed(2)).toString();
    const defSail = parseFloat(yacht?.defaultSailingHours);
    const defAnch = parseFloat(yacht?.defaultAnchoringHours);
    const hasDefaults = !isNaN(defSail) && !isNaN(defAnch) && (defSail + defAnch) > 0;
    if (hasDefaults) {
      const defTotal = defSail + defAnch;
      const sailRatio = defSail / defTotal;
      const sailHrs = parseFloat((totalHrs * sailRatio).toFixed(2));
      const anchHrs = parseFloat((totalHrs - sailHrs).toFixed(2));
      return { sailing: fmt(sailHrs), anchoring: fmt(anchHrs) };
    }
    // Fallback: 50/50
    const half = totalHrs / 2;
    return { sailing: fmt(half), anchoring: fmt(totalHrs - half) };
  };

  // Total slot duration in hours (decimal), e.g. 3.0 for a 3-hr slot
  const slotTotalHours = useMemo(() => {
    const start = customTimeEnabled ? customStart : formData.startTime;
    const end = customTimeEnabled ? customEnd : formData.endTime;
    if (!start || !end) return 0;
    const diff = hhmmToMinutes(end) - hhmmToMinutes(start);
    return diff > 0 ? diff / 60 : 0;
  }, [formData.startTime, formData.endTime, customStart, customEnd, customTimeEnabled]);

  // Auto-populate sailing/anchoring hours when arriving with prefilled slot data
  // (e.g. from Calendar view). Runs once yachts have loaded and prefill has start+end times.
  useEffect(() => {
    if (!prefill.startTime || !prefill.endTime || !prefill.yachtId) return;
    if (!yachts.length) return;
    // Only auto-fill if not already set (don't override manual edits)
    if (sailingHours !== "" || anchoringHours !== "") return;
    const yacht = yachts.find((y) => (y.id || y._id) === prefill.yachtId);
    if (!yacht) return;
    const totalMins = hhmmToMinutes(prefill.endTime) - hhmmToMinutes(prefill.startTime);
    const totalHrs = totalMins / 60;
    if (totalHrs <= 0) return;
    const { sailing, anchoring } = splitHoursForSlot(totalHrs, yacht);
    setSailingHours(sailing);
    setAnchoringHours(anchoring);
  }, [yachts]);

  // Auto-calculate price whenever hours or yacht changes
  useEffect(() => {
    const yacht = yachts.find((y) => (y.id || y._id) === formData.yachtId);
    if (!yacht) return;
    const sHrs = parseFloat(sailingHours) || 0;
    const aHrs = parseFloat(anchoringHours) || 0;
    if (sHrs === 0 && aHrs === 0) { setCalculatedAmount(null); return; }
    const calc = (sHrs * ((yacht.sailingCost || 0) + (yacht.sailingMargin || 0))) + (aHrs * ((yacht.anchorageCost || 0) + (yacht.anchorageMargin || 0)));
    setCalculatedAmount(calc);
    const calcSettle = (sHrs * (yacht.sailingCost || 0)) + (aHrs * (yacht.anchorageCost || 0));
    setCalculatedSettleAmount(calcSettle);

    // Pre-fill total amount only if it hasn't been manually touched
    setFormData((p) => ({ ...p, totalAmount: String(Math.round(calc)) }));
  }, [sailingHours, anchoringHours, formData.yachtId, yachts]);

  // Check if a slot overlaps any existing booking for the selected yacht/date
  const isSlotBooked = (slot, bookings) => {
    if (!bookings?.length) return false;
    const slotStart = hhmmToMinutes(slot.start);
    const slotEnd = hhmmToMinutes(slot.end);
    return bookings.some((b) => {
      const bStart = hhmmToMinutes(b.startTime);
      const bEnd = hhmmToMinutes(b.endTime);
      return slotStart < bEnd && slotEnd > bStart;
    });
  };

  // Check if custom start/end collides with any booking (excluding the slot's own time)
  const isCustomTimeColliding = (start, end, bookings) => {
    if (!start || !end || !bookings?.length) return false;
    const s = hhmmToMinutes(start);
    const e = hhmmToMinutes(end);
    if (e <= s) return false;
    return bookings.some((b) => {
      const bStart = hhmmToMinutes(b.startTime);
      const bEnd = hhmmToMinutes(b.endTime);
      return s < bEnd && e > bStart;
    });
  };

  const to12Hour = (time24) => {
    if (!time24) return "";
    let [hour, minute] = time24.split(":").map(Number);
    hour = hour % 24;
    const period = hour >= 12 ? "PM" : "AM";
    const hour12 = hour % 12 === 0 ? 12 : hour % 12;
    return `${hour12}:${String(minute).padStart(2, "0")} ${period}`;
  };

  // Fetch yachts
  useEffect(() => {
    const fetchYachts = async () => {
      try {
        const token = localStorage.getItem("authToken");
        const date = formData.date;
        const res = await getAllYachtsAPI(token, date);
        const yachtList = Array.isArray(res?.data?.yachts)
          ? res.data.yachts
          : [];
        setYachts(yachtList);
      } catch (err) {
        console.error("Failed to fetch yachts:", err);
      }
    };
    if (formData.date) fetchYachts();
  }, [formData.date]);

  const buildSlotsForYacht = (yacht, selectedDate) => {
    if (!yacht) return [];

    const sailStart = yacht.sailStartTime;
    const sailEnd = yacht.sailEndTime;
    const durationRaw = yacht.slotDurationMinutes || yacht.duration;
    const specialSlots = yacht.specialSlots || [];

    const timeToMin = (t) => {
      if (!t) return 0;
      const [h, m] = t.split(":").map(Number);
      return h * 60 + m;
    };

    const minToTime = (m) => {
      const h = Math.floor(m / 60);
      const mm = m % 60;
      return `${String(h).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
    };

    const slotsForDate = yacht.slots?.find(
      (slotGroup) =>
        new Date(slotGroup.date).toDateString() ===
        new Date(selectedDate).toDateString()
    );

    if (slotsForDate && slotsForDate.slots?.length > 0) {
      return slotsForDate.slots
        .map((s) => ({ start: s.start, end: s.end }))
        .sort((a, b) => timeToMin(a.start) - timeToMin(b.start));
    }

    let duration = 0;
    if (typeof durationRaw === "string" && durationRaw.includes(":")) {
      const [h, m] = durationRaw.split(":").map(Number);
      duration = h * 60 + (m || 0);
    } else {
      duration = Number(durationRaw);
    }

    const startMin = timeToMin(sailStart);
    let endMin = timeToMin(sailEnd);
    const specialMins = specialSlots.map(timeToMin).sort((a, b) => a - b);

    if (endMin <= startMin) endMin += 24 * 60;
    if (sailEnd === "00:00") endMin = 24 * 60 - 1;

    const slots = [];
    let cursor = startMin;

    while (cursor < endMin) {
      const next = cursor + duration;
      const hit = specialMins.find((sp) => sp > cursor && sp < next);

      if (hit) {
        slots.push({ start: cursor, end: hit });
        cursor = hit;
      } else {
        slots.push({ start: cursor, end: next });
        cursor = next;
      }
    }

    return slots.map((s) => ({
      start: minToTime(s.start),
      end: minToTime(s.end),
    }));
  };

  useEffect(() => {
    const selectedYacht = yachts.find((y) => (y.id || y._id) === formData.yachtId);
    if (!selectedYacht) {
      setStartTimeOptions([]);
      return;
    }

    setRunningCost(selectedYacht.runningCost || 0);

    const slots = buildSlotsForYacht(selectedYacht, formData.date);
    const slotsWithStatus = slots.map((slot) => ({
      ...slot,
      isBooked: isSlotBooked(slot, selectedYacht.bookings),
    }));
    setStartTimeOptions(slotsWithStatus);
    // keep full list for slot adjustment — tagged with `type` so adjustSlots()
    // can refuse to move/trim a slot that is already booked
    setDaySlotList(
      slots.map((s) => ({
        ...s,
        type: isSlotBooked(s, selectedYacht.bookings) ? "booked" : "free",
      }))
    );

    if (formData.startTime) {
      const match = slots.find((s) => s.start === formData.startTime);
      if (match) {
        setFormData((p) => ({ ...p, endTime: match.end }));
        // Auto-populate sailing/anchoring hours from prefilled slot
        const totalMins = hhmmToMinutes(match.end) - hhmmToMinutes(match.start);
        const totalHrs = totalMins / 60;
        if (totalHrs > 0 && sailingHours === "" && anchoringHours === "") {
          const { sailing, anchoring } = splitHoursForSlot(totalHrs, selectedYacht);
          setSailingHours(sailing);
          setAnchoringHours(anchoring);
        }
      }
    }
  }, [formData.yachtId, yachts, formData.date]);

  useEffect(() => {
    const close = () => setShowSuggestions(false);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);


  const handleChange = (e) => {
    const { name, value } = e.target;
    const updatedValue = name === "contact" ? value.replace(/\s/g, "") : value;
    if (name === "yachtId" || name === "date") {
      setCustomTimeEnabled(false);
      setCustomStart("");
      setCustomEnd("");
      originalSlotRef.current = { start: "", end: "" };
      setSailingHours("");
      setAnchoringHours("");
      setCalculatedAmount(null);
      setCalculatedSettleAmount(null);
      setFormData((p) => ({
        ...p,
        [name]: updatedValue,
        startTime: "",
        endTime: "",
      }));
    } else {
      setFormData((p) => ({
        ...p,
        [name]: updatedValue,
      }));
    }
  };

  const handleStartSelect = (e) => {
    const start = e.target.value;
    const slot = startTimeOptions.find((s) => s.start === start);
    const idx = startTimeOptions.findIndex((s) => s.start === start);

    // Always reset custom mode when a new slot is picked
    setCustomTimeEnabled(false);
    setSelectedSlotIndex(idx);

    const slotStart = start;
    const slotEnd = slot ? slot.end : "";

    // Store original slot so Cancel can always restore cleanly
    originalSlotRef.current = { start: slotStart, end: slotEnd };

    // Seed custom fields with slot times (so Edit opens pre-filled correctly)
    setCustomStart(slotStart);
    setCustomEnd(slotEnd);
    setCalculatedAmount(null);
    setCalculatedSettleAmount(null);

    // Prefill sailing/anchoring using yacht's default ratio (falls back to 50/50)
    if (slot) {
      const totalMins = hhmmToMinutes(slotEnd) - hhmmToMinutes(slotStart);
      const totalHrs = totalMins / 60;
      const yacht = yachts.find((y) => (y.id || y._id) === formData.yachtId);
      const { sailing, anchoring } = splitHoursForSlot(totalHrs, yacht);
      setSailingHours(sailing);
      setAnchoringHours(anchoring);
    } else {
      setSailingHours("");
      setAnchoringHours("");
    }

    setFormData((p) => ({
      ...p,
      startTime: slotStart,
      endTime: slotEnd,
    }));
  };

  const isAmountInvalid =
    formData.totalAmount &&
    runningCost &&
    Number(formData.totalAmount) < runningCost;

  const activeTokenValue = isQuotation ? formData.tokenAmount : formData.advanceAmount;
  const activeTokenNum = Number(activeTokenValue);
  const totalAmountNum = Number(formData.totalAmount);
  const isTokenNegative =
    activeTokenValue !== "" && !Number.isNaN(activeTokenNum) && activeTokenNum < 0;
  const isTokenExceedsTotal =
    activeTokenValue !== "" &&
    !Number.isNaN(activeTokenNum) &&
    activeTokenNum > 0 &&
    (formData.totalAmount === "" || (!Number.isNaN(totalAmountNum) && activeTokenNum > totalAmountNum));
  const tokenErrorMsg = isTokenNegative
    ? "⚠ Amount cannot be negative"
    : isTokenExceedsTotal
      ? formData.totalAmount !== ""
        ? `⚠ ${isQuotation ? "Token amount" : "Advance"} cannot exceed booking amount ₹${totalAmountNum.toLocaleString("en-IN")}`
        : `⚠ Enter booking amount before adding ${isQuotation ? "token amount" : "advance"}`
      : "";

  const isCapacityExceeded =
    formData.numPeople &&
    yachts.find((y) => (y.id || y._id) === formData.yachtId)?.capacity &&
    Number(formData.numPeople) >
    yachts.find((y) => (y.id || y._id) === formData.yachtId).capacity;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      const token = localStorage.getItem("authToken");
      // Recompute fresh inside handler — avoids stale closure from render
      const isQuotationNow = prefill.source === "bookings" && formData.bookingStatus !== "confirmed";

      const rawTokenInput = isQuotationNow ? formData.tokenAmount : formData.advanceAmount;
      if (rawTokenInput !== "") {
        const tokenNum = Number(rawTokenInput);
        const totalNum = Number(formData.totalAmount || 0);
        if (tokenNum < 0) {
          setError(`${isQuotationNow ? "Token amount" : "Advance"} cannot be negative.`);
          setLoading(false);
          return;
        }
        if (tokenNum > totalNum) {
          setError(
            `${isQuotationNow ? "Token amount" : "Advance"} (₹${tokenNum.toLocaleString("en-IN")}) cannot exceed booking amount (₹${totalNum.toLocaleString("en-IN")}).`
          );
          setLoading(false);
          return;
        }
      }

      const selectedYacht = yachts.find((y) => (y.id || y._id) === formData.yachtId);
      if (!selectedYacht) {
        alert("Please select a yacht first.");
        setLoading(false);
        return;
      }

      const { data } = await getCustomerByContactAPI(formData.contact, token);
      let customerId = data.customer?._id;

      if (!data.customer) {
        const payload = new FormData();
        for (let key in formData) payload.append(key, formData[key]);
        const res = await createCustomerAPI(payload, token);
        if (res?.data?.success) toast.success("New Customer Created!");
        customerId = res?.data?._id;
      }

      const extraDetails = `
Inclusions / Services:
${selectedExtras.map((i) => `- ${i}`).join("\n")}

${manualNotes ? `Notes:\n${manualNotes}` : ""}
`.trim();

      const bookingPayload = {
        customerId,
        employeeId: user?._id,
        yachtId: formData.yachtId,
        date: formData.date,
        startTime: formData.startTime,
        endTime: formData.endTime,
        quotedAmount: Number(formData.totalAmount),
        numPeople: Number(formData.numPeople),
        onBehalfEmployeeId: formData.onBehalfEmployeeId || null,
        extraDetails,
        ...(companyNote.trim() && { companyNote: companyNote.trim() }),
        ...(isAdmin && { bookingStatus: formData.bookingStatus }),
        ...(isQuotationNow && formData.tokenAmount && { tokenAmount: Number(formData.tokenAmount) }),
        // Dynamic pricing breakdown
        ...(sailingHours !== "" && { sailingHours: parseFloat(sailingHours) }),
        ...(anchoringHours !== "" && { anchoringHours: parseFloat(anchoringHours) }),
        ...(calculatedAmount !== null && { calculatedAmount }),
      };

      console.log("Booking payload : ", bookingPayload)

      // Guard: sailing + anchoring must add up to total slot hours
      const finalStartForCalc = customTimeEnabled ? customStart : formData.startTime;
      const finalEndForCalc = customTimeEnabled ? customEnd : formData.endTime;
      if (finalStartForCalc && finalEndForCalc) {
        const slotHrs = (hhmmToMinutes(finalEndForCalc) - hhmmToMinutes(finalStartForCalc)) / 60;
        const sHrs = parseFloat(sailingHours) || 0;
        const aHrs = parseFloat(anchoringHours) || 0;
        if (Math.abs(sHrs + aHrs - slotHrs) > 0.001) {
          setError(`Sailing + Anchoring hours must add up to ${slotHrs % 1 === 0 ? slotHrs : slotHrs.toFixed(1)} hrs (currently ${(sHrs + aHrs).toFixed(1)} hrs).`);
          setLoading(false);
          return;
        }
      }

      // Resolve final start/end: use custom if enabled, else use slot selection
      const finalStartTime = customTimeEnabled ? customStart : formData.startTime;
      const finalEndTime = customTimeEnabled ? customEnd : formData.endTime;

      // Guard: block submit if custom time is invalid
      if (customTimeEnabled) {
        if (hhmmToMinutes(finalStartTime) >= hhmmToMinutes(finalEndTime)) {
          setError("End time must be after start time.");
          setLoading(false);
          return;
        }
        const yacht = yachts.find((y) => (y.id || y._id) === formData.yachtId);
        if (isCustomTimeColliding(finalStartTime, finalEndTime, yacht?.bookings)) {
          setError("Custom time overlaps an existing booking. Please choose a different time.");
          setLoading(false);
          return;
        }
      }

      // Update payload with resolved times
      bookingPayload.startTime = finalStartTime;
      bookingPayload.endTime = finalEndTime;
      const skipWhatsApp = !sendWaRef.current;
      bookingPayload.skipWhatsApp = skipWhatsApp; // confirmed, pending and quotation all get the choice

      const response = await createBookingAPI(bookingPayload, token);
      const booking = response.data.booking;

      // Booking exists now. Tidy the day's slot layout around the custom time.
      // The server already keeps the booked range intact in the layout, so a
      // failure here must not look like a failed booking.
      try {
        const originalSlot = startTimeOptions[selectedSlotIndex];
        const isTimeEdited = customTimeEnabled && originalSlot &&
          (finalStartTime !== originalSlot.start || finalEndTime !== originalSlot.end);

        if (isTimeEdited && selectedSlotIndex >= 0) {
          const updatedSlots = adjustSlots({
            allSlots: daySlotList,
            targetIndex: selectedSlotIndex,
            newStart: finalStartTime,
            newEnd: finalEndTime,
            durationMinutes: hhmmToMinutes(
              yachts.find((y) => (y.id || y._id) === formData.yachtId)?.slotDurationMinutes ||
              yachts.find((y) => (y.id || y._id) === formData.yachtId)?.duration || "120"
            ),
          });
          await updateDaySlots(
            formData.yachtId,
            formData.date,
            updatedSlots.map(({ start, end }) => ({ start, end })),
            token
          );
        }
      } catch (layoutErr) {
        console.error("Slot layout tidy-up failed (booking was created):", layoutErr);
      }

      toast.success(isQuotationNow ? "Quotation created successfully!" : "Booking created successfully!");
      if (!prefill.leadId && response.data?.convertedLeadsCount > 0) {
        toast.success(
          response.data.convertedLeadsCount === 1
            ? "Matching open lead marked as Converted"
            : `${response.data.convertedLeadsCount} matching open leads marked as Converted`
        );
      }

      // Only trigger transaction for normal bookings, NOT quotations
      if (!isQuotationNow && response.data.success && formData.advanceAmount > 0) {
        await createTransactionAndUpdateBooking(
          {
            bookingId: booking._id,
            type: "advance",
            amount: formData.advanceAmount,
            ...(formData.advanceNote?.trim() ? { note: formData.advanceNote.trim() } : {}),
            skipWhatsApp, // keep the advance payment silent too when WhatsApp was not asked for
          },
          token
        );
      }

      // Booking came from a lead: link them. This can never undo or fail the booking.
      if (prefill.leadId) {
        try {
          await convertLeadAPI(prefill.leadId, booking._id, token);
        } catch (leadErr) {
          console.error("Lead link failed (booking was created):", leadErr);
          toast.error("Booking created, but the lead could not be marked as converted. Open the lead and check it.");
        }
      }

      // navigate("/bookings");
      navigate("/bookings", { state: { bookingId: booking._id } });
    } catch (err) {
      setError(err.response?.data?.message || "Failed to create booking");
    } finally {
      setLoading(false);
    }
  };

  const handleNameTyping = (e) => {
    const token = localStorage.getItem("authToken");
    const value = e.target.value;

    setFormData((p) => ({ ...p, name: value }));
    clearTimeout(typingTimeoutRef.current);

    if (value.length < 2) {
      setCustomerSuggestions([]);
      setShowSuggestions(false);
      return;
    }

    typingTimeoutRef.current = setTimeout(async () => {
      try {
        const res = await searchCustomersByNameAPI(value, token);
        const customers = res?.data?.customers || [];
        setCustomerSuggestions(customers);
        setShowSuggestions(customers.length > 0);
      } catch {
        setCustomerSuggestions([]);
        setShowSuggestions(false);
      }
    }, 500);
  };

  const runCrossCheck = async (phoneVal) => {
    if (prefill.leadId) return; // already converting an explicit lead
    const digits = String(phoneVal || "").replace(/\D/g, "");
    if (digits.length < 10) {
      setCrossLeadWarn("");
      setCrossBookingWarn("");
      return;
    }
    const mine = ++crossCheckReqRef.current;
    try {
      const token = localStorage.getItem("authToken");
      const yachtCompany = yachts.find((y) => (y.id || y._id) === formData.yachtId)?.company;
      const res = await checkLeadDuplicateAPI(phoneVal, undefined, token, yachtCompany);
      if (mine !== crossCheckReqRef.current) return;

      const leads = res?.data?.matches || [];
      if (leads.length > 0) {
        const first = leads[0];
        const statusMap = { new: "New", contacted: "Contacted", follow_up: "Follow-up", quotation_sent: "Quotation Sent" };
        const st = statusMap[first.status] || first.status;
        const ownerPart = first.assigneeName ? ` · Assigned to ${first.assigneeName}` : "";
        const datePart = first.preferredDate ? ` · Date: ${formatBookingDate(first.preferredDate, "")}` : "";
        setCrossLeadWarn(
          `Open lead exists for this number: ${first.customerName || "No name"} (${st}${ownerPart}${datePart})` +
            (leads.length > 1 ? ` +${leads.length - 1} more` : "") +
            ". Creating this booking will mark it as Converted."
        );
      } else {
        setCrossLeadWarn("");
      }

      const activeBookings = res?.data?.bookingMatches || [];
      if (activeBookings.length > 0) {
        const b = activeBookings[0];
        const dt = b.date ? formatBookingDate(b.date, "") : "";
        setCrossBookingWarn(
          `Active booking already exists: ${b.yachtName || "Yacht"}${dt ? ` on ${dt}` : ""} (${b.status}${b.employeeName ? ` · by ${b.employeeName}` : ""})` +
            (activeBookings.length > 1 ? ` +${activeBookings.length - 1} more` : "") +
            "."
        );
      } else {
        setCrossBookingWarn("");
      }
    } catch {
      /* never block booking creation */
    }
  };

  useEffect(() => {
    if (prefill.leadId) return;
    const digits = String(formData.contact || "").replace(/\D/g, "");
    if (digits.length < 10) {
      setCrossLeadWarn("");
      setCrossBookingWarn("");
      return;
    }
    const t = setTimeout(() => { runCrossCheck(formData.contact); }, 350);
    return () => clearTimeout(t);
  }, [formData.contact, formData.yachtId, prefill.leadId]);

  const handleCustomerSelect = (customer) => {
    setFormData((p) => ({
      ...p,
      name: customer.name,
      contact: customer.contact || "",
      email: customer.email || "",
      govtId: customer.govtIdNo || "",
    }));
    setShowSuggestions(false);
  };

  const selectedYachtObj = yachts.find((y) => (y.id || y._id) === formData.yachtId);
  const isMobileView = typeof window !== "undefined" && window.innerWidth < 768;
  const pendingAmount = formData.totalAmount
    ? Math.max(0, Number(formData.totalAmount) - Number(formData.advanceAmount || 0))
    : null;

  return (
    <>
      {/* Loading overlay */}
      {loading && (
        <div style={{ position: "fixed", inset: 0, backdropFilter: "blur(4px)", background: "rgba(0,0,0,0.4)", display: "flex", justifyContent: "center", alignItems: "center", zIndex: 99999 }}>
          <div style={{ width: 44, height: 44, border: "3px solid rgba(255,255,255,0.2)", borderTopColor: "#1d6fa4", borderRadius: "50%", animation: "cb-spin 0.8s linear infinite" }} />
        </div>
      )}

      <style>{`
        @keyframes cb-spin { 100%{ transform:rotate(360deg); } }
        .cb-wrap * { box-sizing:border-box; }
        .cb-wrap { font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif; }

        .cb-inp {
          width:100%; padding:11px 13px; font-size:15px; font-weight:500;
          border:2px solid #94a3b8; border-radius:9px;
          background:#fff; color:#0f172a; outline:none;
          transition:border-color .18s, box-shadow .18s;
          font-family:inherit; line-height:1.4; -webkit-appearance:none;
        }
        .cb-inp:focus { border-color:#1d6fa4; box-shadow:0 0 0 3px rgba(29,111,164,.15); }
        .cb-inp.warn  { border-color:#d97706; background:#fffbeb; }
        .cb-inp.err   { border-color:#dc2626; background:#fef2f2; }
        .cb-inp::placeholder { color:#94a3b8; font-weight:400; }
        select.cb-inp { cursor:pointer; }

        .cb-lbl {
          display:block; font-size:13px; font-weight:700;
          color:#1e293b; margin-bottom:5px;
        }

        .cb-f { margin-bottom:14px; }
        .cb-f:last-child { margin-bottom:0; }

        .cb-sh {
          display:flex; align-items:center; gap:10px;
          font-size:14px; font-weight:800; color:#0f172a;
          margin:0 0 16px; padding-bottom:12px;
          border-bottom:2px solid #e2e8f0;
        }
        .cb-sh-dot {
          width:10px; height:10px; border-radius:50%; flex-shrink:0;
        }

        .cb-panel {
          background:#fff; border-radius:14px;
          border:2px solid #e2e8f0;
          box-shadow:0 2px 10px rgba(0,0,0,.08);
          padding:20px;
        }

        .cb-g2 { display:grid; grid-template-columns:1fr 1fr; gap:0 16px; }
        .cb-g1 { display:grid; grid-template-columns:1fr; gap:0; }
        .cb-span2 { grid-column: span 2; }
        @media(max-width:600px){
          .cb-g2 { grid-template-columns:1fr; }
          .cb-span2 { grid-column: span 1; }
        }

        .cb-chip {
          display:inline-flex; align-items:center; gap:6px;
          padding:8px 14px; border-radius:20px; font-size:13px; font-weight:600;
          border:2px solid #94a3b8; cursor:pointer;
          transition:all .15s; user-select:none; background:#f8fafc; color:#1e293b;
          white-space:nowrap;
        }
        .cb-chip:hover { border-color:#475569; background:#f1f5f9; }
        .cb-chip.g { background:#dcfce7; border-color:#16a34a; color:#14532d; }
        .cb-chip.a { background:#fef9c3; border-color:#ca8a04; color:#713f12; }

        .cb-ac {
          position:absolute; top:calc(100% + 4px); left:0; right:0;
          background:#fff; border:2px solid #e2e8f0; border-radius:10px;
          box-shadow:0 10px 30px rgba(0,0,0,.12); z-index:100; overflow:hidden;
        }
        .cb-ac-item { padding:11px 14px; cursor:pointer; border-bottom:1px solid #f1f5f9; transition:background .12s; }
        .cb-ac-item:last-child { border-bottom:none; }
        .cb-ac-item:hover { background:#eef4fb; }

        .cb-sumbar {
          display:flex; align-items:center; gap:8px; flex-wrap:wrap;
          background:#051829; border-radius:12px; padding:13px 16px;
          margin-bottom:16px;
        }
        .cb-sum-pill {
          display:flex; align-items:center; gap:5px;
          background:rgba(255,255,255,.1); border:1.5px solid rgba(255,255,255,.2);
          border-radius:20px; padding:5px 13px;
          font-size:13px; color:rgba(255,255,255,.7); font-weight:500;
        }
        .cb-sum-pill b { color:#fff; font-weight:700; }
        .cb-sum-empty { color:rgba(255,255,255,.3); font-size:13px; }

        .cb-pending {
          display:flex; justify-content:space-between; align-items:center;
          border-radius:10px; padding:13px 15px; margin-top:8px;
          background:#f0fdf4; border:2px solid #86efac;
        }
        .cb-pending.due { background:#fef2f2; border-color:#fca5a5; }
        .cb-pend-label { font-size:13px; font-weight:700; color:#374151; }
        .cb-pend-val { font-size:18px; font-weight:800; }

        .cb-submit {
          width:100%; padding:16px; font-size:17px; font-weight:800;
          background:#1d6fa4; color:#fff; border:none; border-radius:12px;
          cursor:pointer; transition:all .2s; letter-spacing:.3px;
          box-shadow:0 4px 18px rgba(13,74,110,.35);
        }
        .cb-submit:disabled { background:#94a3b8; box-shadow:none; cursor:not-allowed; }
        .cb-addon-grid { display:grid; grid-template-columns:1fr 1fr; gap:6px; margin-bottom:12px; }
        .cb-addon-grid .cb-chip { display:flex; align-items:center; gap:8px; }
        .cb-submit-row { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
        .cb-submit-row .cb-submit { padding:14px 10px; font-size:15px; }
        .cb-submit-plain { background:#fff; color:#1d6fa4; border:2px solid #1d6fa4; box-shadow:none; }
        .cb-submit-plain:not(:disabled):hover { background:#eef4fb; color:#0d4a6e; box-shadow:none; transform:translateY(-1px); }
        .cb-submit-wa { background:#16a34a; box-shadow:0 4px 18px rgba(22,163,74,.35); }
        .cb-submit-wa:not(:disabled):hover { background:#15803d; box-shadow:0 8px 24px rgba(22,163,74,.45); }
        .cb-submit:not(:disabled):hover { background:#0d4a6e; transform:translateY(-2px); box-shadow:0 8px 24px rgba(13,74,110,.45); }

        .cb-err-msg { font-size:12px; font-weight:700; color:#dc2626; margin-top:5px; }
        .cb-warn-msg { font-size:12px; font-weight:700; color:#d97706; margin-top:5px; }

        .cb-ext-bar { display:flex; justify-content:space-between; align-items:center; cursor:pointer; user-select:none; }
        .cb-ext-toggle {
          display:inline-flex; align-items:center; gap:5px;
          font-size:12px; font-weight:700; padding:6px 14px;
          border-radius:20px; cursor:pointer; transition:all .15s;
          border:2px dashed #f59e0b;
          background:linear-gradient(135deg,#fffbeb,#fef3c7);
          color:#92400e;
          box-shadow:0 2px 6px rgba(245,158,11,.18);
        }
        .cb-ext-toggle:hover {
          background:linear-gradient(135deg,#fef3c7,#fde68a);
          box-shadow:0 3px 10px rgba(245,158,11,.28);
          transform:translateY(-1px);
        }
        .cb-ext-toggle.open {
          border:2px solid #94a3b8; border-style:solid;
          background:#f8fafc; color:#475569;
          box-shadow:none; transform:none;
        }
        .cb-ext-toggle.open:hover { background:#f1f5f9; }

        @media(max-width:600px){
          /* Inputs — tighter */
          .cb-inp { padding:8px 10px; font-size:13px; border-width:1.5px; border-radius:8px; }

          /* Labels */
          .cb-lbl { font-size:11px; margin-bottom:3px; }

          /* Field spacing */
          .cb-f { margin-bottom:10px; }

          /* Panels — less padding, lighter border */
          .cb-panel { padding:12px; border-width:1.5px; border-radius:12px; box-shadow:0 1px 4px rgba(0,0,0,.06); }

          /* Panel section header */
          .cb-sh { font-size:12px; margin-bottom:10px; padding-bottom:8px; }
          .cb-sh-dot { width:8px; height:8px; }

          /* Summary bar — compact single-line scroll */
          .cb-sumbar {
            padding:8px 10px; gap:5px; border-radius:10px;
            overflow-x:auto; flex-wrap:nowrap; margin-bottom:10px;
          }
          .cb-sum-pill { padding:3px 8px; font-size:11px; white-space:nowrap; flex-shrink:0; }

          /* Submit button */
          .cb-submit { padding:12px; font-size:15px; border-radius:10px; }
          .cb-submit-row { grid-template-columns:1fr; gap:8px; }
          .cb-submit-row .cb-submit { padding:12px; }

          /* Pending balance */
          .cb-pending { padding:9px 12px; }
          .cb-pend-val { font-size:15px; }

          /* Add-ons chips */
          .cb-chip { padding:5px 10px; font-size:11px; }

          /* Autocomplete */
          .cb-ac-item { padding:8px 11px; }
        }
      `}</style>


      <div className="cb-wrap" style={{ background: "#f8fafc", minHeight: "100dvh", padding: "8px" }}>
        <div style={{ maxWidth: 960, margin: "0 auto" }}>

          {/* ── Header row ── */}
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
            <button className="btn-back-icon" onClick={() => navigate(-1)} title="Go back">
              <svg viewBox="0 0 20 20" fill="none"><path d="M12.5 5L7.5 10L12.5 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
            <div>
              <div style={{ fontSize: "clamp(18px, 5vw, 26px)", fontWeight: 900, color: "#051829", lineHeight: 1.1 }}>{isQuotation ? "Create Quotation" : "Create Booking"}</div>
            </div>
          </div>

          {/* ── Error banner ── */}
          {error && (
            <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 8, padding: "10px 14px", color: "#dc2626", fontSize: 13, marginBottom: 12 }}>
              ⚠ {error}
            </div>
          )}

          {/* ── Live summary bar ── */}
          <div className="cb-sumbar">
            {formData.name && <span className="cb-sum-pill">👤 <b>{formData.name}</b></span>}
            {formData.date && <span className="cb-sum-pill">📅 <b>{new Date(formData.date).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</b></span>}
            {selectedYachtObj && <span className="cb-sum-pill">⛵ <b>{selectedYachtObj.name}</b></span>}
            {formData.startTime && <span className="cb-sum-pill">🕐 <b>{to12Hour(formData.startTime)}–{to12Hour(formData.endTime)}</b></span>}
            {formData.numPeople && <span className="cb-sum-pill">👥 <b>{formData.numPeople} pax</b></span>}
            {formData.totalAmount && (
              <span className="cb-sum-pill" style={{ marginLeft: "auto" }}>
                💰 <b style={{ color: pendingAmount > 0 ? "#ef4444" : "#22c55e" }}>
                  ₹{Number(formData.totalAmount).toLocaleString("en-IN")}
                  {formData.advanceAmount ? ` · ₹${pendingAmount.toLocaleString("en-IN")} due` : ""}
                </b>
              </span>
            )}
            {isAdmin && (
              <span className="cb-sum-pill" style={{ background: isQuotation ? "rgba(139,92,246,.25)" : formData.bookingStatus === "confirmed" ? "rgba(22,163,74,.25)" : "rgba(217,119,6,.2)" }}>
                {isQuotation ? "📋" : formData.bookingStatus === "confirmed" ? "✓" : "⏳"} <b style={{ color: isQuotation ? "#e9d5ff" : formData.bookingStatus === "confirmed" ? "#bbf7d0" : "#fde68a" }}>{isQuotation ? "Quotation" : formData.bookingStatus === "confirmed" ? "Confirmed" : "Pending"}</b>
              </span>
            )}
            {!formData.name && !formData.date && <span style={{ color: "#b0bec5", fontSize: 12 }}>Fill in the form below…</span>}
          </div>

          {/* ── FORM ── */}
          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 8 }}>

            {/* ROW 1: Customer + Booking side by side on desktop */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 12 }}>

              {/* ── Customer panel ── */}
              <div className="cb-panel">
                <div className="cb-sh"><span className="cb-sh-dot" style={{ background: "#1d6fa4" }}></span>Customer</div>
                <div className="cb-g1">

                  <div className="cb-f" style={{ position: "relative" }}>
                    <label className="cb-lbl">Full Name</label>
                    <input className="cb-inp" type="text" name="name" value={formData.name}
                      onChange={handleNameTyping} autoComplete="off" required placeholder="Search or type name" />
                    {showSuggestions && customerSuggestions.length > 0 && (
                      <div className="cb-ac">
                        {customerSuggestions.map((c) => (
                          <div key={c._id} className="cb-ac-item" onClick={() => handleCustomerSelect(c)}>
                            <div style={{ fontWeight: 600, fontSize: 13, color: "#1e293b" }}>{c.name}</div>
                            <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 1 }}>{c.contact} · {c.email}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="cb-f">
                    <label className="cb-lbl">Contact</label>
                    <input className="cb-inp" type="tel" name="contact" value={formData.contact}
                      onChange={handleChange} onBlur={() => runCrossCheck(formData.contact)} required placeholder="+91 00000 00000" />
                    {crossLeadWarn && (
                      <div style={{ marginTop: 6, padding: "6px 10px", borderRadius: 8, background: "#fffbeb", border: "1px solid #fcd34d", color: "#92400e", fontSize: 11.5, fontWeight: 600, lineHeight: 1.4 }}>
                        ⚠ {crossLeadWarn}
                      </div>
                    )}
                    {crossBookingWarn && (
                      <div style={{ marginTop: 6, padding: "6px 10px", borderRadius: 8, background: "#eff6ff", border: "1px solid #bfdbfe", color: "#1e40af", fontSize: 11.5, fontWeight: 600, lineHeight: 1.4 }}>
                        ℹ {crossBookingWarn}
                      </div>
                    )}
                  </div>

                  <div className="cb-f">
                    <label className="cb-lbl">Email <span style={{ color: "#b0bec5", textTransform: "lowercase", fontWeight: 400 }}>opt.</span></label>
                    <input className="cb-inp" type="email" name="email" value={formData.email}
                      onChange={handleChange} placeholder="email@example.com" />
                  </div>

                  <div className="cb-f">
                    <label className="cb-lbl">Govt. ID <span style={{ color: "#b0bec5", textTransform: "lowercase", fontWeight: 400 }}>opt.</span></label>
                    <input className="cb-inp" type="text" name="govtId" value={formData.govtId}
                      onChange={handleChange} placeholder="Aadhar / Passport" />
                  </div>
                </div>
              </div>

              {/* ── Booking details panel ── */}
              <div className="cb-panel">
                <div className="cb-sh"><span className="cb-sh-dot" style={{ background: "#c9a84c" }}></span>Booking Details</div>
                <div className="cb-g2">

                  <div className="cb-f">
                    <label className="cb-lbl">Date</label>
                    <BookingDatePicker
                      value={formData.date}
                      minDate={new Date().toISOString().split("T")[0]}
                      onChange={(ds) => {
                        setFormData(p => ({ ...p, date: ds, startTime: "", endTime: "" }));
                        setCustomTimeEnabled(false);
                      }}
                      placeholder="Pick a date"
                    />
                  </div>

                  <div className="cb-f">
                    <label className="cb-lbl">Yacht</label>
                    <YachtSelect className="cb-inp" name="yachtId" yachts={yachts} value={formData.yachtId} onChange={handleChange} required />
                  </div>

                  <div className="cb-f">
                    <label className="cb-lbl">
                      Time Slot
                      {customTimeEnabled && <span style={{ fontSize: 10, color: "#94a3b8", marginLeft: 6, fontWeight: 400 }}>overridden by custom</span>}
                    </label>
                    <select
                      className="cb-inp"
                      name="startTime"
                      value={formData.startTime}
                      onChange={handleStartSelect}
                      required
                      disabled={customTimeEnabled}
                      style={{ opacity: customTimeEnabled ? 0.4 : 1, cursor: customTimeEnabled ? "not-allowed" : "pointer" }}
                    >
                      <option value="">— Select —</option>
                      {startTimeOptions.map((opt, i) => (
                        <option key={i} value={opt.start} disabled={opt.isBooked}>
                          {to12Hour(opt.start)} – {to12Hour(opt.end)}{opt.isBooked ? " (booked)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="cb-f">
                    <label className="cb-lbl">Guests</label>
                    <input className={`cb-inp ${isCapacityExceeded ? "warn" : ""}`} type="number"
                      name="numPeople" value={formData.numPeople} onChange={handleChange}
                      required placeholder="0" min="1" />
                    {isCapacityExceeded && (
                      <div className="cb-warn-msg">⚠ Exceeds cap ({yachts.find(y => (y.id || y._id) === formData.yachtId)?.capacity})</div>
                    )}
                  </div>

                  {/* ── Admin custom time override ── */}
                  {isAdmin && formData.startTime && (
                    <div className="cb-f cb-span2">
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
                        <label className="cb-lbl" style={{ margin: 0 }}>
                          Custom Time
                          <span style={{ color: "#94a3b8", fontWeight: 400, fontSize: 11, marginLeft: 6 }}>opt. — override selected slot</span>
                        </label>
                        <button
                          type="button"
                          style={{
                            fontSize: 11, padding: "2px 10px", borderRadius: 6,
                            border: customTimeEnabled ? "1.5px solid #dc2626" : "1.5px solid #1d6fa4",
                            background: customTimeEnabled ? "#fef2f2" : "#eef4fb",
                            color: customTimeEnabled ? "#dc2626" : "#1d6fa4",
                            cursor: "pointer", fontWeight: 600
                          }}
                          onClick={() => {
                            if (customTimeEnabled) {
                              // Cancel: restore everything back to the original slot
                              const { start, end } = originalSlotRef.current;
                              setCustomStart(start);
                              setCustomEnd(end);
                              setFormData(p => ({ ...p, startTime: start, endTime: end }));
                              // Reset sailing/anchoring to original slot ratio
                              if (start && end && hhmmToMinutes(start) < hhmmToMinutes(end)) {
                                const totalHrs = (hhmmToMinutes(end) - hhmmToMinutes(start)) / 60;
                                const yacht = yachts.find((y) => (y.id || y._id) === formData.yachtId);
                                const { sailing, anchoring } = splitHoursForSlot(totalHrs, yacht);
                                setSailingHours(sailing);
                                setAnchoringHours(anchoring);
                              }
                            } else {
                              // Open: seed custom inputs with current slot times
                              setCustomStart(formData.startTime);
                              setCustomEnd(formData.endTime);
                            }
                            setCustomTimeEnabled(p => !p);
                          }}
                        >
                          {customTimeEnabled ? "✕ Cancel" : "✎ Edit"}
                        </button>
                      </div>
                      {customTimeEnabled && (
                        (() => {
                          const selectedYacht = yachts.find((y) => (y.id || y._id) === formData.yachtId);
                          const isInvalidTime = customStart && customEnd && hhmmToMinutes(customStart) >= hhmmToMinutes(customEnd);
                          const hasCollision = !isInvalidTime && isCustomTimeColliding(customStart, customEnd, selectedYacht?.bookings);
                          const hasError = isInvalidTime || hasCollision;
                          const errorBorder = hasError ? "2px solid #dc2626" : undefined;
                          const errorBg = hasError ? "#fef2f2" : undefined;
                          const labelColor = hasError ? "#dc2626" : "#64748b";
                          const labelWeight = hasError ? 700 : 400;
                          // ── Time slabs (relative to selected slot) ──────────────
                          const minToHHMM = (m) => { const h = Math.floor(m / 60), mm = m % 60; return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`; };
                          const baseStartMin = hhmmToMinutes(formData.startTime);
                          const baseEndMin = hhmmToMinutes(formData.endTime);
                          const yachtSailStart = selectedYacht?.sailStartTime ? hhmmToMinutes(selectedYacht.sailStartTime) : 0;
                          const yachtSailEnd = selectedYacht?.sailEndTime ? hhmmToMinutes(selectedYacht.sailEndTime) : 23 * 60 + 59;
                          const minStartMin = (selectedYacht?.bookings || []).reduce((a, b) => { const em = hhmmToMinutes(b.endTime); return em <= baseStartMin ? Math.max(a, em) : a; }, yachtSailStart);
                          const maxEndMin = (selectedYacht?.bookings || []).reduce((a, b) => { const sm = hhmmToMinutes(b.startTime); return sm > baseStartMin ? Math.min(a, sm) : a; }, yachtSailEnd);
                          const curStartMin = hhmmToMinutes(customStart);
                          const startOpts = [-60, -30, 0, 30, 60, 90].map(d => ({ v: minToHHMM(baseStartMin + d), m: baseStartMin + d }));
                          const endOpts = [-60, -30, 0, 30, 60, 90, 120, 150, 180].map(d => ({ v: minToHHMM(baseEndMin + d), m: baseEndMin + d }));
                          const slabSel = { width: "100%", padding: "10px 12px", borderRadius: 10, border: hasError ? "1.5px solid #dc2626" : "1.5px solid #e2e8f0", fontSize: 14, fontWeight: 600, color: "#051829", background: hasError ? "#fef2f2" : "#f8fafc", cursor: "pointer", appearance: "auto" };
                          return (
                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                              <div>
                                <label style={{ fontSize: 11, color: labelColor, display: "block", marginBottom: 6, fontWeight: labelWeight }}>Start Time</label>
                                <select style={slabSel} value={customStart} onChange={(e) => {
                                  const v = e.target.value; setCustomStart(v);
                                  if (v && customEnd && hhmmToMinutes(v) < hhmmToMinutes(customEnd)) {
                                    const hrs = (hhmmToMinutes(customEnd) - hhmmToMinutes(v)) / 60;
                                    const { sailing, anchoring } = splitHoursForSlot(hrs, selectedYacht);
                                    setSailingHours(sailing); setAnchoringHours(anchoring);
                                  }
                                }}>
                                  {startOpts.map(o => <option key={o.v} value={o.v} disabled={o.m < minStartMin || o.m < 0}>{to12Hour(o.v)}</option>)}
                                </select>
                              </div>
                              <div>
                                <label style={{ fontSize: 11, color: labelColor, display: "block", marginBottom: 6, fontWeight: labelWeight }}>End Time</label>
                                <select style={slabSel} value={customEnd} onChange={(e) => {
                                  const v = e.target.value; setCustomEnd(v);
                                  if (customStart && v && hhmmToMinutes(customStart) < hhmmToMinutes(v)) {
                                    const hrs = (hhmmToMinutes(v) - hhmmToMinutes(customStart)) / 60;
                                    const { sailing, anchoring } = splitHoursForSlot(hrs, selectedYacht);
                                    setSailingHours(sailing); setAnchoringHours(anchoring);
                                  }
                                }}>
                                  {endOpts.map(o => <option key={o.v} value={o.v} disabled={o.m > maxEndMin || o.m <= curStartMin}>{to12Hour(o.v)}</option>)}
                                </select>
                              </div>
                              {isInvalidTime ? (
                                <div style={{ gridColumn: "span 2", fontSize: 11, color: "#dc2626", background: "#fef2f2", border: "1px solid #fca5a5", borderRadius: 6, padding: "5px 8px", fontWeight: 600 }}>
                                  ⛔ End time must be after start time.
                                </div>
                              ) : hasCollision ? (
                                <div style={{ gridColumn: "span 2", fontSize: 11, color: "#dc2626", background: "#fef2f2", border: "1px solid #fca5a5", borderRadius: 6, padding: "5px 8px", fontWeight: 600 }}>
                                  ⛔ This time overlaps an existing booking — please choose a different time.
                                </div>
                              ) : (
                                <div style={{ gridColumn: "span 2", fontSize: 11, color: "#92400e", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 6, padding: "5px 8px" }}>
                                  ⚠ Slot layout for this date will be updated to reflect the custom time.
                                </div>
                              )}
                            </div>
                          );
                        })()
                      )}
                    </div>
                  )}

                  {/* ── Sailing / Anchoring hours (shown once slot is selected) ── */}
                  {formData.yachtId && (formData.startTime || (customTimeEnabled && customStart && customEnd)) && (() => {
                    const yacht = yachts.find((y) => (y.id || y._id) === formData.yachtId);
                    const sHrs = parseFloat(sailingHours) || 0;
                    const aHrs = parseFloat(anchoringHours) || 0;
                    const totalEntered = sHrs + aHrs;
                    const isUnder = slotTotalHours > 0 && totalEntered > 0 && totalEntered < slotTotalHours - 0.001;
                    return (
                      <>
                        <div className="cb-f">
                          <label className="cb-lbl">
                            Sailing Hrs
                            {(yacht?.sailingCost + yacht?.sailingMargin) > 0 && <span style={{ color: "#64748b", fontWeight: 400, fontSize: 11, marginLeft: 5 }}>₹{(Number(yacht.sailingCost) + (Number(yacht.sailingMargin))).toLocaleString("en-IN")}/hr</span>}
                          </label>
                          <input
                            className="cb-inp"
                            type="number" step="0.5" min="0"
                            max={slotTotalHours || undefined}
                            placeholder="0"
                            required
                            value={sailingHours}
                            onChange={(e) => {
                              const raw = parseFloat(e.target.value);
                              const clamped = slotTotalHours > 0 ? Math.min(raw, slotTotalHours) : raw;
                              const val = isNaN(clamped) ? "" : (clamped % 1 === 0 ? String(clamped) : clamped.toFixed(1));
                              setSailingHours(val);
                              if (slotTotalHours > 0 && val !== "") {
                                const remaining = Math.max(0, slotTotalHours - parseFloat(val));
                                setAnchoringHours(remaining % 1 === 0 ? String(remaining) : remaining.toFixed(1));
                              }
                            }}
                          />
                        </div>
                        <div className="cb-f">
                          <label className="cb-lbl">
                            Anchoring Hrs
                            {(yacht?.anchorageCost + yacht?.anchorageMargin) > 0 && <span style={{ color: "#64748b", fontWeight: 400, fontSize: 11, marginLeft: 5 }}>₹{(Number(yacht.anchorageCost) + Number(yacht.anchorageMargin)).toLocaleString("en-IN")}/hr</span>}
                          </label>
                          <input
                            className="cb-inp"
                            type="number" step="0.5" min="0"
                            max={slotTotalHours || undefined}
                            placeholder="0"
                            required
                            value={anchoringHours}
                            onChange={(e) => {
                              const raw = parseFloat(e.target.value);
                              const clamped = slotTotalHours > 0 ? Math.min(raw, slotTotalHours) : raw;
                              const val = isNaN(clamped) ? "" : (clamped % 1 === 0 ? String(clamped) : clamped.toFixed(1));
                              setAnchoringHours(val);
                              if (slotTotalHours > 0 && val !== "") {
                                const remaining = Math.max(0, slotTotalHours - parseFloat(val));
                                setSailingHours(remaining % 1 === 0 ? String(remaining) : remaining.toFixed(1));
                              }
                            }}
                          />
                        </div>
                        {/* Inline hint */}
                        {isUnder && (
                          <div className="cb-span2" style={{ fontSize: 11, color: "#92400e", marginTop: -8 }}>
                            ⚠ {(slotTotalHours - totalEntered).toFixed(1)} hrs unaccounted
                          </div>
                        )}
                        {calculatedAmount !== null && (sHrs > 0 || aHrs > 0) && !isUnder && (
                          <div className="cb-span2" style={{ fontSize: 12, color: "#15803d", fontWeight: 600, marginTop: -6 }}>
                            ₹{Math.round(calculatedAmount).toLocaleString("en-IN")} calculated → pre-filled below
                          </div>
                        )}
                      </>
                    );
                  })()}

                  {isAdmin && (
                    <div className="cb-f cb-span2">
                      <label className="cb-lbl">On Behalf Of</label>
                      <select className="cb-inp" name="onBehalfEmployeeId" value={formData.onBehalfEmployeeId} onChange={handleChange}>
                        {employees.map((emp) => <option key={emp._id} value={emp._id}>{emp.name}</option>)}
                      </select>
                    </div>
                  )}

                  {isAdmin && (
                    <div className="cb-f cb-span2">
                      <label className="cb-lbl">Booking Status</label>
                      <select className="cb-inp" name="bookingStatus" value={formData.bookingStatus} onChange={handleChange}>
                        <option value="pending">Pending</option>
                        <option value="confirmed">Confirmed</option>
                      </select>
                    </div>
                  )}
                </div>


              </div>
            </div>

            {/* ROW 2: Payment + Extras side by side on desktop */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 12 }}>

              {/* ── Payment panel ── */}
              <div className="cb-panel">
                <div className="cb-sh"><span className="cb-sh-dot" style={{ background: "#16a34a" }}></span>Payment</div>
                <div className="cb-g2">
                  <div className="cb-f">
                    <label className="cb-lbl">
                      Total Amount
                      {runningCost > 0 && <span style={{ color: "#64748b", fontWeight: 500, marginLeft: 6, fontSize: 12, textTransform: "none" }}>min ₹{Number(calculatedAmount).toLocaleString("en-IN")}</span>}
                    </label>
                    <input className={`cb-inp ${isAmountInvalid ? "err" : ""}`} type="number"
                      name="totalAmount" value={formData.totalAmount} onChange={handleChange}
                      required placeholder="₹ 0" />
                    {isAmountInvalid && <div className="cb-err-msg">⚠ Below running cost ₹{Number(calculatedAmount).toLocaleString("en-IN")}</div>}
                  </div>

                  {isQuotation ? (
                    <div className="cb-f">
                      <label className="cb-lbl">Token Amount <span style={{ color: "#b0bec5", textTransform: "lowercase", fontWeight: 400 }}>opt.</span></label>
                      <input className={`cb-inp ${isTokenNegative || isTokenExceedsTotal ? "err" : ""}`} type="number" name="tokenAmount" min={0} max={formData.totalAmount || undefined} value={formData.tokenAmount}
                        onChange={handleChange} placeholder="₹ 0" />
                      {tokenErrorMsg ? (
                        <div className="cb-err-msg">{tokenErrorMsg}</div>
                      ) : (
                        <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 4 }}>Amount customer should pay as token to confirm</div>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="cb-f">
                        <label className="cb-lbl">Advance <span style={{ color: "#b0bec5", textTransform: "lowercase", fontWeight: 400 }}>opt.</span></label>
                        <input className={`cb-inp ${isTokenNegative || isTokenExceedsTotal ? "err" : ""}`} type="number" name="advanceAmount" min={0} max={formData.totalAmount || undefined} value={formData.advanceAmount}
                          onChange={handleChange} placeholder="₹ 0" />
                        {tokenErrorMsg && <div className="cb-err-msg">{tokenErrorMsg}</div>}
                      </div>
                      {Number(formData.advanceAmount) > 0 && (
                        <div className="cb-f cb-span2">
                          <label className="cb-lbl">Payment Note <span style={{ color: "#b0bec5", textTransform: "lowercase", fontWeight: 400 }}>opt. (account / mode)</span></label>
                          <input className="cb-inp" type="text" name="advanceNote" value={formData.advanceNote}
                            maxLength={300} onChange={handleChange} placeholder="e.g. HDFC UPI, Cash, ICICI Current A/c" />
                        </div>
                      )}
                    </>
                  )}
                </div>

                {!isQuotation && pendingAmount !== null && (
                  <div className={`cb-pending ${pendingAmount > 0 ? "due" : ""}`}>
                    <span className="cb-pend-label">Pending Balance</span>
                    <span className="cb-pend-val" style={{ color: pendingAmount > 0 ? "#dc2626" : "#16a34a" }}>
                      ₹{pendingAmount.toLocaleString("en-IN")}
                    </span>
                  </div>
                )}
              </div>

              {/* ── Extras panel ── */}
              <div className="cb-panel">
                <div className="cb-ext-bar" onClick={() => setShowExtraDetails(p => !p)}>
                  <div className="cb-sh" style={{ margin: 0, border: "none", padding: 0 }}>
                    <span className="cb-sh-dot" style={{ background: "#f59e0b" }}></span>Add-ons & Notes
                  </div>
                  <button type="button" className={`cb-ext-toggle ${showExtraDetails ? "open" : ""}`}>
                    {showExtraDetails ? (
                      <>
                        <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2 6h8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
                        Collapse
                      </>
                    ) : (
                      <>
                        <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M6 2v8M2 6h8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
                        Add
                      </>
                    )}
                  </button>
                </div>

                {!showExtraDetails && (
                  <div style={{ marginTop: 8, display: "flex", flexWrap: "wrap", gap: 5 }}>
                    {selectedExtras.map(ex => (
                      <span key={ex} style={{
                        fontSize: 11, padding: "2px 8px", borderRadius: 12, fontWeight: 500,
                        background: extraOptions.paidServices.includes(ex) ? "#fffbeb" : "#f0fdf4",
                        color: extraOptions.paidServices.includes(ex) ? "#92400e" : "#15803d",
                        border: `1px solid ${extraOptions.paidServices.includes(ex) ? "#fde68a" : "#bbf7d0"}`,
                      }}>{ex}</span>
                    ))}
                  </div>
                )}

                {showExtraDetails && (
                  <div style={{ marginTop: 12 }}>
                    <div style={{ fontSize: 12, fontWeight: 800, color: "#16a34a", letterSpacing: ".5px", marginBottom: 8 }}>✓ INCLUDED SERVICES</div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
                      {extraOptions.inclusions.map((item) => (
                        <div key={item} className={`cb-chip ${selectedExtras.includes(item) ? "g" : ""}`}
                          onClick={() => handleExtraToggle(item)}>
                          {selectedExtras.includes(item) ? "✓" : "+"} {item}
                        </div>
                      ))}
                    </div>
                    <div style={{ fontSize: 12, fontWeight: 800, color: "#d97706", letterSpacing: ".5px", marginBottom: 8 }}>★ PAID ADD-ONS</div>
                    <div className="cb-addon-grid">
                      {PAID_ADDONS.map((a) => (
                        <div key={a.name} className={`cb-chip ${selectedExtras.includes(a.name) ? "a" : ""}`}
                          onClick={() => handleExtraToggle(a.name)}>
                          <span style={{ fontSize: 16 }}>{a.icon}</span> {a.name}
                        </div>
                      ))}
                    </div>
                    <div className="cb-f">
                      <label className="cb-lbl">Notes</label>
                      <textarea className="cb-inp" rows={2} style={{ resize: "none" }}
                        placeholder="Special requests, decoration, snacks…"
                        value={manualNotes} onChange={(e) => setManualNotes(e.target.value)} />
                    </div>
                  </div>
                )}

                <div className="cb-f" style={{ marginTop: 14, paddingTop: 12, borderTop: "1px dashed #cbd5e1" }}>
                  <label className="cb-lbl" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <span>🔒 Company Note</span>
                    <span style={{ fontSize: 11, fontWeight: 500, color: "#64748b" }}>Internal only · Not shown to customer</span>
                  </label>
                  <textarea
                    className="cb-inp"
                    rows={2}
                    maxLength={1000}
                    style={{ resize: "vertical" }}
                    placeholder="Internal note for company / team only…"
                    value={companyNote}
                    onChange={(e) => setCompanyNote(e.target.value)}
                  />
                </div>
              </div>
            </div>

            {/* ── Submit ── */}
            {/* Same two buttons for confirmed, pending and quotation (a pending booking made from the Bookings page) */}
            <div className="cb-submit-row">
              {/* first = default for the Enter key, so it must be the one that sends nothing */}
              <button type="submit" className="cb-submit cb-submit-plain" disabled={loading || isTokenNegative || isTokenExceedsTotal} onClick={() => { sendWaRef.current = false; }}>
                {loading && !sendWaRef.current ? "Creating…" : isQuotation ? "📋 Create Quotation" : "✓ Create Booking"}
              </button>
              <button type="submit" className="cb-submit cb-submit-wa" disabled={loading || isTokenNegative || isTokenExceedsTotal} onClick={() => { sendWaRef.current = true; }}>
                {loading && sendWaRef.current ? "Creating…" : isQuotation ? "💬 Create Quotation & Send WhatsApp" : "💬 Create & Send WhatsApp"}
              </button>
            </div>

          </form>
        </div>
      </div>
    </>
  );
}

export default CreateBooking;