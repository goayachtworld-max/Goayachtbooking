import React, { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { MessageCircle, Phone, Pencil, SlidersHorizontal, ChevronDown } from "lucide-react";
import BookingDatePicker from "../components/BookingDatePicker";
import styles from "../styles/Leads.module.css";
import { getLeadsAPI, getLeadMetaAPI } from "../services/operations/leadAPI";
import LeadForm from "../components/leads/LeadForm";
import LeadDetail from "../components/leads/LeadDetail";
import LeadSummary from "../components/leads/LeadSummary";
import {
  STATUS_META,
  STATUS_ORDER,
  OPEN_STATUSES,
  SOURCES,
  displayName,
  personName,
  paxText,
  budgetText,
  bookingText,
  dueInfo,
  waLink,
  followUpMessage,
  errorMessage,
} from "../components/leads/leadConstants";

const PAGE_SIZE = 15;


/* inline SVG icons — same family the Dashboard stat cards use */
const Icon = {
  People: () => (
    <svg width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
      <path d="M7 14s-1 0-1-1 1-4 5-4 5 3 5 4-1 1-1 1H7zm4-6a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />
      <path d="M5.216 14A2.238 2.238 0 0 1 5 13c0-1.355.68-2.75 1.936-3.72A6.325 6.325 0 0 0 5 9c-4 0-5 3-5 4s1 1 1 1h4.216z" />
      <path d="M4.5 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z" />
    </svg>
  ),
  Clock: () => (
    <svg width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
      <path d="M8 3.5a.5.5 0 0 0-1 0V9a.5.5 0 0 0 .252.434l3.5 2a.5.5 0 0 0 .496-.868L8 8.71V3.5z" />
      <path d="M8 16A8 8 0 1 0 8 0a8 8 0 0 0 0 16zm7-8A7 7 0 1 1 1 8a7 7 0 0 1 14 0z" />
    </svg>
  ),
  Alert: () => (
    <svg width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
      <path d="M8.982 1.566a1.13 1.13 0 0 0-1.96 0L.165 13.233c-.457.778.091 1.767.98 1.767h13.713c.889 0 1.438-.99.98-1.767L8.982 1.566zM8 5c.535 0 .954.462.9.995l-.35 3.507a.552.552 0 0 1-1.1 0L7.1 5.995A.905.905 0 0 1 8 5zm.002 6a1 1 0 1 1 0 2 1 1 0 0 1 0-2z" />
    </svg>
  ),
  Check: () => (
    <svg width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
      <path d="M16 8A8 8 0 1 1 0 8a8 8 0 0 1 16 0zm-3.97-3.03a.75.75 0 0 0-1.08.022L7.477 9.417 5.384 7.323a.75.75 0 0 0-1.06 1.06L6.97 11.03a.75.75 0 0 0 1.079-.02l3.992-4.99a.75.75 0 0 0-.01-1.05z" />
    </svg>
  ),
};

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

const DUE_CLASS = { over: styles.dueOver, today: styles.dueToday, soon: styles.dueSoon, none: styles.dueNone };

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
  const [staleOnly, setStaleOnly] = useState(false);
  const [sort, setSort] = useState("smart");
  const [createdFrom, setCreatedFrom] = useState("");
  const [createdTo, setCreatedTo] = useState("");
  const [eventFrom, setEventFrom] = useState("");
  const [eventTo, setEventTo] = useState("");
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
          stale: staleOnly ? "true" : undefined,
          sort: sort !== "smart" ? sort : undefined,
          createdFrom: createdFrom || undefined,
          createdTo: createdTo || undefined,
          eventFrom: eventFrom || undefined,
          eventTo: eventTo || undefined,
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
  }, [page, view, source, company, debouncedSearch, staleOnly, sort, createdFrom, createdTo, eventFrom, eventTo, token]);

  useEffect(() => { if (tab === "leads") load(); }, [load, tab]);

  const choose = (v) => {
    setView((cur) => (cur === v ? "" : v)); // tapping the active card/chip again shows everything
    setPage(1);
    if (params.get("due")) setParams({}, { replace: true });
  };
  const resetPage = (setter) => (v) => { setter(v); setPage(1); };

  const anyMoreFilter = createdFrom || createdTo || eventFrom || eventTo || staleOnly || sort !== "smart";

  const clearAll = () => {
    setView(""); setSource(""); setCompany(""); setSearch(""); setDebouncedSearch("");
    setStaleOnly(false); setSort("newest"); setCreatedFrom(""); setCreatedTo("");
    setEventFrom(""); setEventTo(""); setPage(1);
    if (params.get("due")) setParams({}, { replace: true });
  };

  const counts = data.counts || {};
  const openCount = OPEN_STATUSES.reduce((n, k) => n + (counts[k] || 0), 0);

  const cards = [
    { key: "open", label: "Open", title: "Open leads", value: openCount, accent: "#3b82f6", icon: <Icon.People /> },
    { key: "followups", label: "Follow-ups", title: "Open leads with a follow-up planned (today first)", value: data.followUpCount || 0, accent: "#f59e0b", icon: <Icon.Clock /> },
    { key: "overdue", label: "Overdue", title: "Overdue follow-ups", value: data.overdueCount, accent: "#ef4444", icon: <Icon.Alert /> },
    { key: "converted_today", label: "Converted today", title: "Leads converted today", value: data.convertedToday || 0, accent: "#10b981", icon: <Icon.Check /> },
  ];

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
                style={{ "--card-accent": c.accent }}
                onClick={() => choose(c.key)}
              >
                <span className={styles.statCardLeft}>
                  <span className={styles.statValue}>{c.value}</span>
                  <span className={styles.statLabel}>{c.label}</span>
                </span>
                <span className={styles.statIcon}>{c.icon}</span>
              </button>
            ))}
          </div>

          {(() => {
            // order: All, Due today, New, Contacted, Converted | Not interested, Completed
            const tabs = [["", "All"], ["due", "DueToday"], ...["new", "contacted", "converted", "lost", "completed"].map((k) => [k, STATUS_META[k].label])];
            const pick = (k) => { setView(k); setPage(1); if (params.get("due")) setParams({}, { replace: true }); };
            const btn = ([k, label]) => (
              <button key={k || "all"} type="button" className={`${styles.pill} ${view === k ? styles.pillActive : ""}`} onClick={() => pick(k)}>
                <span className={styles.pillTx}>{label}</span>
              </button>
            );
            const extraActive = tabs.slice(5).some(([k]) => k === view);
            return (
              <div className={`${styles.pills} ${pillsOpen || extraActive ? styles.pillsOpen : ""}`}>
                {tabs.slice(0, 5).map(btn)}
                {/* phones: the last 3 tabs sit behind this small arrow */}
                <button type="button" className={styles.pillMore} aria-label="More tabs" aria-expanded={pillsOpen || extraActive} onClick={() => setPillsOpen((v) => !v)}>
                  <ChevronDown size={16} />
                </button>
                <div className={styles.pillsExtra}>{tabs.slice(5).map(btn)}</div>
              </div>
            );
          })()}

          <div className={styles.searchRow}>
            <input
              className={`${styles.input} ${styles.searchInput}`}
              placeholder="Search name or number…"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            />
            <button
              type="button"
              className={`${styles.btn} ${styles.btnGhost} ${styles.filterBtn} ${showMore ? styles.filterBtnOn : ""}`}
              title={showMore ? "Hide filters" : "Filters"}
              aria-label={showMore ? "Hide filters" : "Filters"}
              aria-expanded={showMore}
              onClick={() => setShowMore((v) => !v)}
            >
              <span className={styles.filterIc}>
                <SlidersHorizontal size={20} />
                {(anyMoreFilter || source || company) && <i className={styles.filterDot} />}
              </span>
              <span className={styles.filterTx}>{showMore ? "Fewer filters" : `Filters${anyMoreFilter || source || company ? " •" : ""}`}</span>
              <span className={styles.filterTxShort}>Filters</span>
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
              <div><div className={styles.label}>Inquiry from</div><BookingDatePicker value={createdFrom} onChange={resetPage(setCreatedFrom)} placeholder="Any date" /></div>
              <div><div className={styles.label}>Inquiry to</div><BookingDatePicker value={createdTo} minDate={createdFrom || undefined} onChange={resetPage(setCreatedTo)} placeholder="Any date" /></div>
              <div><div className={styles.label}>Booking from</div><BookingDatePicker value={eventFrom} onChange={resetPage(setEventFrom)} placeholder="Any date" /></div>
              <div><div className={styles.label}>Booking to</div><BookingDatePicker value={eventTo} minDate={eventFrom || undefined} onChange={resetPage(setEventTo)} placeholder="Any date" /></div>
              <div>
                <div className={styles.label}>Sort</div>
                <select className={styles.select} value={sort} onChange={(e) => resetPage(setSort)(e.target.value)}>
                  <option value="smart">Earliest ride first (default)</option>
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                  <option value="event">Booking date (soonest)</option>
                </select>
              </div>
              <label className={styles.check} style={{ alignSelf: "flex-end", paddingBottom: 10 }}>
                <input type="checkbox" checked={staleOnly} onChange={(e) => resetPage(setStaleOnly)(e.target.checked)} />
                No contact for 2+ days
              </label>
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
              const due = dueInfo(l);
              const open = OPEN_STATUSES.includes(l.status);
              const budget = budgetText(l);
              const sub = [l.yachtPreferenceName || "Any yacht", paxText(l)].filter(Boolean).join(" · ");
              const assigneeId = String(l.assignedTo || l.createdBy || "");
              const assigneeName = assigneeId && assigneeId !== String(meta?.me?.id) ? personName(meta, assigneeId) : "";
              // "In 3 days" -> "Due in 3 days", "Tomorrow" -> "Due tomorrow"; overdue / today keep their wording
              const dueLabel = !due || due.tone === "none" ? "" : due.tone === "soon" ? `Due ${due.text.charAt(0).toLowerCase()}${due.text.slice(1)}` : due.text;
              const stop = (e) => e.stopPropagation();
              return (
                <div key={l._id} className={`${styles.leadRow} ${open ? "" : styles.leadRowDim}`} onClick={() => setDetailId(l._id)}>
                  {/* line 1: name · due   ...   status tag */}
                  <div className={styles.cardTop}>
                    <div className={styles.cardWho}>
                      <span className={styles.cardName}>{displayName(l)}</span>
                      {dueLabel && <span className={`${styles.dueText} ${DUE_CLASS[due.tone]}`}>{dueLabel}</span>}
                    </div>
                    <span className={styles.statusPill} style={{ background: sm.bg, color: sm.color, borderColor: sm.color + "55" }}>
                      <span className={styles.statusDot} />{sm.label}
                    </span>
                  </div>
                  {/* line 2: phone number */}
                  {l.phone && (
                    <div className={styles.cardPhoneLine}>
                      <a className={styles.cardPhone} href={`tel:${l.phone}`} onClick={stop}>{l.phone}</a>
                    </div>
                  )}
                  <div className={styles.leadYacht}>{sub}</div>
                  {budget && <div className={styles.cardLine}>{budget}</div>}
                  {l.preferredDate && <div className={styles.cardLine}><strong>{bookingText(l)}</strong></div>}
                  <div className={styles.cardFoot}>
                    <div className={styles.cardIcons}>
                      {open && (
                        <>
                          <a className={`${styles.iconBtn} ${styles.iconWa}`} href={waLink(l.phone, followUpMessage(l))} target="_blank" rel="noopener noreferrer" title="WhatsApp" aria-label="WhatsApp" onClick={stop}>
                            {/* <MessageCircle size={19} /> */}
                            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="Green" viewBox="0 0 16 16">
                            <path d="M13.601 2.326A7.85 7.85 0 0 0 7.994 0C3.627 0 .068 3.558.064 7.926c0 1.399.366 2.76 1.057 3.965L0 16l4.204-1.102a7.9 7.9 0 0 0 3.79.965h.004c4.368 0 7.926-3.558 7.93-7.93A7.9 7.9 0 0 0 13.6 2.326zM7.994 14.521a6.6 6.6 0 0 1-3.356-.92l-.24-.144-2.494.654.666-2.433-.156-.251a6.56 6.56 0 0 1-1.007-3.505c0-3.626 2.957-6.584 6.591-6.584a6.56 6.56 0 0 1 4.66 1.931 6.56 6.56 0 0 1 1.928 4.66c-.004 3.639-2.961 6.592-6.592 6.592m3.615-4.934c-.197-.099-1.17-.578-1.353-.646-.182-.065-.315-.099-.445.099-.133.197-.513.646-.627.775-.114.133-.232.148-.43.05-.197-.1-.836-.308-1.592-.985-.59-.525-.985-1.175-1.103-1.372-.114-.198-.011-.304.088-.403.087-.088.197-.232.296-.346.1-.114.133-.198.198-.33.065-.134.034-.248-.015-.347-.05-.099-.445-1.076-.612-1.47-.16-.389-.323-.335-.445-.34-.114-.007-.247-.007-.38-.007a.73.73 0 0 0-.529.247c-.182.198-.691.677-.691 1.654s.71 1.916.81 2.049c.098.133 1.394 2.132 3.383 2.992.47.205.84.326 1.129.418.475.152.904.129 1.246.08.38-.058 1.171-.48 1.338-.943.164-.464.164-.86.114-.943-.049-.084-.182-.133-.38-.232" />
                          </svg>
                          </a>
                          <a className={styles.iconBtn} href={`tel:${l.phone}`} title="Call" aria-label="Call" onClick={stop}>
                            <Phone size={18} />
                          </a>
                          <button type="button" className={styles.iconBtn} title="Edit" aria-label="Edit" onClick={(e) => { stop(e); setFormLead(l); }}>
                            <Pencil size={18} />
                          </button>
                        </>
                      )}
                    </div>
                    <div className={styles.cardRight}>
                      {assigneeName && <span className={styles.cardAssignee}>👤 {assigneeName}</span>}
                    </div>
                  </div>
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
          key={detailId}
          leadId={detailId}
          meta={meta}
          onClose={() => { setDetailId(null); if (params.get("lead")) setParams({}, { replace: true }); }}
          onChanged={load}
          onEdit={(l) => { setDetailId(null); setFormLead(l); }}
        />
      )}
    </div>
  );
}