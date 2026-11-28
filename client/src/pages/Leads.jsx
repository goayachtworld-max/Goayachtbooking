import React, { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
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
  paxText,
  occasionText,
  budgetText,
  formatInquiry,
  bookingText,
  dueInfo,
  inr,
  latestQuotation,
  waLink,
  followUpMessage,
  errorMessage,
} from "../components/leads/leadConstants";

const PAGE_SIZE = 15;

// What each "view" asks the server for
const viewParams = (view) => {
  if (view === "open") return { status: "open" };
  if (view === "due") return { followUpDue: "true" };
  if (view === "overdue") return { overdue: "true" };
  if (view) return { status: view };
  return {};
};

const DUE_CLASS = { over: styles.dueOver, today: styles.dueToday, soon: styles.dueSoon, none: styles.dueNone };

export default function Leads() {
  const token = localStorage.getItem("authToken");
  const [params, setParams] = useSearchParams();

  const [tab, setTab] = useState("leads"); // leads | summary
  const [meta, setMeta] = useState({ companies: [], yachts: [] });

  // filters
  const [view, setView] = useState(params.get("due") === "1" ? "due" : "");
  const [source, setSource] = useState("");
  const [company, setCompany] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [staleOnly, setStaleOnly] = useState(false);
  const [sort, setSort] = useState("newest");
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
  const [detailId, setDetailId] = useState(null);

  const multiCompany = meta.companies.length > 1;
  const reqId = useRef(0);

  useEffect(() => {
    (async () => {
      try {
        const res = await getLeadMetaAPI(token);
        setMeta({ companies: res.data.companies || [], yachts: res.data.yachts || [] });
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
          sort: sort !== "newest" ? sort : undefined,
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

  const anyMoreFilter = createdFrom || createdTo || eventFrom || eventTo || staleOnly || sort !== "newest";

  const clearAll = () => {
    setView(""); setSource(""); setCompany(""); setSearch(""); setDebouncedSearch("");
    setStaleOnly(false); setSort("newest"); setCreatedFrom(""); setCreatedTo("");
    setEventFrom(""); setEventTo(""); setPage(1);
    if (params.get("due")) setParams({}, { replace: true });
  };

  const counts = data.counts || {};
  const openCount = OPEN_STATUSES.reduce((n, k) => n + (counts[k] || 0), 0);

  const cards = [
    { key: "open", label: "Open leads", value: openCount, icon: "👥" },
    { key: "due", label: "Follow-ups due", value: data.dueCount, icon: "⏰" },
    { key: "overdue", label: "Overdue", value: data.overdueCount, icon: "⚠️" },
    { key: "converted", label: "Converted", value: counts.converted || 0, icon: "✅" },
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
                className={`${styles.statCard} ${view === c.key ? styles.statCardActive : ""}`}
                onClick={() => choose(c.key)}
              >
                <span className={styles.statCardTop}>
                  <span className={styles.statCardLabel}>{c.label}</span>
                  <span aria-hidden="true">{c.icon}</span>
                </span>
                <span className={styles.statCardValue}>{c.value}</span>
              </button>
            ))}
          </div>

          <div className={styles.filterRow}>
            <input
              className={`${styles.input} ${styles.search}`}
              placeholder="Search name or number…"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            />
            <button type="button" className={`${styles.btn} ${styles.btnGhost}`} style={{ flex: "0 0 auto" }} onClick={() => setShowMore((v) => !v)}>
              {showMore ? "Fewer filters" : `Filters${anyMoreFilter || source || company ? " •" : ""}`}
            </button>
          </div>

          <div className={styles.pills}>
            {[["", "All", counts.all || 0], ["due", "Due today", data.dueCount], ...STATUS_ORDER.map((k) => [k, STATUS_META[k].label, counts[k] || 0])].map(([k, label, n]) => (
              <button
                key={k || "all"}
                type="button"
                className={`${styles.pill} ${view === k ? styles.pillActive : ""}`}
                onClick={() => { setView(k); setPage(1); if (params.get("due")) setParams({}, { replace: true }); }}
              >
                {label}<span className={styles.pillCount}>{n}</span>
              </button>
            ))}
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
              <div><div className={styles.label}>Inquiry from</div><input className={styles.input} type="date" value={createdFrom} onChange={(e) => resetPage(setCreatedFrom)(e.target.value)} /></div>
              <div><div className={styles.label}>Inquiry to</div><input className={styles.input} type="date" min={createdFrom || undefined} value={createdTo} onChange={(e) => resetPage(setCreatedTo)(e.target.value)} /></div>
              <div><div className={styles.label}>Booking from</div><input className={styles.input} type="date" value={eventFrom} onChange={(e) => resetPage(setEventFrom)(e.target.value)} /></div>
              <div><div className={styles.label}>Booking to</div><input className={styles.input} type="date" min={eventFrom || undefined} value={eventTo} onChange={(e) => resetPage(setEventTo)(e.target.value)} /></div>
              <div>
                <div className={styles.label}>Sort</div>
                <select className={styles.select} value={sort} onChange={(e) => resetPage(setSort)(e.target.value)}>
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

          <div className={styles.list} style={{ opacity: loading && data.leads.length ? 0.6 : 1 }}>
            {data.leads.map((l) => {
              const sm = STATUS_META[l.status] || STATUS_META.new;
              const quote = latestQuotation(l);
              const due = dueInfo(l);
              const open = OPEN_STATUSES.includes(l.status);
              const chips = [paxText(l), occasionText(l), budgetText(l)].filter(Boolean);
              return (
                <div key={l._id} className={styles.card} onClick={() => setDetailId(l._id)}>
                  <div className={styles.cardTop}>
                    <div>
                      <h3 className={styles.cardName}>{displayName(l)}</h3>
                      <a className={styles.cardPhone} href={`tel:${l.phone}`} onClick={(e) => e.stopPropagation()}>
                        {l.customerName ? l.phone : "No name saved"}
                      </a>
                    </div>
                    <span className={styles.badge} style={{ background: sm.bg, color: sm.color }}>● {sm.label}</span>
                  </div>

                  <div className={styles.dateGrid}>
                    <div>
                      <div className={styles.k}>Inquiry</div>
                      <div className={styles.dateVal}>{formatInquiry(l.createdAt)}</div>
                    </div>
                    <div>
                      <div className={styles.k}>Booking</div>
                      <div className={styles.dateVal}>{bookingText(l)}</div>
                    </div>
                  </div>

                  {(chips.length > 0 || quote) && (
                    <div className={styles.chips}>
                      {chips.map((c) => <span key={c} className={styles.chip}>{c}</span>)}
                      {quote && <span className={styles.chip}>Quoted {inr(quote.amount)}</span>}
                    </div>
                  )}

                  <div className={styles.meta}>
                    {due && <span className={`${styles.dueText} ${DUE_CLASS[due.tone]}`}>{due.text}</span>}
                    {due && " · "}
                    {l.source}
                    {l.isStale && " · No contact 2+ days"}
                  </div>

                  {open && (
                    <div className={styles.cardActions}>
                      <a
                        className={`${styles.btn} ${styles.btnGreen} ${styles.btnSmall}`}
                        style={{ textDecoration: "none" }}
                        href={waLink(l.phone, followUpMessage(l))}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                      >
                        WhatsApp
                      </a>
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnGhost} ${styles.btnSmall}`}
                        onClick={(e) => { e.stopPropagation(); setDetailId(l._id); }}
                      >
                        Open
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
          key={detailId}
          leadId={detailId}
          meta={meta}
          onClose={() => setDetailId(null)}
          onChanged={load}
          onEdit={(l) => { setDetailId(null); setFormLead(l); }}
        />
      )}
    </div>
  );
}
