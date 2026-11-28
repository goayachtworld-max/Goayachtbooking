import { LeadModel } from "../models/lead.model.js";
import { NotificationModel } from "../models/notification.model.js";
import { getIO } from "../socket.js";
import { OPEN_STATUSES, endOfTodayIST, todayIST } from "../utils/leadHelpers.js";

/**
 * Tell each lead OWNER which of their own leads need a follow-up (due today or overdue).
 * One notification per owner per company. Safe to run twice in a day:
 * leads are stamped with lastReminderOn, so nobody is reminded twice.
 */
export const runLeadFollowupReminders = async () => {
  const today = todayIST();

  const due = await LeadModel.find({
    isDeleted: { $ne: true },
    status: { $in: OPEN_STATUSES },
    nextFollowUpAt: { $ne: null, $lte: endOfTodayIST() },
    lastReminderOn: { $ne: today },
  })
    .select("createdBy company customerName")
    .lean();

  if (!due.length) return { owners: 0, leads: 0 };

  // group by owner + company
  const groups = new Map();
  for (const l of due) {
    const key = `${l.createdBy}|${l.company}`;
    if (!groups.has(key)) groups.set(key, { owner: l.createdBy, company: l.company, leads: [] });
    groups.get(key).leads.push(l);
  }

  for (const g of groups.values()) {
    const n = g.leads.length;
    const notification = await NotificationModel.create({
      company: g.company,
      title: "Lead follow-ups due",
      message:
        n === 1
          ? `Follow up with ${g.leads[0].customerName || "a lead"} today`
          : `${n} lead follow-ups are due today`,
      type: "lead_followup_due",
      leadId: n === 1 ? g.leads[0]._id : undefined,
      recipients: [g.owner],
    });

    try {
      getIO().to(String(g.owner)).emit("notification:new", notification);
    } catch {
      // Socket not ready: the notification is saved and shows in the bell anyway
    }
  }

  await LeadModel.updateMany(
    { _id: { $in: due.map((l) => l._id) } },
    { $set: { lastReminderOn: today } }
  );

  console.log(`[leads] follow-up reminders: ${due.length} lead(s), ${groups.size} owner notification(s)`);
  return { owners: groups.size, leads: due.length };
};
