import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema({
  company: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Company', 
    required: true
  },
  title: String,
  message: String,
  type: {
    type: String,
    enum: [
      "slot_locked",
      "booking_created",
      "booking_status_updated",
      "payment_received",
      "lead_followup_due",
      "lead_created",
      "lead_activity",
      "lead_assigned",
    ],
  },
  bookingId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Booking",
  },
  lockedId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Availability",
  },
  leadId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Lead",
  },
  recipients: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: "Employee",
  }],
  readBy: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: "Employee",
  }],
  clearedBy: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: "Employee",
  }],
}, { timestamps: true });

notificationSchema.index({ recipients: 1 });
notificationSchema.index({ readBy: 1 });
notificationSchema.index({ clearedBy: 1 });

export const NotificationModel = mongoose.model(
  "Notification",
  notificationSchema
);
