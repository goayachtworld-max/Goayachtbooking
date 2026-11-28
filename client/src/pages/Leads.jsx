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
  SOURCES,
  dateText,
  occasionText,
  inr,
  latestQuotation,
  waLink,
  followUpMessage,
  followUpYmd,
  formatYmd,
  errorMessage,
} from "../components/leads/leadConstants";

const PAGE_SIZE = 15;

export default function Leads() {
  const token = localStorage.getItem("authToken");
  const [params, setParams] = useSearchParams();

  const [tab, setTab] = useState("leads"); // leads | summary
  const [meta, setMeta] = useState({ companies: [], yachts: [] });

  // filters
  const [status, setStatus] = useState("");
  const [source, setSource] = useState("");
  const [company, setCompany] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [dueOnly, setDueOnly] = useState(params.get("due") === "1");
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
          status: status || undefined,
          source: source || undefined,
          company: company || undefined,
          q: debouncedSearch || undefined,
          followUpDue: dueOnly ? "true" : undefined,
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
  }, [page, status, source, company, debouncedSearch, dueOnly, staleOnly, sort, createdFrom, createdTo, eventFrom, eventTo, token]);

  useEffect(() => { if (tab === "leads") load(); }, [load, tab]);

  // any filter change goes back to page 1
  const resetPage = (setter) => (v) => { setter(v); setPage(1); };

  const showDue = () => {
    setTab("leads");
    setStatus("");
    setDueOnly(true);
    setPage(1);
  };

  const clearDue = () => {
    setDueOnly(false);
    setPage(1);
    if (params.get("due")) setParams({}, { replace: true });
  };

  const anyMoreFilter = createdFrom || createdTo || eventFrom || eventTo || staleOnly || sort !== "newest";

  const clearAll = () => {
    setStatus(""); setSource(""); setCompany(""); setSearch(""); setDebouncedSearch("");
    setStaleOnly(false); setSort("newest"); setCreatedFrom(""); setCreatedTo("");
    setEventFrom(""); setEventTo(""); clearDue(); setPage(1);
  };

  const counts = data.counts || {};
  const pillCount = (k) => (k === "" ? counts.all : counts[k]) ?? 0;

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div>
          <h1 className={styles.h1}>Leads</h1>
          <p className={styles.sub}>Your inquiries, from first contact to booking</p>
        </div>
        <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => setFormLead(null)}>
          + New lead
        </button>
      </div>

      <div className={styles.tabs}>
        <button type="button" className={`${styles.tab} ${tab === "leads" ? styles.tabActive : ""}`} onClick={() => setTab("leads")}>Leads</button>
        <button type="button" className={`${styles.tab} ${tab === "summary" ? styles.tabActive : ""}`} onClick={() => setTab("summary")}>Summary</button>
      </div>

      {tab === "summary" && <LeadSummary company={company} onShowDue={showDue} />}

      {tab === "leads" && (
        <>
          {data.dueCount > 0 && (
            <div className={`${styles.banner} ${dueOnly ? styles.bannerActive : ""}`} onClick={dueOnly ? clearDue : showDue} role="button">
              <span>
                ⏰ {data.dueCount} follow-up{data.dueCount > 1 ? "s" : ""} due
                {data.overdueCount > 0 ? ` (${data.overdueCount} overdue)` : ""}
              </span>
              <span style={{ fontSize: "0.78rem" }}>{dueOnly ? "Show all" : "Show"}</span>
            </div>
          )}

          <div className={styles.pills}>
            {[["", "All"], ...STATUS_ORDER.map((k) => [k, STATUS_META[k].label])].map(([k, label]) => (
              <button
                key={k || "all"}
                type="button"
                className={`${styles.pill} ${status === k && !dueOnly ? styles.pillActive : ""}`}
                onClick={() => { setDueOnly(false); setStatus(k); setPage(1); }}
              >
                {label}<span className={styles.pillCount}>{pillCount(k)}</span>
              </button>
            ))}
          </div>

          <div className={styles.filterRow}>
            <input
              className={`${styles.input} ${styles.search}`}
              placeholder="Search name or phone…"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            />
            <select className={styles.select} value={source} onChange={(e) => resetPage(setSource)(e.target.value)}>
              <option value="">All sources</option>
              {SOURCES.map((s) => <option key={s}>{s}</option>)}
            </select>
            {multiCompany && (
              <select className={styles.select} value={company} onChange={(e) => resetPage(setCompany)(e.target.value)}>
                <option value="">All companies</option>
                {meta.companies.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
              </select>
            )}
            <button type="button" className={`${styles.btn} ${styles.btnGhost}`} style={{ flex: "0 0 auto" }} onClick={() => setShowMore((v) => !v)}>
              {showMore ? "Fewer filters" : `More filters${anyMoreFilter ? " •" : ""}`}
            </button>
          </div>

          {showMore && (
            <div className={styles.moreFilters}>
              <div><div className={styles.label}>Added from</div><input className={styles.input} type="date" value={createdFrom} onChange={(e) => resetPage(setCreatedFrom)(e.target.value)} /></div>
              <div><div className={styles.label}>Added to</div><input className={styles.input} type="date" min={createdFrom || undefined} value={createdTo} onChange={(e) => resetPage(setCreatedTo)(e.target.value)} /></div>
              <div><div className={styles.label}>Trip date from</div><input className={styles.input} type="date" value={eventFrom} onChange={(e) => resetPage(setEventFrom)(e.target.value)} /></div>
              <div><div className={styles.label}>Trip date to</div><input className={styles.input} type="date" min={eventFrom || undefined} value={eventTo} onChange={(e) => resetPage(setEventTo)(e.target.value)} /></div>
              <div>
                <div className={styles.label}>Sort</div>
                <select className={styles.select} value={sort} onChange={(e) => resetPage(setSort)(e.target.value)}>
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                  <option value="event">Trip date (soonest)</option>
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
              {counts.all ? "No leads match these filters." : "No leads yet. Add your first inquiry with “+ New lead”."}
            </div>
          )}

          <div className={styles.list} style={{ opacity: loading && data.leads.length ? 0.6 : 1 }}>
            {data.leads.map((l) => {
              const sm = STATUS_META[l.status];
              const quote = latestQuotation(l);
              const open = ["new", "contacted", "quotation_sent"].includes(l.status);
              return (
                <div key={l._id} className={styles.card} onClick={() => setDetailId(l._id)}>
                  <div className={styles.cardTop}>
                    <div>
                      <h3 className={styles.cardName}>{l.customerName}</h3>
                      <a className={styles.cardPhone} href={`tel:${l.phone}`} onClick={(e) => e.stopPropagation()}>{l.phone}</a>
                    </div>
                    <span className={styles.badge} style={{ background: sm.bg, color: sm.color }}>{sm.label}</span>
                  </div>
                  <div className={styles.chips}>
                    <span className={styles.chip}>👥 {l.pax} pax</span>
                    {occasionText(l) && <span className={styles.chip}>🎉 {occasionText(l)}</span>}
                    <span className={styles.chip}>📅 {dateText(l)}</span>
                    {l.yachtPreferenceName && <span className={styles.chip}>⛵ {l.yachtPreferenceName}</span>}
                    {quote && <span className={styles.chip}>💬 Quoted {inr(quote.amount)}</span>}
                    {l.isOverdue && <span className={`${styles.badge} ${styles.flagOver}`}>Overdue</span>}
                    {l.isDueToday && <span className={`${styles.badge} ${styles.flagDue}`}>Due today</span>}
                    {l.isStale && <span className={`${styles.badge} ${styles.flagStale}`}>No contact 2+ days</span>}
                  </div>
                  <div className={styles.meta}>
                    {l.source}
                    {open && l.nextFollowUpAt ? ` · follow-up ${formatYmd(followUpYmd(l), false)}` : ""}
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

          {data.pages > 1 && (
            <div className={styles.pager}>
              <button type="button" className={`${styles.btn} ${styles.btnGhost}`} disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>← Prev</button>
              <span className={styles.sub}>Page {page} of {data.pages} · {data.total} leads</span>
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
