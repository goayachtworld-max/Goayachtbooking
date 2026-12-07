// Shared constants and small helpers for the Leads screens.

export const STATUS_META = {
  new:            { label: "New",            color: "#1d6fa4", bg: "#e8f3fb" },
  contacted:      { label: "Contacted",      color: "#7c3aed", bg: "#f3ebff" },
  follow_up:      { label: "Follow up",      color: "#0e7490", bg: "#e0f5f8" },
  quotation_sent: { label: "Quotation sent", color: "#b45309", bg: "#fff4e0" },
  converted:      { label: "Converted",      color: "#15803d", bg: "#e7f7ec" },
  lost:           { label: "Not interested", color: "#b91c1c", bg: "#fdecec" }, // stored as "lost"
  completed:      { label: "Completed",      color: "#475569", bg: "#eef1f5" },
};

export const OPEN_STATUSES = ["new", "contacted", "follow_up", "quotation_sent"];
export const STATUS_ORDER = ["new", "contacted", "follow_up", "quotation_sent", "converted", "lost", "completed"];

export const SOURCES = ["WhatsApp", "Instagram", "Call", "Website", "Walk-in", "Referral", "Agent", "Other"];
export const OCCASIONS = ["Birthday", "Anniversary", "Corporate", "Proposal", "Party", "Other"];
export const TIME_PREFS = [
  { value: "", label: "Any time" },
  { value: "morning", label: "Morning" },
  { value: "afternoon", label: "Afternoon" },
  { value: "sunset", label: "Sunset" },
  { value: "evening", label: "Evening" },
  { value: "night", label: "Night" },
];
export const LOST_REASONS = [
  { code: "price_too_high", label: "Price too high" },
  { code: "date_unavailable", label: "Date unavailable" },
  { code: "chose_competitor", label: "Chose a competitor" },
  { code: "no_response", label: "No response" },
  { code: "plan_cancelled", label: "Plan cancelled" },
  { code: "other", label: "Other" },
];
export const QUOTE_CHANNELS = ["WhatsApp", "Email", "Call", "In person", "Other"];

export const FOLLOW_UP_CHOICES = [
  { value: "1", label: "Tomorrow" },
  { value: "2", label: "In 2 days" },
  { value: "3", label: "In 3 days" },
  { value: "7", label: "In 1 week" },
  { value: "none", label: "No reminder" },
];

/* ───────────── dates (India time) ───────────── */

const IST_MS = 5.5 * 60 * 60 * 1000;

export const todayIST = () => new Date(Date.now() + IST_MS).toISOString().slice(0, 10);

export const addDaysYmd = (ymd, days) => {
  const d = new Date(`${ymd}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** "2026-11-10" -> "10 Nov 2026" */
// Stock booking slots (2-hour blocks 6 am – midnight, plus two evening slots). Shared by the form and the card.
export const LEAD_SLOTS = (() => {
  const list = [];
  for (let h = 6; h < 24; h += 2) {
    const hh = (n) => `${String(n % 24).padStart(2, "0")}:00`;
    list.push({ start: hh(h), end: hh(h + 2) });
  }
  list.push({ start: "15:30", end: "17:30" }, { start: "17:30", end: "19:30" });
  return list.sort((a, b) => a.start.localeCompare(b.start));
})();
/** Older leads saved only a start time; if it is a stock slot start, the end is known. */
export const slotEndFor = (start) => LEAD_SLOTS.find((x) => x.start === start)?.end || "";

export const formatYmd = (ymd, withYear = true) => {
  if (!ymd) return "";
  const d = new Date(`${ymd}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return ymd;
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
};

/** An instant -> its calendar date in India (YYYY-MM-DD) */
export const istYmd = (iso) =>
  iso ? new Date(new Date(iso).getTime() + IST_MS).toISOString().slice(0, 10) : "";

export const formatDateTime = (iso) =>
  iso
    ? new Date(iso).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      })
    : "";

/** Preferred date, with the flexible range when there is one */
export const dateText = (lead) => {
  if (!lead?.preferredDate) return "";
  if (lead.flexible && lead.dateFrom && lead.dateTo && lead.dateFrom !== lead.dateTo) {
    return `${formatYmd(lead.preferredDate)} (flexible ${formatYmd(lead.dateFrom, false)} – ${formatYmd(lead.dateTo)})`;
  }
  return formatYmd(lead.preferredDate);
};

/** Date -> the date the follow-up picker needs */
export const followUpYmd = (lead) => istYmd(lead?.nextFollowUpAt);

/* ───────────── money ───────────── */

export const inr = (n) =>
  n === undefined || n === null || n === "" ? "" : `₹${Number(n).toLocaleString("en-IN")}`;

export const budgetText = (lead) => {
  const { budgetMin: a, budgetMax: b } = lead || {};
  if (typeof a === "number" && typeof b === "number") return `${inr(a)} – ${inr(b)}`;
  if (typeof a === "number") return `from ${inr(a)}`;
  if (typeof b === "number") return `up to ${inr(b)}`;
  return "";
};

export const latestQuotation = (lead) =>
  lead?.quotations?.length ? lead.quotations[lead.quotations.length - 1] : null;

export const occasionText = (lead) =>
  lead?.occasion === "Other" && lead?.occasionOther ? lead.occasionOther : lead?.occasion || "";

/* ───────────── WhatsApp ───────────── */

/** 9876543210 -> 919876543210 ; +44... -> 44... */
export const waNumber = (phone) => {
  const p = String(phone || "").replace(/[^\d+]/g, "");
  if (p.startsWith("+")) return p.slice(1);
  if (/^\d{10}$/.test(p)) return `91${p}`;
  return p;
};

// wa.me opens the user's own WhatsApp with the text ready to send.
// Nothing is sent automatically and no WhatsApp session on the server is involved.
export const waLink = (phone, text) =>
  `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`;

export const followUpMessage = (lead) => {
  const first = String(lead?.customerName || "").trim().split(/\s+/)[0] || "Sir/Madam";
  const people = lead?.pax > 0 ? ` for ${lead.pax} ${lead.pax === 1 ? "person" : "people"}` : "";
  const when = lead?.preferredDate ? ` on ${formatYmd(lead.preferredDate)}` : "";
  return (
    `Hello ${first}, this is a follow-up on your yacht inquiry${people}${when}. ` +
    `Any update from your side? Happy to help with dates, pricing or anything else you need.`
  );
};

/** Text that goes into the booking's "Notes" box when a lead is converted */
export const bookingNotesFromLead = (lead) => {
  const parts = [];
  const occ = occasionText(lead);
  if (occ) parts.push(`Occasion: ${occ}`);
  if (lead?.packageInterest) parts.push(`Package: ${lead.packageInterest}`);
  if (lead?.requirements) parts.push(`Note: ${lead.requirements}`);
  return parts.join("\n");
};

export const errorMessage = (err, fallback = "Something went wrong") =>
  err?.response?.data?.message || err?.message || fallback;

/* ───────────── display helpers ───────────── */

/** The name when there is one, otherwise the phone number */
/** Name of a person (employee id) using the people list the server sends with the lead meta. */
export const personName = (meta, id) =>
  (meta?.people || []).find((p) => String(p._id) === String(id))?.name || "";

export const displayName = (lead) => (lead?.customerName || "").trim() || lead?.phone || "Lead";

/** "6 adults · 4 kids" (empty when nothing was entered) */
export const paxText = (lead) => {
  const a = lead?.adults || 0;
  const k = lead?.kids || 0;
  const parts = [];
  if (a) parts.push(`${a} ${a === 1 ? "adult" : "adults"}`);
  if (k) parts.push(`${k} ${k === 1 ? "kid" : "kids"}`);
  return parts.join(" · ");
};

const timeOf = (iso) =>
  new Date(iso)
    .toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true })
    .toLowerCase();

/** When the inquiry came in: "28 Nov 2026 · 4:06 pm" */
export const formatInquiry = (iso) =>
  iso
    ? `${new Date(iso).toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })} · ${timeOf(iso)}`
    : "";

/** "18:30" -> "6:30 pm" */
export const formatTime12 = (hhmm) => {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm || "");
  if (!m) return "";
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h >= 12 ? "pm" : "am"}`;
};

/** When they want to sail: "10 Dec 2026 · 6:30 pm" or "Not set" */
export const bookingText = (lead) => {
  if (!lead?.preferredDate) return "Not set";
  const flex = lead.flexible && lead.flexibleDays ? ` (±${lead.flexibleDays} days)` : "";
  const time = lead.bookingTime
    ? ` · ${formatTime12(lead.bookingTime)}${(lead.bookingEndTime || slotEndFor(lead.bookingTime)) ? ` – ${formatTime12(lead.bookingEndTime || slotEndFor(lead.bookingTime))}` : ""}`
    : "";
  return `${formatYmd(lead.preferredDate)}${time}${flex}`;
};

/** Follow-up wording for a card: "9 days overdue", "Due today", "Tomorrow", "In 3 days", "No follow-up" */
export const dueInfo = (lead) => {
  if (!OPEN_STATUSES.includes(lead?.status)) return null;
  const ymd = istYmd(lead.nextFollowUpAt);
  if (!ymd) return { text: "No follow-up", tone: "none" };
  const diff = Math.round(
    (Date.parse(`${ymd}T00:00:00Z`) - Date.parse(`${todayIST()}T00:00:00Z`)) / 86400000
  );
  if (diff < 0) return { text: `${-diff} day${-diff === 1 ? "" : "s"} overdue`, tone: "over" };
  if (diff === 0) return { text: "Due today", tone: "today" };
  if (diff === 1) return { text: "Tomorrow", tone: "soon" };
  return { text: `In ${diff} days`, tone: "soon" };
};
