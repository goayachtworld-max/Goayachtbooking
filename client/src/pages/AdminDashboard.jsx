import { PAID_ADDONS as ADDON_LIST } from "../utils/addons";
import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import styles from "../styles/AdminDashboard.module.css";
import { getBookingsAPI, getPastBookingsAPI, getBookingStatsAPI } from "../services/operations/bookingAPI";
import { getDemandsAPI } from "../services/operations/demandAPI";

/* ── Cache helpers ── */
const DB_CACHE_TTL = 90 * 1000;
const dbCacheKey  = (uid) => `db_stats_${uid || "anon"}`;
const dbGetCached = (uid) => {
  try {
    const raw = localStorage.getItem(dbCacheKey(uid));
    if (!raw) return null;
    const { ts, data } = JSON.parse(raw);
    if (Date.now() - ts > DB_CACHE_TTL) { localStorage.removeItem(dbCacheKey(uid)); return null; }
    return data;
  } catch { return null; }
};
const dbSetCache = (uid, data) => {
  try { localStorage.setItem(dbCacheKey(uid), JSON.stringify({ ts: Date.now(), data })); } catch {}
};

/* ── Inline SVG icons ── */
const Ico = {
  Calendar: () => (
    <svg width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
      <path d="M3.5 0a.5.5 0 0 1 .5.5V1h8V.5a.5.5 0 0 1 1 0V1h1a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2h1V.5a.5.5 0 0 1 .5-.5zM1 4v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V4H1z"/>
    </svg>
  ),
  Clock7: () => (
    <svg width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
      <path d="M8 3.5a.5.5 0 0 0-1 0V9a.5.5 0 0 0 .252.434l3.5 2a.5.5 0 0 0 .496-.868L8 8.71V3.5z"/>
      <path d="M8 16A8 8 0 1 0 8 0a8 8 0 0 0 0 16zm7-8A7 7 0 1 1 1 8a7 7 0 0 1 14 0z"/>
    </svg>
  ),
  Month: () => (
    <svg width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
      <path d="M11 6.5a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5v-1zm-3 0a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5v-1zm-5 3a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5v-1zm3 0a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5v-1z"/>
      <path d="M3.5 0a.5.5 0 0 1 .5.5V1h8V.5a.5.5 0 0 1 1 0V1h1a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2h1V.5a.5.5 0 0 1 .5-.5zM1 4v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V4H1z"/>
    </svg>
  ),
  Star: () => (
    <svg width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
      <path d="M3.612 15.443c-.386.198-.824-.149-.746-.592l.83-4.73L.173 6.765c-.329-.314-.158-.888.283-.950l4.898-.696L7.538.792c.197-.39.73-.39.927 0l2.184 4.327 4.898.696c.441.062.612.636.282.950l-3.522 3.356.83 4.73c.078.443-.36.790-.746.592L8 13.187l-4.389 2.256z"/>
    </svg>
  ),
  Pending: () => (
    <svg width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
      <path d="M8 15A7 7 0 1 1 8 1a7 7 0 0 1 0 14zm0 1A8 8 0 1 0 8 0a8 8 0 0 0 0 16z"/>
      <path d="M7.002 11a1 1 0 1 1 2 0 1 1 0 0 1-2 0zM7.1 4.995a.905.905 0 1 1 1.8 0l-.35 3.507a.552.552 0 0 1-1.1 0L7.1 4.995z"/>
    </svg>
  ),
  Check: () => (
    <svg width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
      <path d="M16 8A8 8 0 1 1 0 8a8 8 0 0 1 16 0zm-3.97-3.03a.75.75 0 0 0-1.08.022L7.477 9.417 5.384 7.323a.75.75 0 0 0-1.06 1.06L6.97 11.03a.75.75 0 0 0 1.079-.02l3.992-4.99a.75.75 0 0 0-.01-1.05z"/>
    </svg>
  ),
  Done: () => (
    <svg width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
      <path d="M2.5 8a5.5 5.5 0 0 1 8.25-4.764.5.5 0 0 0 .5-.866A6.5 6.5 0 1 0 14.5 8a.5.5 0 0 0-1 0 5.5 5.5 0 1 1-11 0z"/>
      <path d="M15.354 3.354a.5.5 0 0 0-.708-.708L8 9.293 5.354 6.646a.5.5 0 1 0-.708.708l3 3a.5.5 0 0 0 .708 0l7-7z"/>
    </svg>
  ),
  X: () => (
    <svg width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
      <path d="M16 8A8 8 0 1 1 0 8a8 8 0 0 1 16 0zM5.354 4.646a.5.5 0 1 0-.708.708L7.293 8l-2.647 2.646a.5.5 0 0 0 .708.708L8 8.707l2.646 2.647a.5.5 0 0 0 .708-.708L8.707 8l2.647-2.646a.5.5 0 0 0-.708-.708L8 7.293 5.354 4.646z"/>
    </svg>
  ),
  Clipboard: () => (
    <svg width="18" height="18" fill="currentColor" viewBox="0 0 16 16">
      <path d="M10 1.5a.5.5 0 0 0-.5-.5h-3a.5.5 0 0 0-.5.5v1a.5.5 0 0 0 .5.5h3a.5.5 0 0 0 .5-.5v-1zm-5 0A1.5 1.5 0 0 1 6.5 0h3A1.5 1.5 0 0 1 11 1.5v1A1.5 1.5 0 0 1 9.5 4h-3A1.5 1.5 0 0 1 5 2.5v-1zm-2 0h1v1A2.5 2.5 0 0 0 6.5 5h3A2.5 2.5 0 0 0 12 2.5v-1h1a2 2 0 0 1 2 2V14a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V3.5a2 2 0 0 1 2-2z"/>
    </svg>
  ),
  Grid: () => (
    <svg width="18" height="18" fill="currentColor" viewBox="0 0 16 16">
      <path d="M1 2.5A1.5 1.5 0 0 1 2.5 1h3A1.5 1.5 0 0 1 7 2.5v3A1.5 1.5 0 0 1 5.5 7h-3A1.5 1.5 0 0 1 1 5.5v-3zM2.5 2a.5.5 0 0 0-.5.5v3a.5.5 0 0 0 .5.5h3a.5.5 0 0 0 .5-.5v-3a.5.5 0 0 0-.5-.5h-3zm6.5.5A1.5 1.5 0 0 1 10.5 1h3A1.5 1.5 0 0 1 15 2.5v3A1.5 1.5 0 0 1 13.5 7h-3A1.5 1.5 0 0 1 9 5.5v-3zm1.5-.5a.5.5 0 0 0-.5.5v3a.5.5 0 0 0 .5.5h3a.5.5 0 0 0 .5-.5v-3a.5.5 0 0 0-.5-.5h-3zM1 10.5A1.5 1.5 0 0 1 2.5 9h3A1.5 1.5 0 0 1 7 10.5v3A1.5 1.5 0 0 1 5.5 15h-3A1.5 1.5 0 0 1 1 13.5v-3zm1.5-.5a.5.5 0 0 0-.5.5v3a.5.5 0 0 0 .5.5h3a.5.5 0 0 0 .5-.5v-3a.5.5 0 0 0-.5-.5h-3zm6.5.5A1.5 1.5 0 0 1 10.5 9h3a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5h-3A1.5 1.5 0 0 1 9 13.5v-3zm1.5-.5a.5.5 0 0 0-.5.5v3a.5.5 0 0 0 .5.5h3a.5.5 0 0 0 .5-.5v-3a.5.5 0 0 0-.5-.5h-3z"/>
    </svg>
  ),
  Yacht: () => (
    <svg width="18" height="18" fill="currentColor" viewBox="0 0 16 16">
      <path d="M2.52 3.515A2.5 2.5 0 0 1 4.82 2h6.362c1 0 1.904.596 2.298 1.515l.792 1.848c.075.175.21.319.38.404.5.25.855.715.965 1.262l.335 1.679c.033.161.049.325.049.49v.413c0 1.164-.47 2.215-1.23 2.977h.7a.5.5 0 0 1 0 1H3a.5.5 0 0 1 0-1h.73c-.488-.573-.805-1.273-.88-2.044l-.054-.592a.301.301 0 0 1-.048-.17V8.198c0-.165.016-.33.049-.49l.335-1.68a1.5 1.5 0 0 1 .965-1.261.5.5 0 0 0 .38-.404l.792-1.848z"/>
    </svg>
  ),
  Arrow: () => (
    <svg width="12" height="12" fill="currentColor" viewBox="0 0 16 16">
      <path fillRule="evenodd" d="M1 8a.5.5 0 0 1 .5-.5h11.793l-3.147-3.146a.5.5 0 0 1 .708-.708l4 4a.5.5 0 0 1 0 .708l-4 4a.5.5 0 0 1-.708-.708L13.293 8.5H1.5A.5.5 0 0 1 1 8z"/>
    </svg>
  ),
};

/* ── IST helpers ── */
const toISTDateStr = (utcStr) => {
  const d = new Date(new Date(utcStr).toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
};

const getGreeting = () => {
  const h = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" })).getHours();
  if (h < 12) return "Good Morning";
  if (h < 17) return "Good Afternoon";
  return "Good Evening";
};

const formatDate = () =>
  new Date().toLocaleDateString("en-IN", { weekday:"long", day:"numeric", month:"long", year:"numeric", timeZone:"Asia/Kolkata" });

/* ── Service helpers (extraDetails -> pills / filters) ── */
const parseServices = (txt = "") =>
  (txt || "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("-"))
    .map((l) => l.replace(/^-\s*/, "").trim())
    .filter(Boolean);

// "Drone Videography" -> "Drone", "DSLR Photography" -> "DSLR Photo", ...
const shortLabel = (s) => ADDON_LIST.find((a) => s.toLowerCase().includes(a.match))?.short || s;

const pillColors = (label) =>
  label === "Drone" ? { bg: "#dbeafe", fg: "#1d4ed8" }
  : label.startsWith("DSLR") ? { bg: "#ede9fe", fg: "#6d28d9" }
  : { bg: "#fef3c7", fg: "#b45309" };

// Paid add-ons (shared list). Regular inclusions (Soft Drink, Ice Cube, Water, Speaker, Crew, Snacks) are NOT tags.
const PAID_ADDONS = ADDON_LIST.map((a) => ({ label: a.short, match: a.match }));
// const PAID_ADDONS = ["Drone","DSLR"]

// Grouped filter options for the "Bookings · Today" strip
const TODAY_FILTERS = [
  { key: "Drone",   label: "Drone",   matches: ["drone"] },
  { key: "DSLR",    label: "DSLR",    matches: ["dslr"] }, // DSLR Video + DSLR Photo
  { key: "Balloon", label: "Balloon", matches: ["ballo"] },
  { key: "Flowers", label: "Flowers", matches: ["real flower", "artificial flower", "flower"] },
  { key: "Cake",    label: "Cake",    matches: ["cake"] },
  { key: "Drinks",  label: "Drinks",  matches: ["beer", "champagne"] },
];

// Returns the labels of every paid add-on found in extraDetails
const getExtraServices = (txt = "") => {
  const text = (txt || "").toLowerCase();
  return PAID_ADDONS.filter(({ match }) => text.includes(match)).map(({ label }) => label);
};

const MAX_PILLS = 3;

export default function AdminDashboard({ user }) {
  const navigate = useNavigate();
  const isStaff = user?.type === "onsite"; // staff: 6 navigable stat cards (Today, Tomorrow, New Today, Pending, Completed, Cancelled)
  const [stats, setStats]           = useState({ today:0, tomorrow:0, upcoming7Days:0, month:0, createdToday:0, confirmed:0, pending:0, cancelled:0, completed:0 });
  const [loaded, setLoaded]         = useState(false);
  const [cardsReady, setCardsReady] = useState(false);
  const [demandStats, setDemandStats]     = useState({ upcoming: [] });
  const [demandsLoaded, setDemandsLoaded] = useState(false);
  const [todayBookings, setTodayBookings]   = useState([]);
  const [bookingsLoaded, setBookingsLoaded] = useState(false);

  /* Today-bookings filters */
  const [filterAddons, setFilterAddons] = useState([]); // add-on tags ticked in the Today filter
  const [search, setSearch]           = useState("");

  /* "Completed" card: optional month view. null = the usual behaviour (unchanged). */
  const [completedMonth, setCompletedMonth] = useState(null);   // "YYYY-MM" or null
  const [monthCounts, setMonthCounts]       = useState({});     // { "YYYY-MM": number | null }

  const getNowIST   = () => new Date(new Date().toLocaleString("en-US", { timeZone:"Asia/Kolkata" }));
  const fmtISTYmd   = (d) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  const getTodayIST = () => fmtISTYmd(getNowIST());
  const getTomorrowIST = () => { const n=getNowIST(); n.setDate(n.getDate()+1); return fmtISTYmd(n); };
  const isBookingCompleted = (b) => {
    if (!b.date || !b.endTime) return false;
    return new Date(`${b.date.split("T")[0]}T${b.endTime}:00+05:30`) < getNowIST();
  };

  const computeStats = (bookings) => {
    const todayIST=getTodayIST(), nowIST=getNowIST();
    const todayMid = new Date(`${todayIST}T00:00:00+05:30`);
    const next7    = new Date(todayMid); next7.setDate(next7.getDate()+7);
    const cm=nowIST.getMonth(), cy=nowIST.getFullYear();
    let today=0, upcoming7Days=0, month=0, createdToday=0, confirmed=0, pending=0, cancelled=0, completed=0;
    bookings.forEach((b) => {
      const bd=b.date.split("T")[0], bdo=new Date(`${bd}T00:00:00+05:30`), ca=toISTDateStr(b.createdAt);
      if (b.status==="cancelled") { cancelled++; return; }
      const done=isBookingCompleted(b);
      if (done) completed++;
      if (bd===todayIST) today++;
      if (!done && bdo>todayMid && bdo<=next7) upcoming7Days++;
      if (!done && bdo.getMonth()===cm && bdo.getFullYear()===cy) month++;
      if (ca===todayIST) createdToday++;
      if (!done && b.status==="confirmed") confirmed++;
      if (!done && b.status==="pending")   pending++;
    });
    return { today, upcoming7Days, month, createdToday, confirmed, pending, cancelled, completed };
  };

  useEffect(() => {
    const uid=user?._id, cached=dbGetCached(uid);
    if (cached) { setStats(cached); setLoaded(true); setCardsReady(true); }
    else setCardsReady(true);
    (async () => {
      try {
        const token=localStorage.getItem("authToken");
        const res=await getBookingsAPI(token,{});
        // staff cannot list future bookings, so their numbers come from a counts-only endpoint
        const computed = isStaff ? (await getBookingStatsAPI(token)).stats : computeStats(res?.data?.bookings||[]);
        setStats(computed); dbSetCache(uid,computed);
        const todayIST = getTodayIST();
        const todays = (res?.data?.bookings||[])
          .filter(b => b.date?.split("T")[0] === todayIST && b.status !== "cancelled")
          .sort((a,b) => a.startTime?.localeCompare(b.startTime));
        setTodayBookings(todays);
      } catch(e) { console.error(e); }
      finally { setLoaded(true); setBookingsLoaded(true); }
    })();

    (async () => {
      try {
        const token = localStorage.getItem("authToken");
        const todayIST = getTodayIST();
        const todayMid = new Date(`${todayIST}T00:00:00+05:30`);
        const plus3    = new Date(todayMid); plus3.setDate(plus3.getDate() + 3);
        const res = await getDemandsAPI(token, { limit: 100 });
        const demands = res?.data?.demands || [];
        const upcoming = demands
          .filter((d) => {
            if (d.status === "cancelled" || d.status === "completed") return false;
            const dd = new Date(`${d.date.split("T")[0]}T00:00:00+05:30`);
            return dd >= todayMid && dd <= plus3;
          })
          .sort((a, b) => new Date(a.date) - new Date(b.date));
        setDemandStats({ upcoming });
      } catch(e) { console.error(e); }
      finally { setDemandsLoaded(true); }
    })();
  }, []);

  const todayStr = getTodayIST();
  const tomorrowStr = getTomorrowIST();
  const monthStr = todayStr.slice(0,7);

  /* ── Completed trips for a chosen month (uses the existing Reports endpoint) ── */
  const shiftMonth = (ym, d) => {
    const [y, m] = ym.split("-").map(Number);
    const dt = new Date(y, m - 1 + d, 1);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
  };
  const monthRange = (ym) => {
    const [y, m] = ym.split("-").map(Number);
    return [`${ym}-01`, `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`];
  };
  const monthLabel = (ym) =>
    new Date(`${ym}-01T00:00:00`).toLocaleDateString("en-IN", { month: "short", year: "numeric" });

  useEffect(() => {
    if (!completedMonth || monthCounts[completedMonth] !== undefined) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const token = localStorage.getItem("authToken");
        const [startDate, endDate] = monthRange(completedMonth);
        const res = await getPastBookingsAPI(token, { startDate, endDate });
        const n = (res?.data?.bookings || []).filter((b) => b.status !== "cancelled" && isBookingCompleted(b)).length;
        if (!cancelled) setMonthCounts((p) => ({ ...p, [completedMonth]: n }));
      } catch (e) {
        console.error(e);
        if (!cancelled) setMonthCounts((p) => ({ ...p, [completedMonth]: null }));
      }
    })();
    return () => { cancelled = true; };
  }, [completedMonth]);

  const monthBtn = { background:"rgba(99,102,241,0.10)", border:"none", color:"#4f46e5", borderRadius:6, padding:"1px 6px", fontSize:"0.62rem", fontWeight:700, cursor:"pointer", lineHeight:1.4 };

  const STATS = [
    { label:"Today",       value:stats.today,         accent:"#3b82f6", icon:<Ico.Calendar />, nav:`/bookings?date=${todayStr}` },
    { label:"Next 7 Days", value:stats.upcoming7Days, accent:"#f59e0b", icon:<Ico.Clock7 />,   nav:"/bookings?range=7days" },
    { label:"This Month",  value:stats.month,         accent:"#8b5cf6", icon:<Ico.Month />,    nav:`/bookings?month=${monthStr}` },
    { label:"New Today",   value:stats.createdToday,  accent:"#06b6d4", icon:<Ico.Star />,     nav:"/bookings?created=today" },
    { label:"Pending",     value:stats.pending,       accent:"#f97316", icon:<Ico.Pending />,  nav:"/bookings?status=pending" },
    { label:"Confirmed",   value:stats.confirmed,     accent:"#10b981", icon:<Ico.Check />,    nav:"/bookings?status=confirmed" },
    {
      label:"Completed",
      value: completedMonth ? (monthCounts[completedMonth] === undefined ? "…" : monthCounts[completedMonth] ?? "–") : stats.completed,
      accent:"#6366f1", icon:<Ico.Done />,
      nav: completedMonth
        ? `/reports?from=${monthRange(completedMonth)[0]}&to=${monthRange(completedMonth)[1]}&status=completed`
        : "/bookings?status=completed",
    },
    { label:"Cancelled",   value:stats.cancelled,     accent:"#ef4444", icon:<Ico.X />,        nav:"/bookings?status=cancelled" },
  ];

  const STAFF_STATS = [
    { label:"Today",     value:stats.today,          accent:"#3b82f6", icon:<Ico.Calendar />, nav:`/bookings?date=${todayStr}` },
    { label:"Tomorrow",  value:stats.tomorrow ?? 0,  accent:"#f59e0b", icon:<Ico.Clock7 />,   nav:`/bookings?date=${tomorrowStr}` },
    { label:"New Today", value:stats.createdToday,   accent:"#06b6d4", icon:<Ico.Star />,     nav:"/bookings?created=today" },
    { label:"Pending",   value:stats.pending,        accent:"#f97316", icon:<Ico.Pending />,  nav:"/bookings?status=pending" },
    {
      label:"Completed",
      value: completedMonth ? (monthCounts[completedMonth] === undefined ? "…" : monthCounts[completedMonth] ?? "–") : stats.completed,
      accent:"#6366f1", icon:<Ico.Done />,
      nav: completedMonth
        ? `/reports?from=${monthRange(completedMonth)[0]}&to=${monthRange(completedMonth)[1]}&status=completed`
        : "/bookings?status=completed",
    },
    { label:"Cancelled", value:stats.cancelled,      accent:"#ef4444", icon:<Ico.X />,        nav:"/bookings?status=cancelled" },
  ];

  const visibleStats = isStaff ? STAFF_STATS : STATS;

  const MGMT = [
    { label:"Create Booking", desc:"Add a new yacht reservation",    iconBg:"#dbeafe", iconColor:"#1d4ed8", icon:<Ico.Clipboard />, linkColor:"#1d4ed8", nav:"/create-booking" },
    { label:"All Bookings",   desc:"Browse and manage reservations", iconBg:"#dcfce7", iconColor:"#15803d", icon:<Ico.Grid />,      linkColor:"#15803d", nav:`/bookings?month=${monthStr}` },
    { label:"Availability",   desc:"Yacht overview",                 iconBg:"#fef3c7", iconColor:"#b45309", icon:<Ico.Yacht />,     linkColor:"#b45309", nav:"/availability" },
  ];

  const fmt12 = (t) => {
    if (!t) return "";
    const [h,m] = t.split(":").map(Number);
    const ap = h < 12 ? "AM" : "PM";
    const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
    return `${h12}:${String(m).padStart(2,"0")} ${ap}`;
  };

  /* ── Filtered "Bookings · Today" ── */
  const filteredToday = todayBookings.filter((b) => {
    const svcs   = parseServices(b.extraDetails);
    const extras = getExtraServices(b.extraDetails);

    // Strip filters (OR). Nothing selected = no filter.
    if (filterAddons.length) {
      const servicesBlock = (b.extraDetails || "").split("Notes:")[0].toLowerCase();
      const matched = filterAddons.some((key) => {
        const def = TODAY_FILTERS.find((f) => f.key === key);
        return def ? def.matches.some((m) => servicesBlock.includes(m)) : false;
      });
      if (!matched) return false;
    }

    // Search across visible + a few hidden fields; every typed word must match
    const q = search.trim().toLowerCase();
    if (q) {
      const haystack = [
        b.customerId?.name,
        b.customerId?.contact,
        b.yachtId?.name,
        b.yachtId?.contactPersonName,
        b.yachtId?.contactPersonNumber,
        b.employeeId?.name,
        b.status,
        b.startTime, b.endTime,
        fmt12(b.startTime), fmt12(b.endTime),
        b.numPeople ? `${b.numPeople} pax` : "",
        b.pendingAmount, b.quotedAmount,
        ...svcs, ...extras,
      ].filter((v) => v !== undefined && v !== null).join(" ").toLowerCase();

      if (!q.split(/\s+/).every((w) => haystack.includes(w))) return false;
    }
    return true;
  });

  /* ── shared base pill style ── */
  const pillBase = (statusColor) => ({
    display: "inline-flex",
    alignItems: "flex-start",
    gap: 10,
    background: "#fff",
    border: "1px solid #e2e8f0",
    borderLeft: `3px solid ${statusColor}`,
    borderRadius: 9,
    padding: "10px 14px",
    cursor: "pointer",
    transition: "box-shadow 0.15s",
    minWidth: 0,
  });

  /* ── fixed-size card for Bookings · Today (full width <= 460px via CSS) ── */
  const todayCardStyle = (statusColor) => ({
    ...pillBase(statusColor),
    flexDirection: "column",
    alignItems: "stretch",
    gap: 8,
    boxSizing: "border-box",
    overflow: "hidden",
  });

  return (
    <div className={styles.dashboardWrapper}>
      <div className={styles.contentArea}>

        {/* ── 1. Overview ── */}
        <div className={styles.sectionLabel}>
          <span className={styles.sectionLabelText}>Overview</span>
          <div className={styles.sectionLabelLine} />
        </div>
        <div className={`${styles.statsGrid} ${isStaff ? styles.statsGridStaff : ""}`}>
          {visibleStats.map((s, i) => (
            <div
              key={s.label}
              className={`${styles.statCard} ${cardsReady ? styles.statCardVisible : ""}`}
              style={{ "--card-accent": s.accent, transitionDelay:`${i*45}ms` }}
              onClick={() => (loaded ? navigate(s.nav) : undefined)}
            >
              <div className={styles.statCardLeft}>
                {loaded ? <span className={styles.statValue}>{s.value}</span> : <span className={styles.skelNum} />}
                <span className={styles.statLabel}>{s.label}</span>
                {s.label === "Completed" && (
                  <span onClick={(e) => e.stopPropagation()} style={{ display:"flex", alignItems:"center", gap:3, marginTop:3, fontSize:"0.62rem", fontWeight:700, color:"#6366f1" }}>
                    {completedMonth ? (
                      <>
                        <button type="button" title="Previous month" style={monthBtn} onClick={() => setCompletedMonth(shiftMonth(completedMonth, -1))}>‹</button>
                        <span>{monthLabel(completedMonth)}</span>
                        <button type="button" title="Next month" style={{ ...monthBtn, opacity: completedMonth >= monthStr ? 0.35 : 1 }} disabled={completedMonth >= monthStr} onClick={() => setCompletedMonth(shiftMonth(completedMonth, 1))}>›</button>
                        <button type="button" title="Back to the usual view" style={monthBtn} onClick={() => setCompletedMonth(null)}>✕</button>
                      </>
                    ) : (
                      <div/>
                      // <button type="button" title="See completed trips month-wise" style={monthBtn} onClick={() => setCompletedMonth(monthStr)}>📅 Month</button>
                    )}
                  </span>
                )}
              </div>
              <div className={styles.statIcon}>{s.icon}</div>
            </div>
          ))}
        </div>

        {/* ── 2. Bookings — Today ── */}
        <div className={styles.sectionLabel} style={{ marginTop: 20 }}>
          <span className={styles.sectionLabelText}>Bookings · Today</span>
          <div className={styles.sectionLabelLine} />
          <button
            onClick={() => navigate(`/bookings?date=${todayStr}`)}
            style={{ fontSize:"0.65rem", fontWeight:700, color:"#0a2d4a", background:"none", border:"none", cursor:"pointer", whiteSpace:"nowrap", textDecoration:"underline", flexShrink:0 }}
          >View all</button>
        </div>

        {/* Filters strip */}
        <div className={styles.todayStripWrap}>
          <div className={styles.todayStrip} role="group" aria-label="Filter today's bookings by service">
            {TODAY_FILTERS.map(({ key, label }) => {
              const active = filterAddons.includes(key);
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  className={`${styles.todayStripBtn} ${active ? styles.todayStripBtnOn : ""}`}
                  onClick={() =>
                    setFilterAddons((p) =>
                      p.includes(key) ? p.filter((x) => x !== key) : [...p, key]
                    )
                  }
                >
                  {label}
                </button>
              );
            })}
            <span className={styles.todayStripCount}>
              {filteredToday.length}/{todayBookings.length}
            </span>
            {filterAddons.length > 0 && (
              <button
                type="button"
                className={styles.todayStripClear}
                title="Clear filter"
                aria-label="Clear filter"
                onClick={() => { setFilterAddons([]); setSearch(""); }}
              >
                ×
              </button>
            )}
          </div>
        </div>

        {!bookingsLoaded ? (
          <div className={styles.todayCardsGrid}>
            {[1,2,3].map(i => (
              <div key={i} className={styles.todaySkelCard} />
            ))}
          </div>
        ) : filteredToday.length === 0 ? (
          <div style={{ padding:"14px 0", color:"#94a3b8", fontSize:"0.8rem", fontWeight:600 }}>
            {todayBookings.length === 0 ? "No bookings scheduled for today." : "No bookings match your filters."}
          </div>
        ) : (
          <div className={styles.todayCardsGrid}>
            {filteredToday.map((b) => {
              const isCompleted = new Date(`${b.date.split("T")[0]}T${b.endTime}:00+05:30`) < new Date(new Date().toLocaleString("en-US",{timeZone:"Asia/Kolkata"}));
              const statusColor = isCompleted ? "#6366f1" : b.status==="confirmed" ? "#16a34a" : "#d97706";
              const labels  = getExtraServices(b.extraDetails);
              const visible = labels.slice(0, MAX_PILLS);
              const extra   = labels.length - visible.length;

              return (
                <div
                  key={b._id}
                  className={styles.todayCard}
                  onClick={() => navigate("/bookings", { state: { bookingId: b._id } })}
                  style={todayCardStyle(statusColor)}
                  onMouseEnter={e => e.currentTarget.style.boxShadow="0 4px 12px rgba(15,23,42,0.10)"}
                  onMouseLeave={e => e.currentTarget.style.boxShadow="none"}
                >
                  {/* Row 1: time | name + yacht | amount | dot */}
                  <div style={{ display:"flex", alignItems:"flex-start", gap:10, minWidth:0 }}>
                    <div style={{ textAlign:"center", flexShrink:0 }}>
                      <div style={{ fontSize:"0.72rem", fontWeight:800, color:"#0a2d4a", whiteSpace:"nowrap" }}>{fmt12(b.startTime)}</div>
                      <div style={{ fontSize:"0.6rem", color:"#94a3b8", fontWeight:600, whiteSpace:"nowrap" }}>–{fmt12(b.endTime)}</div>
                    </div>
                    <div style={{ width:1, alignSelf:"stretch", background:"#e2e8f0", flexShrink:0 }} />

                    {/* flex:1 + minWidth:0 + ellipsis = constant width */}
                    <div style={{ flex:1, minWidth:0 }}>
                      <div
                        title={b.customerId?.name}
                        style={{ fontWeight:700, fontSize:"0.82rem", color:"#0a2d4a", whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}
                      >
                        {b.customerId?.name || "—"}
                      </div>
                      <div
                        title={b.yachtId?.name}
                        style={{ fontSize:"0.66rem", color:"#64748b", marginTop:1, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}
                      >
                        {b.yachtId?.name}{b.numPeople ? ` · ${b.numPeople} pax` : ""}
                      </div>
                    </div>

                    {b.pendingAmount > 0 && (
                      <span style={{ fontSize:"0.65rem", fontWeight:700, color:"#b45309", background:"#fef3c7", borderRadius:99, padding:"2px 8px", flexShrink:0, alignSelf:"center" }}>
                        ₹{b.pendingAmount}
                      </span>
                    )}
                    <span style={{ width:8, height:8, borderRadius:"50%", background:statusColor, flexShrink:0, alignSelf:"center" }} title={isCompleted?"completed":b.status} />
                  </div>

                  {/* Row 2: service pills */}
                  {labels.length > 0 && (
                  <div style={{ display:"flex", flexWrap:"nowrap", gap:4, overflow:"hidden" }}>
                    {visible.map((l, i) => {
                      const c = pillColors(l);
                      return (
                        <span
                          key={i}
                          style={{ fontSize:"0.62rem", fontWeight:700, background:c.bg, color:c.fg, borderRadius:99, padding:"2px 8px", whiteSpace:"nowrap", flexShrink:0, maxWidth:110, overflow:"hidden", textOverflow:"ellipsis" }}
                        >
                          {l}
                        </span>
                      );
                    })}
                    {extra > 0 && (
                      <span
                        title={labels.slice(MAX_PILLS).join(", ")}
                        style={{ fontSize:"0.62rem", fontWeight:700, background:"#f1f5f9", color:"#64748b", borderRadius:99, padding:"2px 8px", whiteSpace:"nowrap", flexShrink:0 }}
                      >
                        +{extra}
                      </span>
                    )}
                  </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* ── 3. Demands — Next 3 Days ── */}
        {(demandsLoaded && demandStats.upcoming.length > 0) && (
          <>
            <div className={styles.sectionLabel} style={{ marginTop: 20 }}>
              <span className={styles.sectionLabelText}>Demands · Next 3 Days</span>
              <div className={styles.sectionLabelLine} />
              <button
                hidden={isStaff}
                onClick={() => navigate("/bookings", { state: { openTab: "demands" } })}
                style={{ fontSize:"0.65rem", fontWeight:700, color:"#0a2d4a", background:"none", border:"none", cursor:"pointer", whiteSpace:"nowrap", textDecoration:"underline", flexShrink:0 }}
              >View all</button>
            </div>

            <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
              {demandStats.upcoming.map((d) => {
                const dateStr = new Date(d.date).toLocaleDateString("en-IN", {
                  weekday:"short", day:"numeric", month:"short", timeZone:"Asia/Kolkata"
                });
                const statusColor = d.status==="pending" ? "#d97706" : d.status==="confirmed" ? "#16a34a" : "#2563eb";
                const customerLabel = d.customerName || d.customerId?.name || d.agentName || "—";

                return (
                  <div
                    key={d._id}
                    onClick={() => (isStaff ? undefined : navigate("/bookings", { state: { openTab: "demands" } }))}
                    style={pillBase(statusColor)}
                    onMouseEnter={e => e.currentTarget.style.boxShadow="0 4px 12px rgba(15,23,42,0.10)"}
                    onMouseLeave={e => e.currentTarget.style.boxShadow="none"}
                  >
                    <div style={{ flexShrink:0, minWidth:0 }}>

                      {/* Customer name */}
                      <div style={{ fontWeight:700, fontSize:"0.82rem", color:"#0a2d4a", whiteSpace:"nowrap", marginBottom:4 }}>
                        {customerLabel}
                      </div>

                      <div style={{ display:"flex", flexDirection:"column", gap:4 }}>

                        {/* Yacht */}
                        {(d.yachtName || d.yachtId?.name) && (
                          <div style={{ fontSize:"0.78rem", color:"#475569", display:"flex", alignItems:"center", gap:6 }}>
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2">
                              <path d="M3 17l3-8 5 5 5-8 3 8"/>
                              <path d="M3 20h18"/>
                            </svg>
                            <span style={{ whiteSpace:"nowrap" }}>{d.yachtName || d.yachtId?.name}</span>
                          </div>
                        )}

                        {/* Date + time */}
                        <div style={{ fontSize:"0.78rem", color:"#475569", display:"flex", alignItems:"center", gap:6 }}>
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2">
                            <rect x="3" y="4" width="18" height="18" rx="2"/>
                            <line x1="16" y1="2" x2="16" y2="6"/>
                            <line x1="8"  y1="2" x2="8"  y2="6"/>
                            <line x1="3"  y1="10" x2="21" y2="10"/>
                          </svg>
                          <span style={{ whiteSpace:"nowrap" }}>
                            {dateStr}
                            {d.time && (
                              <> <span style={{ color:"#cbd5e1" }}>·</span> {fmt12(d.time)}</>
                            )}
                          </span>
                        </div>

                        {/* Notes */}
                        {d.notes && (
                          <div style={{
                            fontSize:"0.73rem", color:"#64748b", fontStyle:"italic",
                            borderTop:"1px solid #f1f5f9", paddingTop:6, lineHeight:1.4,
                            display:"-webkit-box", WebkitLineClamp:2,
                            WebkitBoxOrient:"vertical", overflow:"hidden",
                            maxWidth:260,
                          }}>
                            {d.notes}
                          </div>
                        )}

                      </div>
                    </div>

                    {/* Status dot — pinned right */}
                    <span style={{ width:8, height:8, borderRadius:"50%", background:statusColor, flexShrink:0, alignSelf:"flex-start", marginLeft:8, marginTop:3 }} title={d.status} />
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* ── 4. Management ── */}
        <div className={styles.sectionLabel} style={{ marginTop: 20 }}>
          <span className={styles.sectionLabelText}>Management</span>
          <div className={styles.sectionLabelLine} />
        </div>
        <div className={styles.mgmtGrid}>
          {MGMT.map((m, i) => (
            <div
              key={m.label}
              className={`${styles.mgmtCard} ${cardsReady ? styles.mgmtCardVisible : ""}`}
              style={{ transitionDelay:`${i*70}ms` }}
              onClick={() => navigate(m.nav)}
            >
              <div className={styles.mgmtCardTop}>
                <div className={styles.mgmtIconWrap} style={{ background:m.iconBg, color:m.iconColor }}>{m.icon}</div>
                <div className={styles.mgmtCardBody}><h5>{m.label}</h5><p>{m.desc}</p></div>
              </div>
              <div className={styles.mgmtCardFooter}>
                <a className={styles.mgmtLink} style={{ color:m.linkColor }} onClick={(e) => { e.stopPropagation(); navigate(m.nav); }}>
                  Open <Ico.Arrow />
                </a>
              </div>
            </div>
          ))}
        </div>

      </div>
    </div>
  );
}