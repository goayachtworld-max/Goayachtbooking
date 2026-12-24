// Helpers for the Lead module. Pure functions, no database access.

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
export const PHONE_RE = /^\+?[0-9]{10,15}$/;
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/; // 24-hour HH:MM

/** True for a real calendar date written as YYYY-MM-DD (rejects 2026-02-31). */
export const isValidYmd = (s) => {
  if (typeof s !== "string" || !YMD_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

/** Today's date in India as YYYY-MM-DD. */
export const todayIST = (now = Date.now()) =>
  new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);

/** Instant at which today (IST) started / ends. */
export const startOfTodayIST = (now = Date.now()) =>
  new Date(`${todayIST(now)}T00:00:00.000+05:30`);
export const endOfTodayIST = (now = Date.now()) =>
  new Date(`${todayIST(now)}T23:59:59.999+05:30`);

/** Add whole days to a YYYY-MM-DD string. */
export const addDaysYmd = (ymd, days) => {
  const d = new Date(`${ymd}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/**
 * Normalise a phone number so the same person always produces the same text.
 *  "+91 98765-43210" / "919876543210" / "09876543210"  ->  "9876543210"
 * Non-Indian numbers keep their digits (and a leading +).
 */
export const normalisePhone = (raw) => {
  if (raw === undefined || raw === null) return "";
  let s = String(raw).trim().replace(/[\s\-().]/g, "");
  if (!s) return "";
  if (/^\+91\d{10}$/.test(s)) return s.slice(3);
  if (/^91\d{10}$/.test(s)) return s.slice(2);
  if (/^0\d{10}$/.test(s)) return s.slice(1);
  return s;
};

/** All stored phone representations (+91, 91, 0, plain 10-digit) to match Leads & Customers reliably. */
export const phoneVariants = (raw) => {
  const norm = normalisePhone(raw);
  if (!norm) return [];
  const cleanRaw = String(raw).trim().replace(/[\s\-().]/g, "");
  const set = new Set([norm]);
  if (cleanRaw) set.add(cleanRaw);
  if (/^\d{10}$/.test(norm)) {
    set.add(`+91${norm}`);
    set.add(`91${norm}`);
    set.add(`0${norm}`);
  }
  return [...set];
};

/**
 * Locked decision: "flexible" means +/- N days around the preferred date.
 * Returns the inclusive range the customer can do.
 * (If the business later wants "N days after", change only this function.)
 */
export const deriveRange = (preferredDate, flexible, flexibleDays) => {
  if (!preferredDate) return { dateFrom: undefined, dateTo: undefined };
  const days = flexible ? Math.max(0, Math.min(30, Number(flexibleDays) || 0)) : 0;
  if (!days) return { dateFrom: preferredDate, dateTo: preferredDate };
  return {
    dateFrom: addDaysYmd(preferredDate, -days),
    dateTo: addDaysYmd(preferredDate, days),
  };
};

/**
 * Accepts "YYYY-MM-DD" (stored as 09:00 IST that day) or a full ISO date-time.
 * Returns a Date, or null when the value is not usable.
 */
export const parseFollowUp = (input) => {
  if (input === null || input === undefined || input === "") return null;
  if (typeof input === "string" && YMD_RE.test(input)) {
    if (!isValidYmd(input)) return null;
    return new Date(`${input}T09:00:00.000+05:30`);
  }
  const d = new Date(input);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** Escape user text before using it inside a RegExp. */
export const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const OPEN_STATUSES = ["new", "contacted", "follow_up", "quotation_sent"];
export const CLOSED_STATUSES = ["converted", "lost", "completed"];
export const ALL_STATUSES = [...OPEN_STATUSES, ...CLOSED_STATUSES];

export const STALE_AFTER_HOURS = 48;
