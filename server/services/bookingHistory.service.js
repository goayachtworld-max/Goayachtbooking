import { BookingHistoryModel } from "../models/bookingHistory.model.js";
import { EmployeeModel } from "../models/employee.model.js";

const nameCache = new Map(); // employee id -> { name, type }

/** Record "who did what" on a booking. Fire-and-forget: never blocks or breaks the real action. */
export const logBooking = (req, booking, action, text) => {
  if (!booking?._id || !text) return;
  (async () => {
    const id = String(req.user.id);
    let who = nameCache.get(id);
    if (!who) {
      const e = await EmployeeModel.findById(id).select("name type").lean();
      who = { name: e?.name || "Unknown", type: e?.type || req.user.type };
      nameCache.set(id, who);
    }
    await BookingHistoryModel.create({
      booking: booking._id,
      company: booking.company?._id || booking.company,
      action,
      text,
      by: id,
      byName: who.name,
      byType: who.type,
    });
  })().catch((err) => console.error("[booking history] could not log:", err.message));
};

const money = (v) => (v === undefined || v === null || v === "" ? "—" : `₹${Number(v).toLocaleString("en-IN")}`);

/** "Date: 2026-12-10 → 2026-12-12; Start: 10:00 → 11:00" for the fields that really changed. */
export const diffText = (before = {}, after = {}, fields) =>
  fields
    .filter(([key]) => String(before[key] ?? "") !== String(after[key] ?? ""))
    .map(([key, label, kind]) => {
      if (kind === "edited") return `${label} edited`;
      const f = kind === "money" ? money : (v) => (v === undefined || v === null || v === "" ? "—" : String(v));
      return `${label}: ${f(before[key])} → ${f(after[key])}`;
    })
    .join("; ");
