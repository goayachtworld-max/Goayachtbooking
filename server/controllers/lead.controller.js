import mongoose from "mongoose";
import { LeadModel } from "../models/lead.model.js";
import { BookingModel } from "../models/booking.model.js";
import { CustomerModel } from "../models/customer.model.js";
import { YachtModel } from "../models/yacht.model.js";
import { CompanyModel } from "../models/company.model.js";
import { EmployeeModel } from "../models/employee.model.js";
import { NotificationModel } from "../models/notification.model.js";
import { getIO } from "../socket.js";
import {
  OPEN_STATUSES,
  ALL_STATUSES,
  addDaysYmd,
  STALE_AFTER_HOURS,
  YMD_RE,
  deriveRange,
  endOfTodayIST,
  startOfTodayIST,
  escapeRegex,
  normalisePhone,
  phoneVariants,
  parseFollowUp,
  todayIST,
} from "../utils/leadHelpers.js";

/* ──────────────────────────────────────────────────────────────
   ACCESS MODEL (important)
   Every query is filtered by the logged-in user's role AND the user's own
   companies. Nothing the browser sends can widen that filter. A lead the
   person may not see behaves exactly like a lead that does not exist (404).
   - admin    : every lead of their companies (own + staff + backdesk)
   - staff    : leads they created, leads assigned to them, and leads that
                belong to the admins of their company
   - backdesk : only leads they created
   A lead's assignee is assignedTo, or its creator when assignedTo is empty.
   ────────────────────────────────────────────────────────────── */

/* ───────────── notifications ─────────────
   1. staff (onsite) creates / updates / changes status / adds note on a lead -> company admins
   2. lead assigned to staff -> that staff member
   3. another user acts on a lead assigned to staff -> that staff member
   Never notifies the actor themselves. */
const STATUS_LABELS = {
  new: "New",
  contacted: "Contacted",
  follow_up: "Follow-up",
  quotation_sent: "Quotation Sent",
  converted: "Converted",
  lost: "Not Interested",
  completed: "Completed",
};

const clipText = (s, max = 90) => {
  const clean = String(s || "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
};

const leadDisplay = (lead) => {
  const name = lead.customerName?.trim();
  const phone = lead.phone?.trim();
  if (name && phone) return `${name} (${phone})`;
  return name || phone || "a lead";
};

const prettyDate = (value) => {
  if (!value) return "";
  const d = value instanceof Date ? value : new Date(`${value}T00:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });
};

const sendLeadNotification = async ({ company, recipients, title, message, type, leadId, actorId }) => {
  try {
    const ids = [...new Set(recipients.map(String))].filter((id) => id !== String(actorId));
    if (!ids.length) return;
    const notification = await NotificationModel.create({ company, title, message, type, leadId, recipients: ids, createdBy: actorId });
    try {
      const io = getIO();
      ids.forEach((id) => io.to(id).emit("notification:new", notification));
    } catch {
      // socket not ready: it is saved and shows in the bell anyway
    }
  } catch (err) {
    console.error("[leads] notification failed:", err.message); // never block the real action
  }
};

/** Notify company admins (when staff acts) and/or assigned staff (when another user acts). */
const notifyLeadChange = (
  req,
  lead,
  { title, message, type = "lead_activity", notifyAdmins: allowAdmins = true, notifyAssignee: allowAssignee = true }
) => {
  const isStaffActor = req.user.type === "onsite";
  const assigneeId = lead.assignedTo || lead.createdBy;
  const checkAdmins = allowAdmins && isStaffActor;
  const checkAssignee = allowAssignee && assigneeId && String(assigneeId) !== String(req.user.id);

  if (!checkAdmins && !checkAssignee) return;

  (async () => {
    const [admins, assignee, actor] = await Promise.all([
      checkAdmins
        ? EmployeeModel.find({ type: "admin", company: lead.company, status: { $ne: "inactive" } }).distinct("_id")
        : [],
      checkAssignee
        ? EmployeeModel.findById(assigneeId).select("type status").lean()
        : null,
      EmployeeModel.findById(req.user.id).select("name").lean(),
    ]);

    const actorName = actor?.name || (isStaffActor ? "Staff" : "Admin");
    const resolvedMsg = typeof message === "function" ? message(actorName) : message;

    const recipients = [...admins];
    if (assignee && assignee.type === "onsite" && assignee.status !== "inactive") {
      recipients.push(assignee._id);
    }

    await sendLeadNotification({
      company: lead.company,
      recipients,
      title,
      message: resolvedMsg,
      type,
      leadId: lead._id,
      actorId: req.user.id,
    });
  })().catch((err) => console.error("[leads] notification failed:", err.message));
};

const MAX_ACTIVITIES = 500;
const MAX_QUOTATIONS = 50;

const LOST_LABELS = {
  price_too_high: "Price too high",
  date_unavailable: "Date unavailable",
  chose_competitor: "Chose a competitor",
  no_response: "No response",
  plan_cancelled: "Plan cancelled",
  other: "Other",
};

const httpError = (status, message) => {
  const err = new Error(message);
  err.status = status;
  return err;
};

const toOid = (id) => new mongoose.Types.ObjectId(id);

const userCompanyIds = (req) =>
  (req.user.company || []).filter((id) => mongoose.isValidObjectId(id)).map(toOid);

/** Leads whose assignee is one of `ids` (assignedTo, or the creator when assignedTo is empty). */
const assigneeIn = (ids) => [{ assignedTo: { $in: ids } }, { assignedTo: null, createdBy: { $in: ids } }];

/** Base filter: the leads this user may see, only in their companies, never deleted. */
const ownScope = (req, extra = {}) => {
  const me = toOid(req.user.id);
  const base = { company: { $in: userCompanyIds(req) }, isDeleted: { $ne: true }, ...extra };
  if (req.user.type === "admin") {
    const backdeskIds = req.leadBackdeskIds || [];
    if (!backdeskIds.length) return base;
    return { ...base, $and: [...(base.$and || []), { createdBy: { $nin: backdeskIds } }] };
  }
  if (req.user.type === "onsite") {
    const admins = req.leadAdminIds || [];
    // $and keeps this apart from the search $or used by the list
    return { ...base, $and: [...(base.$and || []), { $or: [{ createdBy: me }, ...assigneeIn([me, ...admins])] }] };
  }
  return { ...base, createdBy: me };
};

const findOwnLead = async (req, id) => {
  if (!mongoose.isValidObjectId(id)) return null;
  return LeadModel.findOne(ownScope(req, { _id: toOid(id) }));
};

// Query-string values can arrive as arrays (?a=1&a=2); only accept plain strings
const qStr = (v) => (typeof v === "string" ? v : "");

const notFound = (res) =>
  res.status(404).json({ success: false, message: "Lead not found" });

const isOpen = (lead) => OPEN_STATUSES.includes(lead.status);

const money = (n) => `₹${Number(n).toLocaleString("en-IN")}`;

/** Plain object + computed flags the screens need. */
const decorate = (doc) => {
  const l = typeof doc.toObject === "function" ? doc.toObject() : { ...doc };
  const open = OPEN_STATUSES.includes(l.status);
  const now = Date.now();
  const lastTouch = new Date(l.lastContactedAt || l.createdAt).getTime();
  const fu = l.nextFollowUpAt ? new Date(l.nextFollowUpAt).getTime() : null;
  const todayStart = startOfTodayIST(now).getTime();
  const todayEnd = endOfTodayIST(now).getTime();
  l.assignedTo = l.assignedTo || l.createdBy; // default assignee is whoever created it
  l.isStale = open && now - lastTouch > STALE_AFTER_HOURS * 3600 * 1000;
  l.isOverdue = open && fu !== null && fu < todayStart;
  l.isDueToday = open && fu !== null && fu >= todayStart && fu <= todayEnd;
  return l;
};

// 09:00 IST, N days from today
const followUpIn = (days) => parseFollowUp(addDaysYmd(todayIST(), days));
const istDateText = (date) => new Date(date.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

const pushActivity = (lead, type, text) => {
  lead.activities.push({ type, text, at: new Date() });
};

const markContacted = (lead, when = new Date()) => {
  if (!lead.firstContactedAt) lead.firstContactedAt = when;
  lead.lastContactedAt = when;
};

/** Yacht must exist in the lead's company. Returns its name, or throws 400. */
const resolveYachtName = async (yachtId, company) => {
  const yacht = await YachtModel.findOne({ _id: yachtId, company }).select("name").lean();
  if (!yacht) throw httpError(400, "That yacht does not belong to this company");
  return yacht.name;
};

/* ───────────────────────── meta (dropdown data) ───────────────────────── */

// The caller's own companies and active yachts, for the lead form dropdowns.
export const getMeta = async (req, res) => {
  const ids = userCompanyIds(req);
  const [companies, yachts, people] = await Promise.all([
    CompanyModel.find({ _id: { $in: ids } }).select("name").sort({ name: 1 }).lean(),
    YachtModel.find({ company: { $in: ids }, status: { $ne: "inactive" } })
      .select("name company capacity sailStartTime sailEndTime duration specialSlotTimes")
      .sort({ name: 1 })
      .lean(),
    // Team members (admin & onsite) for assignee display/dropdowns; agents see only themselves
    EmployeeModel.find(
      req.user.type === "backdesk"
        ? { _id: req.user.id }
        : { company: { $in: ids }, status: { $ne: "inactive" }, type: { $in: ["admin", "onsite"] } }
    )
      .select("name type company")
      .sort({ name: 1 })
      .lean(),
  ]);
  res.json({ success: true, companies, yachts, people, me: { id: req.user.id, type: req.user.type } });
};

/* ───────────────────────── create ───────────────────────── */

export const createLead = async (req, res) => {
  const b = req.body;
  const companies = req.user.company || [];

  // Company: auto when the user has exactly one, required when several
  let company;
  if (b.company) {
    const wanted = String(b.company).toLowerCase();
    if (!companies.includes(wanted)) {
      throw httpError(403, "You do not belong to that company");
    }
    company = wanted;
  } else if (companies.length === 1) {
    company = companies[0];
  } else if (companies.length === 0) {
    throw httpError(400, "Your account is not linked to any company");
  } else {
    throw httpError(400, "Please choose a company for this lead");
  }

  let assignedTo = req.user.id;
  let assignedUser = null;
  if (b.assignedTo && String(b.assignedTo) !== String(req.user.id)) {
    if (req.user.type !== "admin") throw httpError(403, "Only an admin can assign leads");
    assignedUser = await EmployeeModel.findOne({
      _id: b.assignedTo,
      company,
      type: { $in: ["admin", "onsite"] },
      status: { $ne: "inactive" },
    }).select("name type");
    if (!assignedUser) throw httpError(400, "That person cannot be given this lead");
    assignedTo = assignedUser._id;
  }

  const flexible = b.flexible === true;
  const lead = new LeadModel({
    company,
    createdBy: req.user.id,
    assignedTo,
    customerName: b.customerName || "",
    phone: b.phone,
    altPhone: b.altPhone || undefined,
    email: b.email || undefined,
    adults: b.adults || 0,
    kids: b.kids || 0, // pax is worked out from adults + kids by the model
    occasion: b.occasion || "",
    occasionOther: b.occasion === "Other" ? b.occasionOther || "" : "",
    packageInterest: b.packageInterest || "",
    requirements: b.requirements || "",
    preferredDate: b.preferredDate || undefined,
    bookingTime: b.bookingTime || undefined,
    bookingEndTime: b.bookingTime ? b.bookingEndTime || undefined : undefined,
    flexible,
    flexibleDays: flexible ? b.flexibleDays || 0 : 0,
    timePreference: b.timePreference || "",
    durationHours: typeof b.durationHours === "number" ? b.durationHours : undefined,
    budgetMin: typeof b.budgetMin === "number" ? b.budgetMin : undefined,
    budgetMax: typeof b.budgetMax === "number" ? b.budgetMax : undefined,
    source: b.source || "Other",
    status: "new",
  });

  if (b.yachtPreference) {
    lead.yachtPreference = b.yachtPreference;
    lead.yachtPreferenceName = await resolveYachtName(b.yachtPreference, company);
  }
  if (b.nextFollowUpAt) lead.nextFollowUpAt = parseFollowUp(b.nextFollowUpAt);

  pushActivity(lead, "system", "Lead created");
  if (assignedUser) pushActivity(lead, "system", `Assigned to ${assignedUser.name}`);
  await lead.save();

  if (newlyAssignedOnsite) {
    (async () => {
      const actor = await EmployeeModel.findById(req.user.id).select("name").lean();
      const actorName = actor?.name || "Admin";
      await sendLeadNotification({
        company: lead.company,
        recipients: [newlyAssignedOnsite._id],
        title: "New lead assigned",
        message:
          `${actorName} assigned lead ${leadDisplay(lead)}` +
          (lead.preferredDate ? ` · Date: ${prettyDate(lead.preferredDate)}` : "") +
          " to you",
        type: "lead_assigned",
        leadId: lead._id,
        actorId: req.user.id,
      });
    })().catch((err) => console.error("[leads] notification failed:", err.message));
  }

  console.log(`[leads] created ${lead._id} by ${req.user.id}`);
  const wasAssignedToOther = assignedUser && String(assignedUser._id) !== String(req.user.id);
  notifyLeadChange(req, lead, {
    title: wasAssignedToOther ? "New lead assigned" : "New lead created",
    type: wasAssignedToOther ? "lead_assigned" : "lead_created",
    message: (actorName) =>
      (wasAssignedToOther
        ? `${actorName} assigned lead ${leadDisplay(lead)} to you`
        : `${actorName} created lead for ${leadDisplay(lead)}`) +
      (lead.preferredDate ? ` · Date: ${prettyDate(lead.preferredDate)}` : "") +
      (lead.yachtPreferenceName ? ` · ${lead.yachtPreferenceName}` : ""),
  });
  res.status(201).json({ success: true, lead: decorate(lead) });
};

/* ───────────────────────── duplicate & cross check ───────────────────────── */

// Checks open Leads and active Bookings matching the phone number:
// - Admin & Staff (onsite): checks Admin + Staff entries only (never Agent/backdesk entries)
// - Agent (backdesk): checks ONLY the Agent's own leads (createdBy: me) and own bookings (employeeId: me)
export const checkDuplicate = async (req, res) => {
  const variants = phoneVariants(req.query.phone);
  if (!variants.length) return res.json({ success: true, matches: [], bookingMatches: [] });

  const userCompanies = userCompanyIds(req);
  const wantedCompany =
    req.query.companyId && mongoose.isValidObjectId(req.query.companyId)
      ? toOid(req.query.companyId)
      : null;
  const companyIds =
    wantedCompany && userCompanies.some((c) => String(c) === String(wantedCompany))
      ? [wantedCompany]
      : userCompanies;

  if (!companyIds.length) return res.json({ success: true, matches: [], bookingMatches: [] });

  const isAgent = req.user.type === "backdesk";
  const me = toOid(req.user.id);
  const backdeskIds = req.leadBackdeskIds || [];

  const leadFilter = {
    company: { $in: companyIds },
    isDeleted: { $ne: true },
    status: { $in: OPEN_STATUSES },
    $or: [{ phone: { $in: variants } }, { altPhone: { $in: variants } }],
  };
  if (isAgent) {
    leadFilter.createdBy = me;
  } else if (backdeskIds.length) {
    leadFilter.createdBy = { $nin: backdeskIds };
  }
  if (req.query.excludeId && mongoose.isValidObjectId(req.query.excludeId)) {
    leadFilter._id = { $ne: toOid(req.query.excludeId) };
  }

  const [rawLeads, matchedCustomers] = await Promise.all([
    LeadModel.find(leadFilter)
      .populate("assignedTo", "name")
      .populate("createdBy", "name")
      .select("customerName status preferredDate createdAt assignedTo createdBy")
      .sort({ createdAt: -1 })
      .limit(5)
      .lean(),
    CustomerModel.find({
      company: { $in: companyIds },
      $or: [{ contact: { $in: variants } }, { alternateContact: { $in: variants } }],
    })
      .select("_id name contact")
      .lean(),
  ]);

  const matches = rawLeads.map((l) => ({
    _id: l._id,
    customerName: l.customerName || "",
    status: l.status,
    preferredDate: l.preferredDate || "",
    createdAt: l.createdAt,
    assigneeName: l.assignedTo?.name || l.createdBy?.name || "",
    isOwn: String(l.assignedTo?._id || l.createdBy?._id || "") === String(req.user.id),
  }));

  let bookingMatches = [];
  if (matchedCustomers.length > 0) {
    const today = todayIST();
    const now = new Date();
    const bookingFilter = {
      company: { $in: companyIds },
      customerId: { $in: matchedCustomers.map((c) => c._id) },
      status: { $ne: "cancelled" },
      date: { $gte: new Date(`${today}T00:00:00.000Z`) },
    };
    if (isAgent) {
      bookingFilter.employeeId = me;
    } else if (backdeskIds.length) {
      bookingFilter.employeeId = { $nin: backdeskIds };
    }

    const rawBookings = await BookingModel.find(bookingFilter)
      .populate("yachtId", "name")
      .populate("customerId", "name contact")
      .populate("employeeId", "name")
      .select("date startTime endTime status yachtId customerId employeeId")
      .sort({ date: 1, startTime: 1 })
      .limit(10)
      .lean();

    bookingMatches = rawBookings
      .map((b) => {
        const dateYmd = b.date ? new Date(b.date).toISOString().slice(0, 10) : "";
        const isCompleted = Boolean(dateYmd && b.endTime && new Date(`${dateYmd}T${b.endTime}:00+05:30`) < now);
        return {
          _id: b._id,
          customerName: b.customerId?.name || "",
          yachtName: b.yachtId?.name || "",
          employeeName: b.employeeId?.name || "",
          date: dateYmd,
          startTime: b.startTime || "",
          endTime: b.endTime || "",
          status: b.status,
          isUpcoming: Boolean(dateYmd && !isCompleted),
        };
      })
      .filter((b) => b.isUpcoming)
      .slice(0, 5);
  }

  res.json({ success: true, matches, bookingMatches });
};

/**
 * Auto-convert matching open Leads when a booking is created:
 * - Agent (backdesk) booking: converts ONLY that Agent's own open leads
 * - Admin / Staff booking: converts ONLY Admin + Staff open leads (never Agent leads)
 */
export const autoConvertLeadsForBooking = async (req, { companyId, phones = [], booking }) => {
  const variantSet = new Set();
  phones.forEach((p) => phoneVariants(p).forEach((v) => variantSet.add(v)));
  const variants = [...variantSet];
  if (!variants.length || !companyId || !booking?._id) return 0;

  const backdeskIds = await EmployeeModel.find({ company: companyId, type: "backdesk" }).distinct("_id");
  const backdeskSet = new Set(backdeskIds.map(String));
  const bookingOwnerId = String(booking.employeeId || req.user.id);
  const isAgentFlow = req.user?.type === "backdesk" || backdeskSet.has(bookingOwnerId);

  const now = new Date();
  const leadQuery = {
    company: companyId,
    isDeleted: { $ne: true },
    status: { $in: OPEN_STATUSES },
    convertedBookingId: null,
    $or: [{ phone: { $in: variants } }, { altPhone: { $in: variants } }],
  };
  if (isAgentFlow) {
    leadQuery.createdBy = toOid(req.user?.type === "backdesk" ? req.user.id : bookingOwnerId);
  } else if (backdeskIds.length) {
    leadQuery.createdBy = { $nin: backdeskIds };
  }

  const matching = await LeadModel.find(leadQuery)
    .select("_id")
    .lean();

  let convertedCount = 0;
  for (const row of matching) {
    const updated = await LeadModel.findOneAndUpdate(
      { _id: row._id, status: { $in: OPEN_STATUSES }, convertedBookingId: null },
      {
        $set: {
          status: "converted",
          convertedBookingId: booking._id,
          convertedAt: now,
        },
        $push: {
          activities: {
            type: "status",
            text: "Auto-converted: booking created for this phone number",
            at: now,
          },
        },
      },
      { new: true }
    );
    if (!updated) continue;
    convertedCount++;
    if (!isAgentFlow) {
      notifyLeadChange(req, updated, {
        title: "Lead converted to booking",
        type: "lead_converted",
        message: (actorName) =>
          `${actorName} created a booking — lead ${leadDisplay(updated)} marked as Converted`,
        notifyAdmins: req.user?.type !== "admin",
        notifyAssignee: true,
      });
    }
  }
  return convertedCount;
};

/* ───────────────────────── list ───────────────────────── */

const cleanPositiveInt = (v, fallback, max) => {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(n, max);
};

const istDayStart = (ymd) => new Date(`${ymd}T00:00:00.000+05:30`);
const istDayEnd = (ymd) => new Date(`${ymd}T23:59:59.999+05:30`);

export const listLeads = async (req, res) => {
  const q = req.query;
  const page = cleanPositiveInt(q.page, 1, 100000);
  const limit = cleanPositiveInt(q.limit, 20, 100);

  // company filter: honoured only for the user's own companies
  const extra = {};
  const companyQ = qStr(q.company);
  if (companyQ && mongoose.isValidObjectId(companyQ) && userCompanyIds(req).some((c) => c.equals(companyQ))) {
    extra.company = toOid(companyQ);
  }
  const base = ownScope(req, extra);

  const filter = { ...base };

  if (q.status) {
    // "open" stands for every status that is still being worked on
    const wanted = [
      ...new Set(
        String(q.status)
          .split(",")
          .map((s) => s.trim())
          .flatMap((s) => (s === "open" ? OPEN_STATUSES : [s]))
          .filter((s) => ALL_STATUSES.includes(s))
      ),
    ];
    if (wanted.length) filter.status = { $in: wanted };
  }
  if (q.source) filter.source = String(q.source);

  const assigneeScope = qStr(q.assignee);
  if (assigneeScope === "self") {
    const me = toOid(req.user.id);
    filter.$and = [...(filter.$and || []), { $or: assigneeIn([me]) }];
  } else if (mongoose.isValidObjectId(assigneeScope)) {
    const targetId = toOid(assigneeScope);
    filter.$and = [...(filter.$and || []), { $or: assigneeIn([targetId]) }];
  }

  if (qStr(q.q).trim()) {
    const raw = qStr(q.q).trim().slice(0, 60);
    const digits = raw.replace(/\D/g, "");
    const rx = { $regex: escapeRegex(raw), $options: "i" };
    const or = [
      { customerName: rx },
      { yachtPreferenceName: rx },
      { requirements: rx },
      { "activities.text": rx },
      { "quotations.note": rx },
      { "lostReason.note": rx },
      { packageInterest: rx },
    ];
    if (digits.length >= 3) {
      const digitRx = { $regex: escapeRegex(digits) };
      or.push({ phone: digitRx }, { altPhone: digitRx });
    }
    const [yachtIds, empIds] = await Promise.all([
      YachtModel.find({ company: { $in: userCompanyIds(req) }, name: rx }).select("_id").limit(50).lean(),
      EmployeeModel.find({ company: { $in: userCompanyIds(req) }, name: rx }).select("_id").limit(50).lean(),
    ]);
    if (yachtIds.length) or.push({ yachtPreference: { $in: yachtIds.map((y) => y._id) } });
    if (empIds.length) {
      const ids = empIds.map((e) => e._id);
      or.push({ assignedTo: { $in: ids } }, { assignedTo: null, createdBy: { $in: ids } });
    }
    filter.$or = or;
  }

  // ── filters: yacht · booking in X days / range / weekend · pax range · due date ──
  const todayYmd = todayIST();
  const istNow = new Date(Date.now() + 5.5 * 3600 * 1000);
  const dow = istNow.getUTCDay(); // 0=Sun .. 6=Sat in IST
  const weekendDates =
    dow === 0 ? [todayYmd]
    : dow === 6 ? [todayYmd, addDaysYmd(todayYmd, 1)]
    : [addDaysYmd(todayYmd, 6 - dow), addDaysYmd(todayYmd, 7 - dow)];
  const tomorrowYmd = addDaysYmd(todayYmd, 1);
  const plus3Ymd = addDaysYmd(todayYmd, 3);
  const plus7Ymd = addDaysYmd(todayYmd, 7);

  if (mongoose.isValidObjectId(qStr(q.yacht))) filter.yachtPreference = toOid(qStr(q.yacht));
  const bi = qStr(q.bookingIn);
  let rideFiltered = false;
  if (/^\d{1,2}$/.test(bi)) {
    filter.preferredDate = addDaysYmd(todayYmd, Number(bi));
    rideFiltered = true;
  } else if (bi === "within3") {
    filter.preferredDate = { $gte: todayYmd, $lte: plus3Ymd };
    rideFiltered = true;
  } else if (bi === "within7") {
    filter.preferredDate = { $gte: todayYmd, $lte: plus7Ymd };
    rideFiltered = true;
  } else if (bi === "weekend") {
    filter.preferredDate = { $in: weekendDates };
    rideFiltered = true;
  }
  if (rideFiltered) {
    // Ride filters neglect converted, not interested (lost), and completed leads
    if (!filter.status) {
      filter.status = { $in: OPEN_STATUSES };
    } else if (Array.isArray(filter.status.$in)) {
      filter.status.$in = filter.status.$in.filter((s) => OPEN_STATUSES.includes(s));
    }
  }
  if (/^\d{1,4}$/.test(qStr(q.paxMin)) || /^\d{1,4}$/.test(qStr(q.paxMax))) {
    filter.pax = {};
    if (/^\d{1,4}$/.test(qStr(q.paxMin))) filter.pax.$gte = Number(q.paxMin);
    if (/^\d{1,4}$/.test(qStr(q.paxMax))) filter.pax.$lte = Number(q.paxMax);
  }
  if (q.dueFilter) {
    const t0 = startOfTodayIST().getTime();
    const day = 86400000;
    const ranges = {
      overdue: { $ne: null, $lt: new Date(t0) },
      today: { $gte: new Date(t0), $lt: new Date(t0 + day) },
      tomorrow: { $gte: new Date(t0 + day), $lt: new Date(t0 + 2 * day) },
      week: { $gte: new Date(t0), $lt: new Date(t0 + 8 * day) },
      none: null,
    };
    if (q.dueFilter in ranges) {
      filter.status = { $in: OPEN_STATUSES };
      filter.$and = [...(filter.$and || []), { nextFollowUpAt: ranges[q.dueFilter] }];
    }
  }

  if (YMD_RE.test(q.createdFrom || "") || YMD_RE.test(q.createdTo || "")) {
    filter.createdAt = {};
    if (YMD_RE.test(q.createdFrom || "")) filter.createdAt.$gte = istDayStart(q.createdFrom);
    if (YMD_RE.test(q.createdTo || "")) filter.createdAt.$lte = istDayEnd(q.createdTo);
  }
  // "event date": the lead's possible date range overlaps the window
  if (YMD_RE.test(q.eventFrom || "")) filter.dateTo = { $gte: q.eventFrom };
  if (YMD_RE.test(q.eventTo || "")) filter.dateFrom = { $lte: q.eventTo };

  const endToday = endOfTodayIST();
  if (q.followUpDue === "true") {
    // "Due today": follow-up date is today (overdue ones live under Overdue)
    filter.status = { $in: OPEN_STATUSES };
    filter.nextFollowUpAt = { $gte: startOfTodayIST(), $lte: endToday };
  }
  if (q.followUps === "true") {
    // "Follow-ups": every open lead with a follow-up from today onwards, soonest first
    filter.status = { $in: OPEN_STATUSES };
    filter.nextFollowUpAt = { $gte: startOfTodayIST() };
  }
  if (q.convertedToday === "true") filter.convertedAt = { $gte: startOfTodayIST() }; // leads converted today
  if (q.overdue === "true") {
    filter.status = { $in: OPEN_STATUSES };
    filter.nextFollowUpAt = { $ne: null, $lt: startOfTodayIST() };
  }
  if (q.stale === "true") {
    const cutoff = new Date(Date.now() - STALE_AFTER_HOURS * 3600 * 1000);
    filter.status = { $in: OPEN_STATUSES };
    filter.$expr = { $lt: [{ $ifNull: ["$lastContactedAt", "$createdAt"] }, cutoff] };
  }

  let sort = { createdAt: -1, _id: -1 };
  if (q.sort === "oldest") sort = { createdAt: 1, _id: 1 };
  else if (q.sort === "newest") sort = { createdAt: -1, _id: -1 };
  else if (!q.sort && (q.followUpDue === "true" || q.overdue === "true" || q.followUps === "true")) {
    sort = { nextFollowUpAt: 1, createdAt: -1, _id: -1 };
  }

  // Aggregation sort modes: nearest booking date ("event") and follow-up due date ("due").
  // Explicit q.sort takes precedence everywhere; default is newest creation date/time first.
  const sortMode = ["event", "due"].includes(q.sort) ? q.sort : null;
  const pageQuery = sortMode
    ? LeadModel.aggregate([
        { $match: filter },
        {
          $addFields: {
            _due: { $ifNull: ["$nextFollowUpAt", new Date("9999-01-01")] },
            _ride: {
              $cond: [
                { $eq: [{ $ifNull: ["$preferredDate", ""] }, ""] },
                "8",
                { $cond: [{ $lt: ["$preferredDate", todayYmd] }, { $concat: ["9", "$preferredDate"] }, "$preferredDate"] },
              ],
            },
          },
        },
        {
          $sort:
            sortMode === "event"
              ? { _ride: 1, createdAt: -1, _id: 1 }   // nearest upcoming booking date first
              : { _due: 1, createdAt: -1, _id: 1 },   // follow-up due date, soonest first
        },
        { $skip: (page - 1) * limit },
        { $limit: limit },
        { $project: { activities: 0, _ride: 0, _due: 0 } },
      ])
    : LeadModel.find(filter).select("-activities").sort(sort).skip((page - 1) * limit).limit(limit);

  const t0 = startOfTodayIST();

  const [leads, total, statusRows, dueCount, overdueCount, convertedToday, followUpCount, facetRows] = await Promise.all([
    pageQuery,
    LeadModel.countDocuments(filter),
    LeadModel.aggregate([{ $match: base }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
    LeadModel.countDocuments({
      ...base,
      status: { $in: OPEN_STATUSES },
      nextFollowUpAt: { $gte: t0, $lte: endToday },
    }),
    LeadModel.countDocuments({
      ...base,
      status: { $in: OPEN_STATUSES },
      nextFollowUpAt: { $ne: null, $lt: t0 },
    }),
    LeadModel.countDocuments(ownScope(req, { status: "converted", convertedAt: { $gte: t0 } })),
    LeadModel.countDocuments({ ...base, status: { $in: OPEN_STATUSES }, nextFollowUpAt: { $gte: t0 } }),
    LeadModel.aggregate([
      { $match: base },
      {
        $facet: {
          rideToday: [{ $match: { status: { $in: OPEN_STATUSES }, preferredDate: todayYmd } }, { $count: "n" }],
          rideTomorrow: [{ $match: { status: { $in: OPEN_STATUSES }, preferredDate: tomorrowYmd } }, { $count: "n" }],
          ride3d: [{ $match: { status: { $in: OPEN_STATUSES }, preferredDate: { $gte: todayYmd, $lte: plus3Ymd } } }, { $count: "n" }],
          rideWeekend: [{ $match: { status: { $in: OPEN_STATUSES }, preferredDate: { $in: weekendDates } } }, { $count: "n" }],
          pax1_10: [{ $match: { pax: { $gte: 1, $lte: 10 } } }, { $count: "n" }],
          pax11_20: [{ $match: { pax: { $gte: 11, $lte: 20 } } }, { $count: "n" }],
          pax21plus: [{ $match: { pax: { $gte: 21 } } }, { $count: "n" }],
        },
      },
    ]),
  ]);

  const f0 = facetRows[0] || {};
  const cnt = (k) => f0[k]?.[0]?.n || 0;
  const chipCounts = {
    rideToday: cnt("rideToday"),
    rideTomorrow: cnt("rideTomorrow"),
    ride3d: cnt("ride3d"),
    rideWeekend: cnt("rideWeekend"),
    pax1_10: cnt("pax1_10"),
    pax11_20: cnt("pax11_20"),
    pax21plus: cnt("pax21plus"),
  };

  const counts = { all: 0 };
  ALL_STATUSES.forEach((s) => (counts[s] = 0));
  statusRows.forEach((r) => {
    counts[r._id] = r.n;
    counts.all += r.n;
  });

  res.json({
    success: true,
    leads: leads.map(decorate),
    total,
    page,
    pages: Math.max(1, Math.ceil(total / limit)),
    counts,
    dueCount,
    overdueCount,
    convertedToday,
    followUpCount,
    chipCounts,
  });
};

/* ───────────────────────── detail ───────────────────────── */

export const getLead = async (req, res) => {
  const lead = await findOwnLead(req, req.params.id);
  if (!lead) return notFound(res);
  res.json({ success: true, lead: decorate(lead) });
};

/* ───────────────────────── edit ───────────────────────── */

const TEXT_KEYS = ["customerName", "packageInterest", "requirements", "occasionOther"];

export const updateLead = async (req, res) => {
  const lead = await findOwnLead(req, req.params.id);
  if (!lead) return notFound(res);
  if (!isOpen(lead)) {
    throw httpError(
      409,
      lead.status === "lost"
        ? "Reopen this lead before editing it"
        : "This lead is closed and can no longer be edited"
    );
  }

  const b = req.body;
  const has = (k) => Object.prototype.hasOwnProperty.call(b, k) && b[k] !== undefined;
  const beforeDate = lead.preferredDate;
  const before = {
    customerName: lead.customerName || "",
    phone: lead.phone || "",
    altPhone: lead.altPhone || "",
    email: lead.email || "",
    pax: Number(lead.adults || 0) + Number(lead.kids || 0),
    occasion: lead.occasion || "",
    occasionOther: lead.occasionOther || "",
    packageInterest: lead.packageInterest || "",
    requirements: lead.requirements || "",
    preferredDate: lead.preferredDate || "",
    bookingTime: lead.bookingTime || "",
    bookingEndTime: lead.bookingEndTime || "",
    flexible: Boolean(lead.flexible),
    flexibleDays: Number(lead.flexibleDays || 0),
    timePreference: lead.timePreference || "",
    durationHours: lead.durationHours ?? null,
    budgetMin: lead.budgetMin ?? null,
    budgetMax: lead.budgetMax ?? null,
    source: lead.source || "",
    yachtPreference: lead.yachtPreference ? String(lead.yachtPreference) : "",
    nextFollowUpYmd: lead.nextFollowUpAt ? istDateText(lead.nextFollowUpAt) : "",
  };

  TEXT_KEYS.forEach((k) => has(k) && lead.set(k, b[k]));
  if (has("phone")) lead.phone = b.phone;
  if (has("altPhone")) lead.altPhone = b.altPhone || undefined;
  if (has("email")) lead.email = b.email || undefined;
  if (has("adults")) lead.adults = b.adults ?? 0;
  if (has("kids")) lead.kids = b.kids ?? 0;
  if (has("occasion")) {
    lead.occasion = b.occasion;
    if (b.occasion !== "Other") lead.occasionOther = "";
  }
  if (has("preferredDate")) lead.preferredDate = b.preferredDate || undefined;
  // Clearing the booking date also switches "flexible" off (unless this same request turns it on)
  if (has("preferredDate") && !b.preferredDate && !(has("flexible") && b.flexible === true)) {
    lead.flexible = false;
    lead.flexibleDays = 0;
  }
  if (has("bookingTime")) lead.bookingTime = b.bookingTime || undefined;
  if (has("bookingEndTime") || has("bookingTime")) lead.bookingEndTime = lead.bookingTime ? (has("bookingEndTime") ? b.bookingEndTime : lead.bookingEndTime) || undefined : undefined;
  if (has("flexible")) lead.flexible = b.flexible;
  if (has("flexibleDays")) lead.flexibleDays = b.flexibleDays || 0;
  if (!lead.flexible) lead.flexibleDays = 0;
  if (has("timePreference")) lead.timePreference = b.timePreference;
  if (has("durationHours")) lead.durationHours = b.durationHours ?? undefined;
  if (has("budgetMin")) lead.budgetMin = b.budgetMin ?? undefined;
  if (has("budgetMax")) lead.budgetMax = b.budgetMax ?? undefined;
  if (has("source")) lead.source = b.source;

  if (has("yachtPreference")) {
    if (b.yachtPreference) {
      lead.yachtPreference = b.yachtPreference;
      lead.yachtPreferenceName = await resolveYachtName(b.yachtPreference, lead.company);
    } else {
      lead.yachtPreference = null;
      lead.yachtPreferenceName = "";
    }
  }

  if (has("nextFollowUpAt")) {
    lead.nextFollowUpAt = b.nextFollowUpAt ? parseFollowUp(b.nextFollowUpAt) : null;
    lead.lastReminderOn = undefined; // a new date should be reminded again
  }

  let newlyAssignedOnsite = null;
  if (has("assignedTo")) {
    const currentAssignee = String(lead.assignedTo || lead.createdBy);
    if (String(b.assignedTo) !== currentAssignee) {
      if (req.user.type !== "admin") throw httpError(403, "Only an admin can assign leads");
      const assignee = await EmployeeModel.findOne({
        _id: b.assignedTo,
        company: lead.company,
        type: { $in: ["admin", "onsite"] },
        status: { $ne: "inactive" },
      }).select("name type");
      if (!assignee) throw httpError(400, "That person cannot be given this lead");
      lead.assignedTo = assignee._id;
      if (lead.activities.length < MAX_ACTIVITIES) {
        lead.activities.push({ type: "system", text: `Assigned to ${assignee.name}` });
      }
      if (assignee.type === "onsite" && String(assignee._id) !== String(req.user.id)) {
        newlyAssignedOnsite = assignee;
      }
    }
  }

  // Checks that need the merged result
  if (typeof lead.budgetMin === "number" && typeof lead.budgetMax === "number" && lead.budgetMin > lead.budgetMax) {
    throw httpError(400, "Maximum budget must be at least the minimum budget");
  }
  if (lead.occasion === "Other" && !(lead.occasionOther && lead.occasionOther.trim())) {
    throw httpError(400, "Please describe the occasion when you choose “Other”");
  }
  if (lead.flexible && !lead.preferredDate) {
    throw httpError(400, "Choose a booking date before marking the dates as flexible");
  }
  if (lead.preferredDate && lead.preferredDate !== beforeDate) {
    const { dateTo } = deriveRange(lead.preferredDate, lead.flexible, lead.flexibleDays);
    if (dateTo < todayIST()) {
      throw httpError(400, "The preferred date (and flexible range) is already in the past");
    }
  }

  await lead.save();

  if (newlyAssignedOnsite) {
    (async () => {
      const actor = await EmployeeModel.findById(req.user.id).select("name").lean();
      const actorName = actor?.name || "Admin";
      await sendLeadNotification({
        company: lead.company,
        recipients: [newlyAssignedOnsite._id],
        title: "New lead assigned",
        message:
          `${actorName} assigned lead ${leadDisplay(lead)}` +
          (lead.preferredDate ? ` · Date: ${prettyDate(lead.preferredDate)}` : "") +
          " to you",
        type: "lead_assigned",
        leadId: lead._id,
        actorId: req.user.id,
      });
    })().catch((err) => console.error("[leads] notification failed:", err.message));
  }

  const afterFollowUpYmd = lead.nextFollowUpAt ? istDateText(lead.nextFollowUpAt) : "";
  const afterPax = Number(lead.adults || 0) + Number(lead.kids || 0);
  const afterYacht = lead.yachtPreference ? String(lead.yachtPreference) : "";

  const criticalChanges = [];
  if ((lead.customerName || "") !== before.customerName) {
    criticalChanges.push(`name: ${lead.customerName || "cleared"}`);
  }
  if ((lead.phone || "") !== before.phone) {
    criticalChanges.push(`phone: ${lead.phone}`);
  }
  if ((lead.preferredDate || "") !== before.preferredDate) {
    criticalChanges.push(
      lead.preferredDate ? `booking date: ${prettyDate(lead.preferredDate)}` : "booking date cleared"
    );
  }
  if (
    (lead.bookingTime || "") !== before.bookingTime ||
    (lead.bookingEndTime || "") !== before.bookingEndTime ||
    (lead.durationHours ?? null) !== before.durationHours ||
    Boolean(lead.flexible) !== before.flexible ||
    Number(lead.flexibleDays || 0) !== before.flexibleDays
  ) {
    const slotTxt = lead.bookingTime
      ? `${lead.bookingTime}${lead.bookingEndTime ? `–${lead.bookingEndTime}` : ""}`
      : lead.durationHours
        ? `${lead.durationHours}h`
        : "timing/flexibility";
    criticalChanges.push(`slot: ${slotTxt}`);
  }
  if (afterYacht !== before.yachtPreference) {
    criticalChanges.push(`yacht: ${lead.yachtPreferenceName || "Any yacht"}`);
  }
  if (afterPax !== before.pax) {
    criticalChanges.push(`guests: ${afterPax}`);
  }
  if ((lead.budgetMin ?? null) !== before.budgetMin || (lead.budgetMax ?? null) !== before.budgetMax) {
    const bMin = lead.budgetMin != null ? money(lead.budgetMin) : "";
    const bMax = lead.budgetMax != null ? money(lead.budgetMax) : "";
    const bTxt = bMin && bMax ? `${bMin}–${bMax}` : bMin ? `from ${bMin}` : bMax ? `up to ${bMax}` : "cleared";
    criticalChanges.push(`budget: ${bTxt}`);
  }
  const followUpChanged = afterFollowUpYmd !== before.nextFollowUpYmd;
  if (followUpChanged) {
    criticalChanges.push(
      afterFollowUpYmd ? `follow-up: ${prettyDate(afterFollowUpYmd)}` : "follow-up cleared"
    );
  }
  if ((lead.requirements || "") !== before.requirements || (lead.packageInterest || "") !== before.packageInterest) {
    criticalChanges.push("requirements updated");
  }

  const otherChanges = [];
  if ((lead.altPhone || "") !== before.altPhone) otherChanges.push("alt phone");
  if ((lead.email || "") !== before.email) otherChanges.push("email");
  if ((lead.occasion || "") !== before.occasion || (lead.occasionOther || "") !== before.occasionOther) {
    otherChanges.push("occasion");
  }
  if ((lead.timePreference || "") !== before.timePreference) otherChanges.push("time preference");
  if ((lead.source || "") !== before.source) otherChanges.push("source");

  const allChanges = [...criticalChanges, ...otherChanges];
  if (allChanges.length > 0) {
    const onlyFollowUpChanged = criticalChanges.length === 1 && followUpChanged && otherChanges.length === 0;
    const changesForSummary = criticalChanges.length > 0 ? criticalChanges : allChanges;
    const summary =
      changesForSummary.slice(0, 3).join(", ") +
      (changesForSummary.length > 3 ? ` (+${changesForSummary.length - 3} more)` : "");

    notifyLeadChange(req, lead, {
      title: onlyFollowUpChanged ? "Follow-up date updated" : "Lead details updated",
      message: (actorName) => `${actorName} updated ${leadDisplay(lead)} — ${summary}`,
      notifyAdmins: criticalChanges.length > 0,
      notifyAssignee: allChanges.length > 0,
    });
  }

  res.json({ success: true, lead: decorate(lead) });
};

/* ───────────────────────── status ───────────────────────── */

export const updateLeadStatus = async (req, res) => {
  const lead = await findOwnLead(req, req.params.id);
  if (!lead) return notFound(res);

  const { status, lostReason, note, nextFollowUpAt } = req.body;
  const from = lead.status;

  if (status === "contacted") {
    if (from === "lost") {
      // Reopen
      lead.status = "contacted";
      lead.lostReason = undefined;
      lead.closedAt = null;
      pushActivity(lead, "status", "Reopened (was marked not interested)");
    } else if (isOpen(lead)) {
      if (from === "contacted") throw httpError(409, "This lead is already marked as contacted");
      lead.status = "contacted";
      markContacted(lead);
      pushActivity(lead, "status", "Marked as contacted");
    } else {
      throw httpError(409, "This lead is closed. You can only add notes.");
    }
  } else if (status === "follow_up") {
    if (!isOpen(lead)) {
      throw httpError(
        409,
        from === "lost" ? "Reopen this lead before planning a follow-up" : "This lead is closed. You can only add notes."
      );
    }
    // Follow up needs a date: use the one sent, otherwise 2 days from now
    const when = (nextFollowUpAt && parseFollowUp(nextFollowUpAt)) || followUpIn(2);
    lead.status = "follow_up";
    lead.nextFollowUpAt = when;
    lead.lastReminderOn = undefined;
    pushActivity(lead, "status", `Follow up planned for ${istDateText(when)}`);
  } else if (status === "lost" || status === "completed") {
    if (!isOpen(lead)) {
      throw httpError(
        409,
        from === "lost" ? "This lead is already marked as not interested" : "This lead is closed. You can only add notes."
      );
    }
    lead.status = status;
    lead.closedAt = new Date();
    lead.nextFollowUpAt = null;
    if (status === "lost") {
      lead.lostReason = { code: lostReason.code, note: lostReason.note || undefined };
      const label = LOST_LABELS[lostReason.code] || lostReason.code;
      pushActivity(lead, "status", `Not interested: ${label}${lostReason.note ? ` — ${lostReason.note}` : ""}`);
    } else {
      pushActivity(lead, "status", `Completed: ${note}`);
    }
  }

  await lead.save();

  if (newlyAssignedOnsite) {
    (async () => {
      const actor = await EmployeeModel.findById(req.user.id).select("name").lean();
      const actorName = actor?.name || "Admin";
      await sendLeadNotification({
        company: lead.company,
        recipients: [newlyAssignedOnsite._id],
        title: "New lead assigned",
        message:
          `${actorName} assigned lead ${leadDisplay(lead)}` +
          (lead.preferredDate ? ` · Date: ${prettyDate(lead.preferredDate)}` : "") +
          " to you",
        type: "lead_assigned",
        leadId: lead._id,
        actorId: req.user.id,
      });
    })().catch((err) => console.error("[leads] notification failed:", err.message));
  }

  const fromLabel = STATUS_LABELS[from] || from;
  const toLabel = STATUS_LABELS[lead.status] || lead.status;
  let statusAction = `changed status (${fromLabel} → ${toLabel})`;
  if (status === "contacted" && from === "lost") {
    statusAction = "reopened lead (Not Interested → Contacted)";
  } else if (status === "follow_up") {
    statusAction = `scheduled follow-up (${prettyDate(lead.nextFollowUpAt)})`;
  } else if (status === "lost") {
    const reasonLabel = LOST_LABELS[lostReason.code] || lostReason.code;
    statusAction = `marked Not Interested (${reasonLabel}${lostReason.note ? `: ${clipText(lostReason.note, 50)}` : ""})`;
  } else if (status === "completed") {
    statusAction = `marked Completed${note ? ` (${clipText(note, 50)})` : ""}`;
  }

  notifyLeadChange(req, lead, {
    title: `Lead status: ${toLabel}`,
    message: (actorName) => `${actorName} ${statusAction} for ${leadDisplay(lead)}`,
  });

  res.json({ success: true, lead: decorate(lead) });
};

/* ───────────────────────── quotations ───────────────────────── */

export const addQuotation = async (req, res) => {
  const lead = await findOwnLead(req, req.params.id);
  if (!lead) return notFound(res);
  if (!isOpen(lead)) {
    throw httpError(
      409,
      lead.status === "lost" ? "Reopen this lead before sending a quotation" : "This lead is closed"
    );
  }
  if (lead.quotations.length >= MAX_QUOTATIONS) {
    throw httpError(400, `A lead can hold at most ${MAX_QUOTATIONS} quotations`);
  }

  const b = req.body;
  let yachtName = b.yachtName || "";
  if (b.yachtId) yachtName = await resolveYachtName(b.yachtId, lead.company);

  lead.quotations.push({
    amount: b.amount,
    tokenAmount: typeof b.tokenAmount === "number" ? b.tokenAmount : 0,
    yachtId: b.yachtId || null,
    yachtName,
    validUntil: b.validUntil || undefined,
    sentVia: b.sentVia || "WhatsApp",
    note: b.note || "",
    sentAt: new Date(),
  });

  lead.status = "quotation_sent";
  markContacted(lead);

  // No follow-up planned yet? Suggest one in 2 days so the quote does not go cold.
  let followUpText = "";
  if (!lead.nextFollowUpAt) {
    const d = new Date(Date.now() + 5.5 * 3600 * 1000 + 2 * 86400 * 1000).toISOString().slice(0, 10);
    lead.nextFollowUpAt = parseFollowUp(d);
    followUpText = " Follow-up set for 2 days from now.";
  }

  const version = lead.quotations.length;
  pushActivity(
    lead,
    "quotation",
    `Quotation #${version} sent: ${money(b.amount)}` +
      (b.tokenAmount ? ` (token ${money(b.tokenAmount)})` : "") +
      ` via ${b.sentVia || "WhatsApp"}.${followUpText}`
  );

  await lead.save();

  if (newlyAssignedOnsite) {
    (async () => {
      const actor = await EmployeeModel.findById(req.user.id).select("name").lean();
      const actorName = actor?.name || "Admin";
      await sendLeadNotification({
        company: lead.company,
        recipients: [newlyAssignedOnsite._id],
        title: "New lead assigned",
        message:
          `${actorName} assigned lead ${leadDisplay(lead)}` +
          (lead.preferredDate ? ` · Date: ${prettyDate(lead.preferredDate)}` : "") +
          " to you",
        type: "lead_assigned",
        leadId: lead._id,
        actorId: req.user.id,
      });
    })().catch((err) => console.error("[leads] notification failed:", err.message));
  }
  notifyLeadChange(req, lead, {
    title: `Quotation #${version} sent`,
    message: (actorName) =>
      `${actorName} recorded Quotation #${version} (${money(b.amount)}${yachtName ? ` · ${yachtName}` : ""}) for ${leadDisplay(lead)}`,
  });
  res.status(201).json({ success: true, lead: decorate(lead) });
};

/* ───────────────────────── activities ───────────────────────── */

export const addActivity = async (req, res) => {
  const lead = await findOwnLead(req, req.params.id);
  if (!lead) return notFound(res);

  const { type, text, nextFollowUpAt } = req.body;
  const open = isOpen(lead);

  // Closed leads accept notes only
  if (!open && type !== "note") {
    throw httpError(409, "This lead is closed. You can only add notes.");
  }
  if (lead.activities.length >= MAX_ACTIVITIES) {
    throw httpError(400, "This lead has reached its limit of timeline entries");
  }

  const defaultText = {
    followup: "Follow-up sent",
    whatsapp: "WhatsApp follow-up sent",
  };
  pushActivity(lead, type, text && text.trim() ? text : defaultText[type] || "");

  if (open && type !== "note") {
    markContacted(lead);
    if (type === "followup" || type === "whatsapp") lead.followUpCount += 1;
    if (lead.status === "new") lead.status = "contacted";
  }

  if (open) {
    if (nextFollowUpAt !== undefined) {
      lead.nextFollowUpAt = nextFollowUpAt ? parseFollowUp(nextFollowUpAt) : null;
      lead.lastReminderOn = undefined;
    } else if (type !== "note" && lead.nextFollowUpAt && lead.nextFollowUpAt <= endOfTodayIST()) {
      // The follow-up that was due has now been done: take it off the due list.
      lead.nextFollowUpAt = null;
    }
  }

  await lead.save();

  if (newlyAssignedOnsite) {
    (async () => {
      const actor = await EmployeeModel.findById(req.user.id).select("name").lean();
      const actorName = actor?.name || "Admin";
      await sendLeadNotification({
        company: lead.company,
        recipients: [newlyAssignedOnsite._id],
        title: "New lead assigned",
        message:
          `${actorName} assigned lead ${leadDisplay(lead)}` +
          (lead.preferredDate ? ` · Date: ${prettyDate(lead.preferredDate)}` : "") +
          " to you",
        type: "lead_assigned",
        leadId: lead._id,
        actorId: req.user.id,
      });
    })().catch((err) => console.error("[leads] notification failed:", err.message));
  }

  const activityMeta = {
    note: { title: "New note on lead", verb: "added a note on" },
    call: { title: "Call logged on lead", verb: "logged a call on" },
    whatsapp: { title: "WhatsApp follow-up", verb: "sent a WhatsApp follow-up on" },
    followup: { title: "Follow-up logged", verb: "logged a follow-up on" },
  }[type] || { title: "Lead activity", verb: "updated" };

  const noteSnippet = text && text.trim() ? `: "${clipText(text, 80)}"` : "";
  const fuSnippet = open && nextFollowUpAt ? ` · Next follow-up: ${prettyDate(nextFollowUpAt)}` : "";

  notifyLeadChange(req, lead, {
    title: activityMeta.title,
    message: (actorName) => `${actorName} ${activityMeta.verb} ${leadDisplay(lead)}${noteSnippet}${fuSnippet}`,
  });

  res.status(201).json({ success: true, lead: decorate(lead) });
};

/* ───────────────────────── convert ───────────────────────── */

export const convertLead = async (req, res) => {
  const lead = await findOwnLead(req, req.params.id);
  if (!lead) return notFound(res);

  const { bookingId } = req.body;

  // Safe to repeat: same booking again returns the already-converted lead
  if (lead.status === "converted") {
    if (String(lead.convertedBookingId) === String(bookingId)) {
      return res.json({ success: true, lead: decorate(lead), alreadyConverted: true });
    }
    throw httpError(409, "This lead is already linked to a different booking");
  }
  if (!isOpen(lead)) {
    throw httpError(
      409,
      lead.status === "lost" ? "Reopen this lead before converting it" : "This lead is closed"
    );
  }

  const booking = await BookingModel.findOne({ _id: bookingId, company: lead.company }).select(
    "customerId company employeeId createdBy"
  );
  if (!booking) throw httpError(404, "Booking not found for this company");

  // Booking must be one this user created (createdBy is only filled for "on behalf" bookings)
  const bookingOwner = String(booking.createdBy || booking.employeeId);
  if (bookingOwner !== String(req.user.id)) {
    throw httpError(403, "You can only link a booking that you created");
  }

  const taken = await LeadModel.exists({ convertedBookingId: booking._id, _id: { $ne: lead._id } });
  if (taken) throw httpError(409, "This booking is already linked to another lead");

  const now = new Date();
  // Conditional update so two simultaneous requests cannot both convert the lead
  const updated = await LeadModel.findOneAndUpdate(
    {
      _id: lead._id,
      createdBy: lead.createdBy,
      status: { $in: OPEN_STATUSES },
      convertedBookingId: null,
    },
    {
      $set: {
        status: "converted",
        convertedBookingId: booking._id,
        convertedAt: now,
        closedAt: now,
        customerId: booking.customerId,
        nextFollowUpAt: null,
        lastContactedAt: now,
        ...(lead.firstContactedAt ? {} : { firstContactedAt: now }),
      },
      $push: { activities: { type: "status", text: "Converted to a booking", at: now } },
    },
    { new: true }
  );
  if (!updated) throw httpError(409, "This lead was just updated. Please refresh and try again.");

  notifyLeadChange(req, updated, {
    title: "Lead converted to booking",
    message: (actorName) => `${actorName} converted lead ${leadDisplay(updated)} to a booking`,
  });
  res.json({ success: true, lead: decorate(updated) });
};

/* ───────────────────────── delete (soft) ───────────────────────── */

export const deleteLead = async (req, res) => {
  const lead = await findOwnLead(req, req.params.id);
  if (!lead) return notFound(res);
  if (req.user.type !== "admin" && String(lead.createdBy) !== String(req.user.id)) {
    throw httpError(403, "You can only delete leads that you created");
  }
  if (lead.status === "converted") {
    throw httpError(409, "Converted leads cannot be deleted");
  }
  lead.isDeleted = true;
  lead.deletedAt = new Date();
  lead.nextFollowUpAt = null;
  await lead.save();

  if (newlyAssignedOnsite) {
    (async () => {
      const actor = await EmployeeModel.findById(req.user.id).select("name").lean();
      const actorName = actor?.name || "Admin";
      await sendLeadNotification({
        company: lead.company,
        recipients: [newlyAssignedOnsite._id],
        title: "New lead assigned",
        message:
          `${actorName} assigned lead ${leadDisplay(lead)}` +
          (lead.preferredDate ? ` · Date: ${prettyDate(lead.preferredDate)}` : "") +
          " to you",
        type: "lead_assigned",
        leadId: lead._id,
        actorId: req.user.id,
      });
    })().catch((err) => console.error("[leads] notification failed:", err.message));
  }
  console.log(`[leads] deleted ${lead._id} by ${req.user.id}`);
  notifyLeadChange(req, lead, {
    title: "Lead deleted",
    message: (actorName) => `${actorName} deleted lead ${leadDisplay(lead)}`,
  });
  res.json({ success: true, message: "Lead deleted" });
};

/* ───────────────────────── summary / reports ───────────────────────── */

export const getSummary = async (req, res) => {
  const q = req.query;
  const extra = {};
  const companyQ = qStr(q.company);
  if (companyQ && mongoose.isValidObjectId(companyQ) && userCompanyIds(req).some((c) => c.equals(companyQ))) {
    extra.company = toOid(companyQ);
  }
  const match = ownScope(req, extra);

  if (YMD_RE.test(q.from || "") || YMD_RE.test(q.to || "")) {
    match.createdAt = {};
    if (YMD_RE.test(q.from || "")) match.createdAt.$gte = istDayStart(q.from);
    if (YMD_RE.test(q.to || "")) match.createdAt.$lte = istDayEnd(q.to);
  }

  const now = new Date();
  const startToday = startOfTodayIST();
  const endToday = endOfTodayIST();
  const staleCutoff = new Date(now.getTime() - STALE_AFTER_HOURS * 3600 * 1000);
  const open = { status: { $in: OPEN_STATUSES } };

  const [r] = await LeadModel.aggregate([
    { $match: match },
    {
      $facet: {
        byStatus: [{ $group: { _id: "$status", n: { $sum: 1 } } }],
        lost: [
          { $match: { status: "lost" } },
          { $group: { _id: { $ifNull: ["$lostReason.code", "other"] }, n: { $sum: 1 } } },
          { $sort: { n: -1 } },
        ],
        bySource: [
          {
            $group: {
              _id: "$source",
              total: { $sum: 1 },
              converted: { $sum: { $cond: [{ $eq: ["$status", "converted"] }, 1, 0] } },
            },
          },
          { $sort: { total: -1 } },
        ],
        response: [
          { $match: { firstContactedAt: { $ne: null } } },
          {
            $group: {
              _id: null,
              avgHours: { $avg: { $divide: [{ $subtract: ["$firstContactedAt", "$createdAt"] }, 3600000] } },
              n: { $sum: 1 },
            },
          },
        ],
        aging: [
          { $match: open },
          {
            $project: {
              days: { $floor: { $divide: [{ $subtract: [now, "$createdAt"] }, 86400000] } },
            },
          },
          {
            $group: {
              _id: {
                $switch: {
                  branches: [
                    { case: { $lte: ["$days", 2] }, then: "0-2 days" },
                    { case: { $lte: ["$days", 7] }, then: "3-7 days" },
                    { case: { $lte: ["$days", 14] }, then: "8-14 days" },
                  ],
                  default: "15+ days",
                },
              },
              n: { $sum: 1 },
            },
          },
        ],
        pipeline: [
          { $match: { status: "quotation_sent" } },
          {
            $group: {
              _id: null,
              value: { $sum: { $ifNull: [{ $arrayElemAt: ["$quotations.amount", -1] }, 0] } },
              n: { $sum: 1 },
            },
          },
        ],
        due: [{ $match: { ...open, nextFollowUpAt: { $ne: null, $lte: endToday } } }, { $count: "n" }],
        overdue: [{ $match: { ...open, nextFollowUpAt: { $ne: null, $lt: startToday } } }, { $count: "n" }],
        stale: [
          {
            $match: {
              ...open,
              $expr: { $lt: [{ $ifNull: ["$lastContactedAt", "$createdAt"] }, staleCutoff] },
            },
          },
          { $count: "n" },
        ],
      },
    },
  ]);

  const statusCounts = { total: 0 };
  ALL_STATUSES.forEach((s) => (statusCounts[s] = 0));
  (r.byStatus || []).forEach((x) => {
    statusCounts[x._id] = x.n;
    statusCounts.total += x.n;
  });

  const converted = statusCounts.converted;
  const lostN = statusCounts.lost;
  const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);

  const agingOrder = ["0-2 days", "3-7 days", "8-14 days", "15+ days"];
  const agingMap = Object.fromEntries((r.aging || []).map((x) => [x._id, x.n]));

  res.json({
    success: true,
    summary: {
      statusCounts,
      conversionRate: pct(converted, statusCounts.total), // converted / all leads
      winRate: pct(converted, converted + lostN), //          converted / (converted + lost)
      lostReasons: (r.lost || []).map((x) => ({ code: x._id, label: LOST_LABELS[x._id] || x._id, count: x.n })),
      bySource: (r.bySource || []).map((x) => ({
        source: x._id,
        total: x.total,
        converted: x.converted,
        rate: pct(x.converted, x.total),
      })),
      avgFirstResponseHours: r.response?.[0] ? Math.round(r.response[0].avgHours * 10) / 10 : null,
      openAging: agingOrder.map((label) => ({ label, count: agingMap[label] || 0 })),
      openPipelineValue: r.pipeline?.[0]?.value || 0,
      openQuotedLeads: r.pipeline?.[0]?.n || 0,
      dueCount: r.due?.[0]?.n || 0,
      overdueCount: r.overdue?.[0]?.n || 0,
      staleCount: r.stale?.[0]?.n || 0,
    },
  });
};


/* ───────────────────────── assign (admin only) ───────────────────────── */

export const assignLead = async (req, res) => {
  if (req.user.type !== "admin") throw httpError(403, "Only an admin can assign leads");
  const lead = await findOwnLead(req, req.params.id);
  if (!lead) return notFound(res);
  if (!isOpen(lead)) throw httpError(409, "Only open leads can be assigned");

  const assignee = await EmployeeModel.findOne({
    _id: req.body.assigneeId,
    company: lead.company,
    type: { $in: ["admin", "onsite"] },
    status: { $ne: "inactive" },
  }).select("name type");
  if (!assignee) throw httpError(400, "That person cannot be given this lead");

  const current = String(lead.assignedTo || lead.createdBy);
  if (current !== String(assignee._id)) {
    lead.assignedTo = assignee._id;
    if (lead.activities.length < MAX_ACTIVITIES) {
      lead.activities.push({ type: "system", text: `Assigned to ${assignee.name}` });
    }
    await lead.save();

  if (newlyAssignedOnsite) {
    (async () => {
      const actor = await EmployeeModel.findById(req.user.id).select("name").lean();
      const actorName = actor?.name || "Admin";
      await sendLeadNotification({
        company: lead.company,
        recipients: [newlyAssignedOnsite._id],
        title: "New lead assigned",
        message:
          `${actorName} assigned lead ${leadDisplay(lead)}` +
          (lead.preferredDate ? ` · Date: ${prettyDate(lead.preferredDate)}` : "") +
          " to you",
        type: "lead_assigned",
        leadId: lead._id,
        actorId: req.user.id,
      });
    })().catch((err) => console.error("[leads] notification failed:", err.message));
  }
  }
  if (assignee.type === "onsite" && current !== String(assignee._id)) {
    (async () => {
      const actor = await EmployeeModel.findById(req.user.id).select("name").lean();
      const actorName = actor?.name || "Admin";
      await sendLeadNotification({
        company: lead.company,
        recipients: [assignee._id],
        title: "New lead assigned",
        message:
          `${actorName} assigned lead ${leadDisplay(lead)}` +
          (lead.preferredDate ? ` · Date: ${prettyDate(lead.preferredDate)}` : "") +
          " to you",
        type: "lead_assigned",
        leadId: lead._id,
        actorId: req.user.id,
      });
    })().catch((err) => console.error("[leads] notification failed:", err.message));
  }
  res.json({ success: true, lead: decorate(lead) });
};
