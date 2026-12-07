import mongoose from "mongoose";
import {
  ALL_STATUSES,
  PHONE_RE,
  TIME_RE,
  YMD_RE,
  deriveRange,
} from "../utils/leadHelpers.js";

export const LEAD_SOURCES = [
  "WhatsApp", "Instagram", "Call", "Website", "Walk-in", "Referral", "Agent", "Other",
];
export const LEAD_OCCASIONS = [
  "Birthday", "Anniversary", "Corporate", "Proposal", "Party", "Other",
];
export const LEAD_TIME_PREFS = ["", "morning", "afternoon", "sunset", "evening", "night"];
export const LOST_REASON_CODES = [
  "price_too_high",
  "date_unavailable",
  "chose_competitor",
  "no_response",
  "plan_cancelled",
  "other",
];
export const QUOTE_CHANNELS = ["WhatsApp", "Email", "Call", "In person", "Other"];
export const ACTIVITY_TYPES = ["note", "call", "followup", "whatsapp", "status", "quotation", "system"];

const quotationSchema = new mongoose.Schema(
  {
    amount: { type: Number, required: true, min: 0 },
    tokenAmount: { type: Number, min: 0, default: 0 },
    yachtId: { type: mongoose.Schema.Types.ObjectId, ref: "Yacht", default: null },
    yachtName: { type: String, trim: true, maxlength: 120, default: "" },
    validUntil: { type: String, match: YMD_RE, default: undefined },
    sentVia: { type: String, enum: QUOTE_CHANNELS, default: "WhatsApp" },
    note: { type: String, trim: true, maxlength: 500, default: "" },
    sentAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const activitySchema = new mongoose.Schema(
  {
    type: { type: String, enum: ACTIVITY_TYPES, default: "note" },
    text: { type: String, trim: true, maxlength: 1000, default: "" },
    at: { type: Date, default: Date.now },
  },
  { _id: true }
);

const leadSchema = new mongoose.Schema(
  {
    // ── Ownership: createdBy never changes; assignedTo is who works the lead (null = the creator) ──
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", default: null },

    // ── Who is asking ──
    // Name is optional (quick capture); the phone number is the only required contact detail
    customerName: { type: String, trim: true, maxlength: 100, default: "" },
    phone: {
      type: String,
      required: true,
      match: [PHONE_RE, "Phone must be 10–15 digits, optionally starting with +"],
    },
    altPhone: {
      type: String,
      default: undefined,
      match: [PHONE_RE, "Alternate phone must be 10–15 digits, optionally starting with +"],
    },
    email: {
      type: String,
      lowercase: true,
      trim: true,
      default: undefined,
      match: [/^\S+@\S+\.\S+$/, "Invalid email format"],
    },
    // Set only when a booking is created from this lead
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: "Customer", default: null },

    // ── What they want ──
    adults: {
      type: Number, min: 0, max: 500, default: 0,
      validate: { validator: Number.isInteger, message: "Adults must be a whole number" },
    },
    kids: {
      type: Number, min: 0, max: 500, default: 0,
      validate: { validator: Number.isInteger, message: "Kids must be a whole number" },
    },
    pax: { type: Number, min: 0, max: 1000, default: 0 }, // always adults + kids (set below)
    occasion: { type: String, enum: ["", ...LEAD_OCCASIONS], default: "" },
    occasionOther: { type: String, trim: true, maxlength: 100, default: "" },
    packageInterest: { type: String, trim: true, maxlength: 200, default: "" },
    requirements: { type: String, trim: true, maxlength: 1000, default: "" },

    // ── When (IST calendar dates as YYYY-MM-DD strings) ──
    preferredDate: { type: String, match: YMD_RE, default: undefined }, // optional: the "booking date"
    bookingTime: { type: String, match: TIME_RE, default: undefined }, //   optional: HH:MM, 24-hour (slot start)
    bookingEndTime: { type: String, match: TIME_RE, default: undefined }, // optional: HH:MM, 24-hour (slot end)
    flexible: { type: Boolean, default: false },
    flexibleDays: { type: Number, min: 0, max: 30, default: 0 },
    dateFrom: { type: String, match: YMD_RE }, // derived: preferredDate - flexibleDays
    dateTo: { type: String, match: YMD_RE }, //   derived: preferredDate + flexibleDays
    timePreference: { type: String, enum: LEAD_TIME_PREFS, default: "" },
    durationHours: { type: Number, min: 0.5, max: 24, default: undefined },

    // ── Preferences ──
    yachtPreference: { type: mongoose.Schema.Types.ObjectId, ref: "Yacht", default: null },
    yachtPreferenceName: { type: String, trim: true, maxlength: 120, default: "" },
    budgetMin: { type: Number, min: 0, default: undefined },
    budgetMax: { type: Number, min: 0, default: undefined },
    source: { type: String, enum: LEAD_SOURCES, default: "Other" },

    // ── Pipeline ──
    status: { type: String, enum: ALL_STATUSES, default: "new" },
    lostReason: {
      code: { type: String, enum: LOST_REASON_CODES, default: undefined },
      note: { type: String, trim: true, maxlength: 500, default: undefined },
    },
    closedAt: { type: Date, default: null },
    quotations: { type: [quotationSchema], default: [] },
    activities: { type: [activitySchema], default: [] },

    // ── Follow-up ──
    nextFollowUpAt: { type: Date, default: null },
    followUpCount: { type: Number, default: 0, min: 0 },
    firstContactedAt: { type: Date, default: null },
    lastContactedAt: { type: Date, default: null },
    lastReminderOn: { type: String, default: undefined }, // IST date the daily job last reminded

    // ── Conversion ──
    convertedBookingId: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", default: null },
    convertedAt: { type: Date, default: null },

    // ── Soft delete ──
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// Keep derived values in step: pax = adults + kids, and the date range follows the booking date
leadSchema.pre("validate", function (next) {
  this.pax = (this.adults || 0) + (this.kids || 0);

  if (this.preferredDate && YMD_RE.test(this.preferredDate)) {
    const { dateFrom, dateTo } = deriveRange(
      this.preferredDate,
      this.flexible,
      this.flexibleDays
    );
    this.dateFrom = dateFrom;
    this.dateTo = dateTo;
  } else {
    this.dateFrom = undefined;
    this.dateTo = undefined;
    this.flexible = false;
    this.flexibleDays = 0;
  }
  next();
});

// List / pills / reports (always owner-scoped)
leadSchema.index({ company: 1, createdBy: 1, status: 1, createdAt: -1 });
// Duplicate-phone check
leadSchema.index({ company: 1, createdBy: 1, phone: 1 });
// Daily follow-up job and "due" filter
leadSchema.index({ createdBy: 1, nextFollowUpAt: 1 });
leadSchema.index({ company: 1, assignedTo: 1, status: 1 });

export const LeadModel = mongoose.model("Lead", leadSchema);
