import mongoose from "mongoose";

// One row per action on a booking: who did what, and when.
const bookingHistorySchema = new mongoose.Schema({
  booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: true, index: true },
  company: { type: mongoose.Schema.Types.ObjectId, ref: "Company" },
  action: { type: String, required: true }, // created | status | payment | rescheduled | details | amounts | settled
  text: { type: String, required: true },
  by: { type: mongoose.Schema.Types.ObjectId, ref: "Employee" },
  byName: { type: String },
  byType: { type: String },
  at: { type: Date, default: Date.now },
});
bookingHistorySchema.index({ booking: 1, at: -1 });

export const BookingHistoryModel = mongoose.model("BookingHistory", bookingHistorySchema);
