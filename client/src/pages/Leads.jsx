import React, { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Phone,
  Pencil,
  SlidersHorizontal,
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

export default function Leads() {
  const token = localStorage.getItem("authToken");
  const [params, setParams] = useSearchParams();

  const [tab, setTab] = useState("leads"); // leads | summary
  const [meta, setMeta] = useState({ companies: [], yachts: [], people: [], me: null });

  // filters
  const [view, setView] = useState(params.get("due") === "1" ? "due" : "");
  const [source, setSource] = useState("");
  const [company, setCompany] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sort, setSort] = useState("smart");
  const [yacht, setYacht] = useState("");
  const [bookingIn, setBookingIn] = useState("");   // "" = any, "0" = today, "3" = in 3 days ...
  const [paxRange, setPaxRange] = useState("");     // "1-10", "11-20", "21-40", "41-"
  const [dueFilter, setDueFilter] = useState("");   // today | tomorrow | week | overdue | none
  const [showMore, setShowMore] = useState(false);
  const [page, setPage] = useState(1);

  // data
  const [data, setData] = useState({ leads: [], total: 0, pages: 1, counts: {}, dueCount: 0, overdueCount: 0 });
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
          q: debouncedSearch || undefined,
          sort: sort !== "smart" ? sort : undefined,
          yacht: yacht || undefined,
          bookingIn: bookingIn || undefined,
          paxMin: paxRange ? paxRange.split("-")[0] || undefined : undefined,
          paxMax: paxRange ? paxRange.split("-")[1] || undefined : undefined,
          dueFilter: dueFilter || undefined,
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
  }, [page, view, source, company, debouncedSearch, sort, yacht, bookingIn, paxRange, dueFilter, token]);

  useEffect(() => { if (tab === "leads") load(); }, [load, tab]);

  const choose = (v) => {
    setView((cur) => (cur === v ? "" : v)); // tapping the active card/chip again shows everything
    setPage(1);
    if (params.get("due")) setParams({}, { replace: true });
  };
  const resetPage = (setter) => (v) => { setter(v); setPage(1); };

  const anyMoreFilter = yacht || bookingIn || paxRange || dueFilter || sort !== "smart";

  const clearAll = () => {
    setView(""); setSource(""); setCompany(""); setSearch(""); setDebouncedSearch("");
    setSort("smart"); setYacht(""); setBookingIn(""); setPaxRange(""); setDueFilter(""); setPage(1);
    if (params.get("due")) setParams({}, { replace: true });
  };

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
                placeholder="Search name or number…"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              />
            </div>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnGhost} ${styles.filterBtn} ${showMore ? styles.filterBtnOn : ""}`}
              title={showMore ? "Hide filters" : "Filters"}
              aria-label={showMore ? "Hide filters" : "Filters"}
              aria-expanded={showMore}
              onClick={() => setShowMore((v) => !v)}
            >
              <span className={styles.filterIc}>
                <SlidersHorizontal size={17} />
                {(anyMoreFilter || source || company) && <i className={styles.filterDot} />}
              </span>
              <span className={styles.filterTx}>{showMore ? "Fewer filters" : `Filters${anyMoreFilter || source || company ? " •" : ""}`}</span>
              <span className={styles.filterTxShort}>Filters</span>
              <ChevronDown size={15} className={`${styles.filterChev} ${showMore ? styles.filterChevOpen : ""}`} />
            </button>
          </div>

          {showMore && (
            <div className={styles.moreFilters}>
              <div>
                <div className={styles.label}>Source</div>
                <select className={styles.select} value={source} onChange={(e) => resetPage(setSource)(e.target.value)}>
                  <option value="">All sources</option>
                  {SOURCES.map((s) => <option key={s}>{s}</option>)}
                </select>
              </div>
              {multiCompany && (
                <div>
                  <div className={styles.label}>Company</div>
                  <select className={styles.select} value={company} onChange={(e) => resetPage(setCompany)(e.target.value)}>
                    <option value="">All companies</option>
                    {meta.companies.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
                  </select>
                </div>
              )}
              <div>
                <div className={styles.label}>Yacht</div>
                <select className={styles.select} value={yacht} onChange={(e) => resetPage(setYacht)(e.target.value)}>
                  <option value="">All yachts</option>
                  {(meta.yachts || []).filter((y) => !company || String(y.company) === String(company)).map((y) => <option key={y._id} value={y._id}>{y.name}</option>)}
                </select>
              </div>
              <div>
                <div className={styles.label}>Booking in</div>
                <select className={styles.select} value={bookingIn} onChange={(e) => resetPage(setBookingIn)(e.target.value)}>
                  <option value="">Any time</option>
                  <option value="0">Today</option>
                  {[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>In {n} day{n > 1 ? "s" : ""}</option>)}
                </select>
              </div>
              <div>
                <div className={styles.label}>Due date</div>
                <select className={styles.select} value={dueFilter} onChange={(e) => resetPage(setDueFilter)(e.target.value)}>
                  <option value="">Any</option>
                  <option value="overdue">Overdue</option>
                  <option value="today">Today</option>
                  <option value="tomorrow">Tomorrow</option>
                  <option value="week">Next 7 days</option>
                  <option value="none">No follow-up set</option>
                </select>
              </div>
              <div>
                <div className={styles.label}>Guests (pax)</div>
                <select className={styles.select} value={paxRange} onChange={(e) => resetPage(setPaxRange)(e.target.value)}>
                  <option value="">Any</option>
                  <option value="1-10">1 – 10</option>
                  <option value="11-20">11 – 20</option>
                  <option value="21-40">21 – 40</option>
                  <option value="41-">41 +</option>
                </select>
              </div>
              <div>
                <div className={styles.label}>Sort by</div>
                <select className={styles.select} value={sort} onChange={(e) => resetPage(setSort)(e.target.value)}>
                  <option value="smart">Earliest ride first (default)</option>
                  <option value="event">Nearest booking date</option>
                  <option value="due">Due date (soonest)</option>
                  <option value="pax">Guests (most first)</option>
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                </select>
              </div>
              <div style={{ alignSelf: "flex-end" }}>
                <button type="button" className={`${styles.btn} ${styles.btnGhost}`} onClick={clearAll}>Clear all filters</button>
              </div>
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
