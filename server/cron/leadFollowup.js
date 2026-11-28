import cron from "node-cron";
import { runLeadFollowupReminders } from "../services/leadFollowup.service.js";

const run = async (why) => {
  try {
    await runLeadFollowupReminders();
  } catch (err) {
    console.error(`❌ [leads] follow-up reminder job failed (${why}):`, err.message);
  }
};

// Every morning at 9:00 India time
cron.schedule("0 9 * * *", () => run("daily"), { timezone: "Asia/Kolkata" });

// If the server (re)starts after 9:00 IST, catch up once. Leads already reminded today are skipped.
const istHour = new Date(Date.now() + 5.5 * 3600 * 1000).getUTCHours();
if (istHour >= 9) setTimeout(() => run("startup catch-up"), 60 * 1000);

console.log("✔ Lead follow-up reminder job scheduled (09:00 IST)");
