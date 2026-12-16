import React, { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Phone,
  Pencil,
  ChevronDown,
  Search,
  User,
  Users,
  Ship,
  Calendar,
  Clock,
  Bell,
  MoreHorizontal,
  AlertTriangle,
  CheckCircle2,
  IndianRupee,
  Check,
  ArrowUpDown,
  Bookmark,
  X,
} from "lucide-react";
import styles from "../styles/Leads.module.css";
import { getLeadsAPI, getLeadMetaAPI } from "../services/operations/leadAPI";
import LeadForm from "../components/leads/LeadForm";
import LeadDetail from "../components/leads/LeadDetail";
import LeadSummary from "../components/leads/LeadSummary";
import {
  STATUS_META,
  OPEN_STATUSES,
  SOURCES,
  displayName,
  personName,
  paxText,
  budgetText,
  bookingText,
  dueInfo,
  formatYmd,
  istYmd,
  todayIST,
  waLink,
  followUpMessage,
  errorMessage,
} from "../components/leads/leadConstants";

const PAGE_SIZE = 15;

// What each "view" asks the server for
const viewParams = (view) => {
  if (view === "open") return { status: "open" };
  if (view === "due") return { followUpDue: "true" };
  if (view === "followups") return { followUps: "true" };
  if (view === "overdue") return { overdue: "true" };
  if (view === "converted_today") return { status: "converted", convertedToday: "true" };
  if (view) return { status: view };
  return {};
};

const TONE_BOX = {
  over: styles.fuToneOver,
  today: styles.fuToneToday,
  soon: styles.fuToneSoon,
  none: styles.fuToneNone,
};

const bookingCountdown = (ymd) => {
  if (!ymd) return null;
  const diff = Math.round(
    (Date.parse(`${ymd}T00:00:00Z`) - Date.parse(`${todayIST()}T00:00:00Z`)) / 86400000
  );
  if (diff < 0) return { top: `${-diff}d`, val: "Ago", bot: "", tone: "past" };
  if (diff === 0) return { top: "Due", val: "Today", bot: "", tone: "soon" };
  if (diff === 1) return { top: "In", val: "1", bot: "Day", tone: "soon" };
  return { top: "In", val: String(diff), bot: "Days", tone: diff <= 3 ? "soon" : "normal" };
};

const WhatsAppGlyph = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="17" height="17" fill="currentColor" viewBox="0 0 16 16">
    <path d="M13.601 2.326A7.85 7.85 0 0 0 7.994 0C3.627 0 .068 3.558.064 7.926c0 1.399.366 2.76 1.057 3.965L0 16l4.204-1.102a7.9 7.9 0 0 0 3.79.965h.004c4.368 0 7.926-3.558 7.93-7.93A7.9 7.9 0 0 0 13.6 2.326zM7.994 14.521a6.6 6.6 0 0 1-3.356-.92l-.24-.144-2.494.654.666-2.433-.156-.251a6.56 6.56 0 0 1-1.007-3.505c0-3.626 2.957-6.584 6.591-6.584a6.56 6.56 0 0 1 4.66 1.931 6.56 6.56 0 0 1 1.928 4.66c-.004 3.639-2.961 6.592-6.592 6.592m3.615-4.934c-.197-.099-1.17-.578-1.353-.646-.182-.065-.315-.099-.445.099-.133.197-.513.646-.627.775-.114.133-.232.148-.43.05-.197-.1-.836-.308-1.592-.985-.59-.525-.985-1.175-1.103-1.372-.114-.198-.011-.304.088-.403.087-.088.197-.232.296-.346.1-.114.133-.198.198-.33.065-.134.034-.248-.015-.347-.05-.099-.445-1.076-.612-1.47-.16-.389-.323-.335-.445-.34-.114-.007-.247-.007-.38-.007a.73.73 0 0 0-.529.247c-.182.198-.691.677-.691 1.654s.71 1.916.81 2.049c.098.133 1.394 2.132 3.383 2.992.47.205.84.326 1.129.418.475.152.904.129 1.246.08.38-.058 1.171-.48 1.338-.943.164-.464.164-.86.114-.943-.049-.084-.182-.133-.38-.232" />
  </svg>
);

const LS_REMEMBER_KEY = "leads_remember_filters";
const LS_SAVED_KEY = "leads_saved_filters";

const readSavedFilters = () => {
  try {
    if (localStorage.getItem(LS_REMEMBER_KEY) !== "1") return {};
    return JSON.parse(localStorage.getItem(LS_SAVED_KEY) || "{}") || {};
  } catch {
    return {};
  }
};

const SORT_OPTIONS = [
  { value: "smart", label: "Smart (default)" },
  { value: "event", label: "Nearest booking" },
  { value: "due", label: "Follow-up due date" },
  { value: "pax", label: "Guests (most first)" },
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
];

const MORE_RIDE_DAYS = [
  { value: "2", label: "In 2 days" },
  { value: "4", label: "In 4 days" },
  { value: "5", label: "In 5 days" },
  { value: "6", label: "In 6 days" },
  { value: "7", label: "In 7 days" },
  { value: "within7", label: "Next 7 days" },
];

export default function Leads() {
  const token = localStorage.getItem("authToken");
  const [params, setParams] = useSearchParams();
  const initialSaved = useRef(readSavedFilters()).current;

  const [tab, setTab] = useState("leads"); // leads | summary
  const [meta, setMeta] = useState({ companies: [], yachts: [], people: [], me: null });

  // filters
  const [rememberFilters, setRememberFilters] = useState(() => localStorage.getItem(LS_REMEMBER_KEY) === "1");
  const initialView = params.get("due") === "1" ? "due" : (initialSaved.view || "");
  const [view, setView] = useState(initialView);
  const [source, setSource] = useState(initialSaved.source || "");
  const [company, setCompany] = useState(initialSaved.company || "");
  const [assignee, setAssignee] = useState(initialSaved.assignee === "others" ? "" : (initialSaved.assignee || "")); // "" (All) | "self" | <employeeId>
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sort, setSort] = useState(initialSaved.sort || (initialView === "" ? "newest" : "smart"));
  const [yacht, setYacht] = useState(initialSaved.yacht || "");
  const [bookingIn, setBookingIn] = useState(initialSaved.bookingIn || "");   // "0" | "1" | "within3" | "weekend" | "2".."7" | "within7"
  const [paxRange, setPaxRange] = useState(initialSaved.paxRange || "");     // "1-10" | "11-20" | "21-"
  const [sortOpen, setSortOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [rideMoreOpen, setRideMoreOpen] = useState(false);
  const [page, setPage] = useState(1);

  const sortMenuRef = useRef(null);
  const assignMenuRef = useRef(null);
  const rideMoreRef = useRef(null);

  // data
  const [data, setData] = useState({ leads: [], total: 0, pages: 1, counts: {}, dueCount: 0, overdueCount: 0, chipCounts: {} });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // dialogs
  const [formLead, setFormLead] = useState(undefined); // undefined=closed, null=new, object=edit
  const [pillsOpen, setPillsOpen] = useState(false);
  const [detailId, setDetailId] = useState(params.get("lead") || null); // /leads?lead=<id> opens that lead (from a notification)
  const [detailInitialPanel, setDetailInitialPanel] = useState(null);

  const openDetail = (id, initialPanel = null) => {
    setDetailInitialPanel(initialPanel);
    setDetailId(id);
  };

  const multiCompany = meta.companies.length > 1;
  const reqId = useRef(0);

  useEffect(() => {
    (async () => {
      try {
        const res = await getLeadMetaAPI(token);
        setMeta({ companies: res.data.companies || [], yachts: res.data.yachts || [], people: res.data.people || [], me: res.data.me || null });
      } catch {
        /* the form still works for single-company users without it */
      }
    })();
  }, [token]);

  // wait a moment after typing before searching
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  // persist filters when "remember filters" is enabled
  useEffect(() => {
    if (rememberFilters) {
      try {
        localStorage.setItem(LS_REMEMBER_KEY, "1");
        localStorage.setItem(
          LS_SAVED_KEY,
          JSON.stringify({ view, sort, yacht, bookingIn, paxRange, source, company, assignee })
        );
      } catch { /* ignore storage errors */ }
    }
  }, [rememberFilters, view, sort, yacht, bookingIn, paxRange, source, company, assignee]);

  const toggleRemember = () => {
    setRememberFilters((prev) => {
      const next = !prev;
      try {
        if (next) {
          localStorage.setItem(LS_REMEMBER_KEY, "1");
          localStorage.setItem(
            LS_SAVED_KEY,
            JSON.stringify({ view, sort, yacht, bookingIn, paxRange, source, company, assignee })
          );
        } else {
          localStorage.removeItem(LS_REMEMBER_KEY);
          localStorage.removeItem(LS_SAVED_KEY);
        }
      } catch { /* ignore storage errors */ }
      return next;
    });
  };

  // close sort / assignee / more-days popovers on outside tap or Escape
  useEffect(() => {
    if (!sortOpen && !assignOpen && !rideMoreOpen) return;
    const onDown = (e) => {
      if (sortOpen && sortMenuRef.current && !sortMenuRef.current.contains(e.target)) setSortOpen(false);
      if (assignOpen && assignMenuRef.current && !assignMenuRef.current.contains(e.target)) setAssignOpen(false);
      if (rideMoreOpen && rideMoreRef.current && !rideMoreRef.current.contains(e.target)) setRideMoreOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") { setSortOpen(false); setAssignOpen(false); setRideMoreOpen(false); }
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [sortOpen, assignOpen, rideMoreOpen]);

  const load = useCallback(async () => {
    const mine = ++reqId.current;
    setLoading(true);
    setError("");
    try {
      const res = await getLeadsAPI(
        {
          page,
          limit: PAGE_SIZE,
          ...viewParams(view),
          source: source || undefined,
          company: company || undefined,
          assignee: assignee || undefined,
          q: debouncedSearch || undefined,
          sort: sort !== "smart" ? sort : undefined,
          yacht: yacht || undefined,
          bookingIn: bookingIn || undefined,
          paxMin: paxRange ? paxRange.split("-")[0] || undefined : undefined,
          paxMax: paxRange ? paxRange.split("-")[1] || undefined : undefined,
        },
        token
      );
      if (mine !== reqId.current) return; // a newer request replaced this one
      setData(res.data);
    } catch (err) {
      if (mine !== reqId.current) return;
      setError(errorMessage(err, "Could not load leads"));
    } finally {
      if (mine === reqId.current) setLoading(false);
    }
  }, [page, view, source, company, assignee, debouncedSearch, sort, yacht, bookingIn, paxRange, token]);

  useEffect(() => { if (tab === "leads") load(); }, [load, tab]);

  const choose = (v) => {
    setView((cur) => {
      const next = cur === v ? "" : v; // tapping the active card/chip again shows everything
      if (next === "") setSort("newest");
      else if (cur === "" && sort === "newest") setSort("smart");
      return next;
    });
    setPage(1);
    if (params.get("due")) setParams({}, { replace: true });
  };
  const toggleChip = (setter) => (val) => {
    setter((cur) => (cur === val ? "" : val));
    setPage(1);
  };
  const toggleRide = (val) => {
    setBookingIn((cur) => {
      const next = cur === val ? "" : val;
      if (next && ["converted", "lost", "completed"].includes(view)) {
        setView("");
      }
      return next;
    });
    setPage(1);
  };
  const resetPage = (setter) => (v) => { setter(v); setPage(1); };

  const clearAll = () => {
    setView(""); setSource(""); setCompany(""); setAssignee(""); setSearch(""); setDebouncedSearch("");
    setSort("newest"); setYacht(""); setBookingIn(""); setPaxRange(""); setPage(1);
    if (params.get("due")) setParams({}, { replace: true });
  };

  const cc = data.chipCounts || {};
  const chipBadge = (n) => (typeof n === "number" ? ` (${n})` : "");

  const visibleYachts = (meta.yachts || []).filter((y) => !company || String(y.company) === String(company));
  const selectedYachtName = visibleYachts.find((y) => String(y._id) === String(yacht))?.name || "";
  const selectedCompanyName = (meta.companies || []).find((c) => String(c._id) === String(company))?.name || "";
  const assignablePeople = (meta.people || []).filter(
    (p) => ["admin", "onsite"].includes(p.type) && (!company || (p.company || []).map(String).includes(String(company)))
  );
  const isUserAssignee = Boolean(assignee && assignee !== "self");
  const selectedAssigneeName = isUserAssignee
    ? (meta.people || []).find((p) => String(p._id) === String(assignee))?.name || "User"
    : "";
  const defaultSort = view === "" ? "newest" : "smart";

  const RIDE_PRIMARY = [
    { value: "0", label: "Today", count: cc.rideToday },
    { value: "1", label: "Tomorrow", count: cc.rideTomorrow },
    { value: "within3", label: "3 days", count: cc.ride3d },
    { value: "weekend", label: "Weekend", count: cc.rideWeekend },
  ];
  const moreRideActive = MORE_RIDE_DAYS.find((d) => d.value === bookingIn);

  const activeTags = [
    bookingIn && {
      key: "ride",
      label: RIDE_PRIMARY.find((r) => r.value === bookingIn)?.label || moreRideActive?.label || `Ride in ${bookingIn}d`,
      clear: () => resetPage(setBookingIn)(""),
    },
    paxRange && {
      key: "pax",
      label: paxRange === "21-" ? "21+ pax" : `${paxRange.replace("-", "–")} pax`,
      clear: () => resetPage(setPaxRange)(""),
    },
    yacht && {
      key: "yacht",
      label: selectedYachtName || "Yacht",
      clear: () => resetPage(setYacht)(""),
    },
    source && {
      key: "source",
      label: source,
      clear: () => resetPage(setSource)(""),
    },
    company && {
      key: "company",
      label: selectedCompanyName || "Company",
      clear: () => resetPage(setCompany)(""),
    },
    assignee && {
      key: "assignee",
      label: `Assigned: ${assignee === "self" ? "Self" : selectedAssigneeName}`,
      clear: () => resetPage(setAssignee)(""),
    },
    debouncedSearch && {
      key: "search",
      label: `"${debouncedSearch}"`,
      clear: () => { setSearch(""); setDebouncedSearch(""); setPage(1); },
    },
    sort !== defaultSort && {
      key: "sort",
      label: `Sort: ${SORT_OPTIONS.find((s) => s.value === sort)?.label || sort}`,
      clear: () => resetPage(setSort)(defaultSort),
    },
  ].filter(Boolean);

  const counts = data.counts || {};
  const openCount = OPEN_STATUSES.reduce((n, k) => n + (counts[k] || 0), 0);

  const cards = [
    {
      key: "open",
      label: "Open",
      title: "Open leads",
      value: openCount,
      iconBg: "linear-gradient(135deg, #0a2d5a, #1d4ed8)",
      iconColor: "#ffffff",
      icon: <Users size={18} />,
    },
    {
      key: "followups",
      label: "Follow-ups",
      title: "Open leads with a follow-up planned (today first)",
      value: data.followUpCount || 0,
      iconBg: "linear-gradient(135deg, #16a34a, #22c55e)",
      iconColor: "#ffffff",
      icon: <Clock size={18} />,
    },
    {
      key: "overdue",
      label: "Overdue",
      title: "Overdue follow-ups",
      value: data.overdueCount || 0,
      iconBg: "#fee2e2",
      iconColor: "#ef4444",
      icon: <AlertTriangle size={18} />,
    },
    {
      key: "converted_today",
      label: "Converted today",
      title: "Leads converted today",
      value: data.convertedToday || 0,
      iconBg: "linear-gradient(135deg, #0ea5e9, #2563eb)",
      iconColor: "#ffffff",
      icon: <CheckCircle2 size={18} />,
    },
  ];

  const filterTabs = [
    { key: "", label: "All", count: counts.all || 0 },
    { key: "due", label: "Due Today", count: data.dueCount || 0, alert: true },
    { key: "new", label: STATUS_META.new.label, count: counts.new || 0 },
    { key: "contacted", label: STATUS_META.contacted.label, count: counts.contacted || 0 },
    { key: "converted", label: STATUS_META.converted.label, count: counts.converted || 0 },
    { key: "lost", label: STATUS_META.lost.label, count: counts.lost || 0 },
    { key: "completed", label: STATUS_META.completed.label, count: counts.completed || 0 },
  ];

  const pickTab = (k) => {
    if (k === "") setSort("newest");
    else if (view === "" && sort === "newest") setSort("smart");
    setView(k);
    setPage(1);
    if (params.get("due")) setParams({}, { replace: true });
  };

  const extraActive = filterTabs.slice(4).some((t) => t.key === view);

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div>
          <h1 className={styles.h1}>Leads</h1>
          <p className={styles.sub}>Your inquiries, from first call to booking</p>
        </div>
        <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => setFormLead(null)}>
          + Capture lead
        </button>
      </div>

      <div className={styles.tabs}>
        <button type="button" className={`${styles.tab} ${tab === "leads" ? styles.tabActive : ""}`} onClick={() => setTab("leads")}>Lead pipeline</button>
        <button type="button" className={`${styles.tab} ${tab === "summary" ? styles.tabActive : ""}`} onClick={() => setTab("summary")}>Summary</button>
        {/* phones only: the header row is hidden, so Capture lead lives here */}
        <button type="button" className={styles.tabAdd} onClick={() => setFormLead(null)} aria-label="Capture lead" title="Capture lead">+</button>
      </div>

      {tab === "summary" && (
        <LeadSummary
          company={company}
          onShowDue={() => { setTab("leads"); setView("due"); setPage(1); }}
        />
      )}

      {tab === "leads" && (
        <>
          <div className={styles.statCards}>
            {cards.map((c) => (
              <button
                key={c.key}
                type="button"
                title={c.title}
                className={`${styles.statCard} ${view === c.key ? styles.statCardActive : ""}`}
                onClick={() => choose(c.key)}
              >
                <span className={styles.statIconCircle} style={{ background: c.iconBg, color: c.iconColor }}>
                  {c.icon}
                </span>
                <span className={styles.statCardText}>
                  <span className={styles.statCardVal}>{c.value}</span>
                  <span className={styles.statCardLbl}>{c.label}</span>
                </span>
              </button>
            ))}
          </div>

          <div className={`${styles.pills} ${pillsOpen || extraActive ? styles.pillsOpen : ""}`}>
            <div className={styles.pillsPrimaryRow}>
              {filterTabs.slice(0, 4).map((t) => (
                <button
                  key={t.key || "all"}
                  type="button"
                  className={`${styles.pill} ${view === t.key ? styles.pillActive : ""}`}
                  onClick={() => pickTab(t.key)}
                >
                  <span className={styles.pillTx}>{t.label}</span>
                  <span className={`${styles.pillBadge} ${t.alert && t.count > 0 ? styles.pillBadgeAlert : ""}`}>
                    {t.count}
                  </span>
                </button>
              ))}
              <button
                type="button"
                className={styles.pillMore}
                aria-label="More tabs"
                aria-expanded={pillsOpen || extraActive}
                onClick={() => setPillsOpen((v) => !v)}
              >
                <ChevronDown size={14} />
              </button>
            </div>
            <div className={styles.pillsExtra}>
              {filterTabs.slice(4).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  className={`${styles.pill} ${view === t.key ? styles.pillActive : ""}`}
                  onClick={() => pickTab(t.key)}
                >
                  <span className={styles.pillTx}>{t.label}</span>
                  <span className={styles.pillBadge}>{t.count}</span>
                </button>
              ))}
            </div>
          </div>

          <div className={styles.searchRow}>
            <div className={styles.searchWrap}>
              <Search size={17} className={styles.searchIcon} />
              <input
                className={`${styles.input} ${styles.searchInput}`}
                placeholder="Search name, phone, yacht, note, assignee…"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              />
              {search && (
                <button
                  type="button"
                  className={styles.searchClear}
                  aria-label="Clear search"
                  onClick={() => { setSearch(""); setDebouncedSearch(""); setPage(1); }}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className={styles.sortWrap} ref={assignMenuRef}>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnGhost} ${styles.iconSqBtn} ${assignee ? styles.iconSqBtnOn : ""}`}
                title={`Assigned to: ${assignee === "self" ? "Self" : assignee ? selectedAssigneeName : "All"}`}
                aria-label="Filter by assigned user"
                aria-expanded={assignOpen}
                onClick={() => { setAssignOpen((v) => !v); setSortOpen(false); }}
              >
                <Users size={16} />
                {assignee && <i className={styles.filterDot} />}
              </button>
              {assignOpen && (
                <div className={`${styles.popMenu} ${styles.popMenuScroll}`} role="menu">
                  <div className={styles.popMenuTitle}>Assigned to</div>
                  {[
                    { value: "", label: "All" },
                    { value: "self", label: "Self" },
                  ].map((opt) => (
                    <button
                      key={opt.value || "all"}
                      type="button"
                      className={`${styles.popMenuItem} ${assignee === opt.value ? styles.popMenuItemOn : ""}`}
                      onClick={() => { resetPage(setAssignee)(opt.value); setAssignOpen(false); }}
                    >
                      <span>{opt.label}</span>
                      {assignee === opt.value && <Check size={14} />}
                    </button>
                  ))}
                  {assignablePeople.length > 0 && <div className={styles.popMenuDiv} />}
                  {assignablePeople.map((p) => {
                    const targetVal = String(p._id) === String(meta?.me?.id) ? "self" : String(p._id);
                    const isSelected = assignee === String(p._id) || (targetVal === "self" && assignee === "self");
                    return (
                      <button
                        key={p._id}
                        type="button"
                        className={`${styles.popMenuItem} ${isSelected ? styles.popMenuItemOn : ""}`}
                        onClick={() => { resetPage(setAssignee)(targetVal); setAssignOpen(false); }}
                      >
                        <span className={styles.popMenuName}>{p.name}</span>
                        <span className={styles.popMenuRole}>
                          {p.type === "admin" ? "Admin" : "Staff"}
                          {isSelected && <Check size={14} />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className={styles.sortWrap} ref={sortMenuRef}>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnGhost} ${styles.iconSqBtn} ${sort !== defaultSort ? styles.iconSqBtnOn : ""}`}
                title={`Sort: ${SORT_OPTIONS.find((s) => s.value === sort)?.label || "Smart"}`}
                aria-label="Sort leads"
                aria-expanded={sortOpen}
                onClick={() => { setSortOpen((v) => !v); setAssignOpen(false); }}
              >
                <ArrowUpDown size={17} />
                {sort !== defaultSort && <i className={styles.filterDot} />}
              </button>
              {sortOpen && (
                <div className={styles.popMenu} role="menu">
                  <div className={styles.popMenuTitle}>Sort by</div>
                  {SORT_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`${styles.popMenuItem} ${sort === opt.value ? styles.popMenuItemOn : ""}`}
                      onClick={() => { resetPage(setSort)(opt.value); setSortOpen(false); }}
                    >
                      <span>{opt.label}</span>
                      {sort === opt.value && <Check size={14} />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              className={`${styles.btn} ${styles.btnGhost} ${styles.iconSqBtn} ${rememberFilters ? styles.iconSqBtnOn : ""}`}
              title={rememberFilters ? "Remembering last filters (tap to turn off)" : "Remember last filters"}
              aria-label="Remember last filters"
              aria-pressed={rememberFilters}
              onClick={toggleRemember}
            >
              <Bookmark size={16} fill={rememberFilters ? "currentColor" : "none"} />
            </button>
          </div>

          {/* One-tap always-visible chip strip */}
          <div className={styles.chipSection}>
            <div className={styles.ridesCard}>
              <div className={styles.ridesHead}>
                <span className={styles.chipGroupLbl}>Rides</span>
                <div className={styles.moreChipWrap} ref={rideMoreRef}>
                  <button
                    type="button"
                    className={`${styles.moreDaysBtn} ${moreRideActive ? styles.moreDaysBtnOn : ""}`}
                    aria-expanded={rideMoreOpen}
                    onClick={() => setRideMoreOpen((v) => !v)}
                  >
                    <span>{moreRideActive ? moreRideActive.label : "+ More days"}</span>
                    <ChevronDown size={13} />
                  </button>
                  {rideMoreOpen && (
                    <div className={styles.popMenu}>
                      {MORE_RIDE_DAYS.map((d) => (
                        <button
                          key={d.value}
                          type="button"
                          className={`${styles.popMenuItem} ${bookingIn === d.value ? styles.popMenuItemOn : ""}`}
                          onClick={() => { toggleRide(d.value); setRideMoreOpen(false); }}
                        >
                          <span>{d.label}</span>
                          {bookingIn === d.value && <Check size={14} />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className={styles.ridesGrid}>
                {RIDE_PRIMARY.map((r) => (
                  <button
                    key={r.value}
                    type="button"
                    className={`${styles.rideChip} ${bookingIn === r.value ? styles.rideChipOn : ""}`}
                    onClick={() => toggleRide(r.value)}
                  >
                    <span className={styles.rideChipLbl}>{r.label}</span>
                    {typeof r.count === "number" && (
                      <span className={styles.rideChipCount}>{r.count}</span>
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* <div className={styles.chipRowWrap}>
              <span className={styles.chipGroupLbl}>Pax:</span>
              <div className={styles.chipScroll}>
                {[
                  { value: "1-10", label: "1–10", count: cc.pax1_10 },
                  { value: "11-20", label: "11–20", count: cc.pax11_20 },
                  { value: "21-", label: "21+", count: cc.pax21plus },
                ].map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    className={`${styles.fChipBtn} ${paxRange === p.value ? styles.fChipBtnOn : ""}`}
                    onClick={() => toggleChip(setPaxRange)(p.value)}
                  >
                    {p.label}{chipBadge(p.count)}
                  </button>
                ))}

                <div className={`${styles.chipSelectWrap} ${yacht ? styles.chipSelectOn : ""}`}>
                  <select
                    aria-label="Filter by yacht"
                    className={styles.chipSelect}
                    value={yacht}
                    onChange={(e) => resetPage(setYacht)(e.target.value)}
                  >
                    <option value="">{yacht ? "All yachts" : "Yacht"}</option>
                    {visibleYachts.map((y) => (
                      <option key={y._id} value={y._id}>{y.name}</option>
                    ))}
                  </select>
                  <ChevronDown size={13} className={styles.chipSelectChev} />
                </div>

                <div className={`${styles.chipSelectWrap} ${source ? styles.chipSelectOn : ""}`}>
                  <select
                    aria-label="Filter by source"
                    className={styles.chipSelect}
                    value={source}
                    onChange={(e) => resetPage(setSource)(e.target.value)}
                  >
                    <option value="">{source ? "All sources" : "Source"}</option>
                    {SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                  <ChevronDown size={13} className={styles.chipSelectChev} />
                </div>

                {multiCompany && (
                  <div className={`${styles.chipSelectWrap} ${company ? styles.chipSelectOn : ""}`}>
                    <select
                      aria-label="Filter by company"
                      className={styles.chipSelect}
                      value={company}
                      onChange={(e) => resetPage(setCompany)(e.target.value)}
                    >
                      <option value="">{company ? "All companies" : "Company"}</option>
                      {meta.companies.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
                    </select>
                    <ChevronDown size={13} className={styles.chipSelectChev} />
                  </div>
                )}
              </div>
            </div> */}
          </div>

          {(activeTags.length > 0 || view) && (
            <div className={styles.activeSummary}>
              <span className={styles.activeSummaryCount}>
                Showing <strong>{data.total}</strong> lead{data.total === 1 ? "" : "s"}
              </span>
              {activeTags.map((t) => (
                <button key={t.key} type="button" className={styles.activeTag} onClick={t.clear}>
                  <span>{t.label}</span>
                  <X size={12} />
                </button>
              ))}
              <button type="button" className={styles.clearLinkBtn} onClick={clearAll}>
                Clear
              </button>
            </div>
          )}

          {error && <div className={styles.errorText} style={{ marginBottom: 10 }}>{error}</div>}
          {loading && data.leads.length === 0 && <div className={styles.spinner} />}

          {!loading && !error && data.leads.length === 0 && (
            <div className={styles.empty}>
              {counts.all ? "No leads match these filters." : "No leads yet. Tap “+ Capture lead” to add your first inquiry."}
            </div>
          )}

          <div className={styles.leadList} style={{ opacity: loading && data.leads.length ? 0.6 : 1 }}>
            {data.leads.map((l) => {
              const sm = STATUS_META[l.status] || STATUS_META.new;
              const due = l.status === "converted" ? null : dueInfo(l);
              const open = OPEN_STATUSES.includes(l.status);
              const budget = budgetText(l);
              const pax = paxText(l);
              const yacht = l.yachtPreferenceName || "Any yacht";
              const assigneeId = String(l.assignedTo || l.createdBy || "");
              const assigneeName = assigneeId ? personName(meta, assigneeId) : ""; // every lead shows who has it
              const showDue = l.status !== "converted"; // converted leads have no due date
              const fuYmd = showDue ? istYmd(l.nextFollowUpAt) : "";
              const fuDateText = fuYmd ? formatYmd(fuYmd) : "";
              const dueLabel = !due || due.tone === "none" ? "" : due.tone === "soon" ? `Due ${due.text.charAt(0).toLowerCase()}${due.text.slice(1)}` : due.text;
              const fuToneClass = TONE_BOX[due?.tone || "none"];
              const countdown = bookingCountdown(l.preferredDate);
              const stop = (e) => e.stopPropagation();

              return (
                <div
                  key={l._id}
                  className={`${styles.leadCard} ${open ? "" : styles.leadCardDim}`}
                  onClick={() => openDetail(l._id)}
                >
                  <div className={styles.leadCardMain}>
                    {/* Left column: avatar + name + phone + details + action circles */}
                    <div className={styles.leadCardLeft}>
                      <div className={styles.leadIdentity}>
                        <span className={styles.leadAvatar} aria-hidden="true">
                          <User size={19} />
                        </span>
                        <div className={styles.leadTitleBlock}>
                          <div className={styles.leadNameRow}>
                            <span className={styles.cardName}>{displayName(l)}</span>
                            <span
                              className={`${styles.statusPill} ${styles.statusPillMobile}`}
                              style={{ background: sm.bg, color: sm.color, borderColor: sm.color + "44" }}
                            >
                              {sm.label}
                            </span>
                          </div>
                          {l.phone && (
                            <a className={styles.cardPhoneRow} href={`tel:${l.phone}`} onClick={stop}>
                              <Phone size={12} />
                              <span>{l.phone}</span>
                            </a>
                          )}
                        </div>
                      </div>

                      <div className={styles.leadMetaList}>
                        <div className={styles.leadMetaItem}>
                          <Ship size={14} className={styles.leadMetaIc} />
                          <span className={styles.leadMetaStrong}>{yacht}</span>
                        </div>
                        {(pax || budget) && (
                          <div className={styles.leadMetaItem}>
                            {pax ? <Users size={14} className={styles.leadMetaIc} /> : <IndianRupee size={14} className={styles.leadMetaIc} />}
                            <span>{[pax, budget].filter(Boolean).join(" · ")}</span>
                          </div>
                        )}
                        {l.preferredDate && (
                          <div className={`${styles.leadMetaItem} ${styles.leadBookingLineDesktop}`}>
                            <Calendar size={14} className={styles.leadMetaIc} />
                            <span>{bookingText(l)}</span>
                          </div>
                        )}
                      </div>

                      <div className={styles.cardIcons}>
                        {open && (
                          <>
                            <a
                              className={`${styles.iconBtn} ${styles.iconWa}`}
                              href={waLink(l.phone, followUpMessage(l))}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="WhatsApp"
                              aria-label="WhatsApp"
                              onClick={stop}
                            >
                              <WhatsAppGlyph />
                            </a>
                            <a
                              className={`${styles.iconBtn} ${styles.iconCall}`}
                              href={`tel:${l.phone}`}
                              title="Call"
                              aria-label="Call"
                              onClick={stop}
                            >
                              <Phone size={16} />
                            </a>
                            <button
                              type="button"
                              className={styles.iconBtn}
                              title="Edit"
                              aria-label="Edit"
                              onClick={(e) => { stop(e); setFormLead(l); }}
                            >
                              <Pencil size={16} />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          className={styles.iconBtn}
                          title="Lead details"
                          aria-label="Lead details"
                          onClick={(e) => { stop(e); openDetail(l._id); }}
                        >
                          <MoreHorizontal size={17} />
                        </button>
                      </div>
                    </div>

                    {/* Right column: Booking Date split box + status pill (desktop) + follow-up pill (mobile) + assignee */}
                    <div className={styles.leadCardRight}>
                      <div className={`${styles.bookingBox} ${countdown?.tone === "soon" ? styles.bookingBoxSoon : countdown?.tone === "past" ? styles.bookingBoxPast : ""}`}>
                        <div className={styles.bookingBoxLeft}>
                          <Calendar size={16} className={styles.bookingBoxIc} />
                          <div className={styles.bookingBoxMeta}>
                            <div className={styles.bookingBoxLbl}>Booking Date</div>
                            <div className={styles.bookingBoxDate}>
                              {l.preferredDate ? formatYmd(l.preferredDate) : "Not set"}
                            </div>
                          </div>
                        </div>
                        {countdown && (
                          <div className={styles.bookingBoxCount}>
                            {countdown.top && <span className={styles.countSmall}>{countdown.top}</span>}
                            <span className={styles.countBig}>{countdown.val}</span>
                            {countdown.bot && <span className={styles.countSmall}>{countdown.bot}</span>}
                          </div>
                        )}
                      </div>

                      <div className={styles.desktopStatusRow}>
                        <span
                          className={styles.statusPill}
                          style={{ background: sm.bg, color: sm.color, borderColor: sm.color + "44" }}
                        >
                          {l.status === "converted" || l.status === "completed" ? (
                            <Check size={12} strokeWidth={3} />
                          ) : (
                            <span className={styles.statusDot} />
                          )}
                          {sm.label}
                        </span>
                      </div>

                      {open && (
                        <div className={`${styles.mobileFuPill} ${fuToneClass}`}>
                          <Clock size={12} />
                          <span>
                            {fuDateText
                              ? `Follow Up: ${fuDateText}${due?.tone === "over" ? ` (${due.text})` : ""}`
                              : "No follow-up"}
                          </span>
                        </div>
                      )}

                      {assigneeName && (
                        <div className={styles.cardAssignee}>
                          <User size={12} />
                          <span>Assignee: {assigneeName}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Desktop bottom follow-up bar */}
                  {open && (
                    <div className={`${styles.cardFuBar} ${fuToneClass}`} onClick={stop}>
                      <div className={styles.cardFuText} onClick={() => openDetail(l._id)}>
                        <Clock size={15} />
                        <span>
                          {fuDateText ? (
                            <>
                              Follow Up / Due Date : <strong>{fuDateText}</strong>
                              {dueLabel && due?.tone !== "soon" && ` · ${dueLabel}`}
                            </>
                          ) : (
                            <>Follow Up / Due Date : <strong>Not set</strong></>
                          )}
                        </span>
                      </div>
                      <button
                        type="button"
                        className={styles.reminderBtn}
                        onClick={() => openDetail(l._id, "fu")}
                      >
                        <Bell size={13} />
                        <span>Set Reminder</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {data.leads.length > 0 && (
            <div className={styles.pager}>
              <button type="button" className={`${styles.btn} ${styles.btnGhost}`} disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>← Prev</button>
              <span className={styles.sub}>
                {data.pages > 1 ? `Page ${page} of ${data.pages} · ` : ""}{data.leads.length} of {data.total} leads
              </span>
              <button type="button" className={`${styles.btn} ${styles.btnGhost}`} disabled={page >= data.pages || loading} onClick={() => setPage((p) => p + 1)}>Next →</button>
            </div>
          )}
        </>
      )}

      {formLead !== undefined && (
        <LeadForm
          lead={formLead}
          meta={meta}
          onClose={() => setFormLead(undefined)}
          onSaved={() => {
            setFormLead(undefined);
            load();
          }}
        />
      )}

      {detailId && (
        <LeadDetail
          key={`${detailId}:${detailInitialPanel || ""}`}
          leadId={detailId}
          initialPanel={detailInitialPanel}
          meta={meta}
          onClose={() => { setDetailId(null); setDetailInitialPanel(null); if (params.get("lead")) setParams({}, { replace: true }); }}
          onChanged={load}
          onEdit={(l) => { setDetailId(null); setDetailInitialPanel(null); setFormLead(l); }}
        />
      )}
    </div>
  );
}
