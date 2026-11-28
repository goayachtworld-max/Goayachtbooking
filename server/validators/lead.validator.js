import { z } from "zod";
import {
  LEAD_SOURCES,
  LEAD_OCCASIONS,
  LEAD_TIME_PREFS,
  LOST_REASON_CODES,
  QUOTE_CHANNELS,
} from "../models/lead.model.js";
import {
  PHONE_RE,
  isValidYmd,
  normalisePhone,
  parseFollowUp,
  deriveRange,
  todayIST,
} from "../utils/leadHelpers.js";

/* ───────────── small building blocks ───────────── */

const OBJECT_ID_RE = /^[a-f\d]{24}$/i;
const objectId = (label) =>
  z.string({ error: `${label} is required` }).regex(OBJECT_ID_RE, `${label} is not valid`);

// "" or missing -> undefined ("not provided"); null stays null ("clear it")
const blankToUndef = (v) => (v === "" || v === undefined ? undefined : v);

const text = (max, label) =>
  z
    .string({ error: `${label} must be text` })
    .trim()
    .max(max, `${label} is too long (max ${max} characters)`);

const optText = (max, label) => text(max, label).optional();

const numberField = (label, { min, max, int = false }) => {
  let n = z.number({ error: `${label} must be a number` });
  if (int) n = n.int(`${label} must be a whole number`);
  if (min !== undefined) n = n.min(min, `${label} must be at least ${min}`);
  if (max !== undefined) n = n.max(max, `${label} must be at most ${max}`);
  return n;
};

const toNumber = (v) => {
  if (v === "" || v === undefined) return undefined;
  if (v === null) return null;
  return typeof v === "number" ? v : Number(v);
};

const optNumber = (label, opts) =>
  z.preprocess(toNumber, z.union([z.null(), numberField(label, opts)]).optional());

const toBool = (v) => (v === "true" ? true : v === "false" ? false : v);

const ymd = (label) =>
  z
    .string({ error: `${label} is required` })
    .refine(isValidYmd, `${label} must be a valid date (YYYY-MM-DD)`);

const phoneField = (label) =>
  z.preprocess(
    (v) => normalisePhone(v),
    z.string().regex(PHONE_RE, `${label} must be 10–15 digits, optionally starting with +`)
  );

const optPhoneField = (label) =>
  z.preprocess(
    (v) => (v === undefined || v === null ? v : normalisePhone(v)),
    z
      .union([
        z.literal(""),
        z.string().regex(PHONE_RE, `${label} must be 10–15 digits, optionally starting with +`),
      ])
      .optional()
  );

const optEmail = z
  .union([
    z.literal(""),
    z.string().trim().regex(/^\S+@\S+\.\S+$/, "Email address is not valid"),
  ])
  .optional();

// "YYYY-MM-DD" (9:00 IST that day) or a full ISO date-time; null clears it
const followUpField = z.preprocess(
  (v) => (v === "" ? null : v),
  z
    .union([
      z.null(),
      z.string().refine((v) => parseFollowUp(v) !== null, "Follow-up date is not valid"),
    ])
    .optional()
);

/* ───────────── lead fields (create + edit) ───────────── */

const leadFields = {
  customerName: text(100, "Customer name").min(2, "Customer name must be at least 2 characters"),
  phone: phoneField("Phone"),
  altPhone: optPhoneField("Alternate phone"),
  email: optEmail,

  pax: z.preprocess(
    toNumber,
    numberField("Number of guests (pax)", { min: 1, max: 500, int: true })
  ),
  occasion: z.enum(LEAD_OCCASIONS, { error: "Choose a valid occasion" }).optional(),
  occasionOther: optText(100, "Occasion details"),
  packageInterest: optText(200, "Package"),
  requirements: optText(1000, "Special requirements"),

  preferredDate: ymd("Preferred date"),
  flexible: z.preprocess(toBool, z.boolean({ error: "Flexible must be true or false" }).optional()),
  flexibleDays: optNumber("Flexible days", { min: 0, max: 30, int: true }),
  timePreference: z.enum(LEAD_TIME_PREFS, { error: "Choose a valid time preference" }).optional(),
  durationHours: optNumber("Duration (hours)", { min: 0.5, max: 24 }),

  yachtPreference: z.preprocess(
    (v) => (v === "" ? null : v),
    z.union([z.null(), objectId("Yacht")]).optional()
  ),
  budgetMin: optNumber("Minimum budget", { min: 0 }),
  budgetMax: optNumber("Maximum budget", { min: 0 }),
  source: z.enum(LEAD_SOURCES, { error: "Choose a valid source" }).optional(),

  nextFollowUpAt: followUpField,
};

// Rules that look at several fields together
const crossChecks = (d, ctx) => {
  if (
    typeof d.budgetMin === "number" &&
    typeof d.budgetMax === "number" &&
    d.budgetMin > d.budgetMax
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["budgetMax"],
      message: "Maximum budget must be at least the minimum budget",
    });
  }
  if (d.occasion === "Other" && !(d.occasionOther && d.occasionOther.trim())) {
    ctx.addIssue({
      code: "custom",
      path: ["occasionOther"],
      message: "Please describe the occasion when you choose “Other”",
    });
  }
};

/* ───────────── create ───────────── */

export const createLeadSchema = z
  .object({
    // Required only when the user belongs to several companies (checked in the controller)
    company: z.preprocess(blankToUndef, objectId("Company").optional()),
    ...leadFields,
  })
  .superRefine((d, ctx) => {
    crossChecks(d, ctx);
    if (d.preferredDate && isValidYmd(d.preferredDate)) {
      const { dateTo } = deriveRange(d.preferredDate, d.flexible, d.flexibleDays);
      if (dateTo < todayIST()) {
        ctx.addIssue({
          code: "custom",
          path: ["preferredDate"],
          message: "The preferred date (and flexible range) is already in the past",
        });
      }
    }
  });

/* ───────────── edit (every field optional) ───────────── */

export const updateLeadSchema = z
  .object(leadFields)
  .partial()
  .superRefine(crossChecks);

/* ───────────── status ───────────── */

export const statusSchema = z
  .object({
    status: z.enum(["contacted", "lost", "completed"], {
      error: "Status must be contacted, lost or completed",
    }),
    lostReason: z
      .object({
        code: z.enum(LOST_REASON_CODES, { error: "Choose a valid lost reason" }),
        note: optText(500, "Lost reason note"),
      })
      .optional(),
    note: optText(500, "Note"),
  })
  .superRefine((d, ctx) => {
    if (d.status === "lost") {
      if (!d.lostReason) {
        ctx.addIssue({ code: "custom", path: ["lostReason"], message: "A lost reason is required" });
      } else if (d.lostReason.code === "other" && !(d.lostReason.note && d.lostReason.note.trim())) {
        ctx.addIssue({
          code: "custom",
          path: ["lostReason", "note"],
          message: "Please add a note when the reason is “other”",
        });
      }
    }
    if (d.status === "completed" && !(d.note && d.note.trim())) {
      ctx.addIssue({
        code: "custom",
        path: ["note"],
        message: "A note is required to mark a lead completed",
      });
    }
  });

/* ───────────── quotation ───────────── */

export const quotationSchema = z
  .object({
    amount: z.preprocess(toNumber, numberField("Quotation amount", { min: 1 })),
    tokenAmount: optNumber("Token amount", { min: 0 }),
    yachtId: z.preprocess(
      (v) => (v === "" ? null : v),
      z.union([z.null(), objectId("Yacht")]).optional()
    ),
    yachtName: optText(120, "Yacht name"),
    validUntil: z.preprocess(
      blankToUndef,
      ymd("Valid until")
        .refine((v) => v >= todayIST(), "Valid-until date cannot be in the past")
        .optional()
    ),
    sentVia: z.enum(QUOTE_CHANNELS, { error: "Choose a valid channel" }).optional(),
    note: optText(500, "Note"),
  })
  .superRefine((d, ctx) => {
    if (typeof d.tokenAmount === "number" && d.tokenAmount > d.amount) {
      ctx.addIssue({
        code: "custom",
        path: ["tokenAmount"],
        message: "Token amount cannot be more than the quotation amount",
      });
    }
  });

/* ───────────── activity ───────────── */

export const activitySchema = z
  .object({
    type: z.enum(["note", "call", "followup", "whatsapp"], {
      error: "Activity type must be note, call, followup or whatsapp",
    }),
    text: optText(1000, "Text"),
    nextFollowUpAt: followUpField,
  })
  .superRefine((d, ctx) => {
    if ((d.type === "note" || d.type === "call") && !(d.text && d.text.trim())) {
      ctx.addIssue({ code: "custom", path: ["text"], message: "Please write a short note" });
    }
  });

/* ───────────── convert ───────────── */

export const convertSchema = z.object({
  bookingId: objectId("Booking"),
});
