import React, { useCallback, useEffect, useState } from "react";
import BookingDatePicker from "../BookingDatePicker";
import styles from "../../styles/Leads.module.css";
import { getLeadSummaryAPI } from "../../services/operations/leadAPI";
import { STATUS_META, STATUS_ORDER, inr, errorMessage } from "./leadConstants";

const Bar = ({ label, value, max }) => (
  <div className={styles.barRow}>
    <span>{label}</span>
    <div className={styles.barTrack}>
      <div className={styles.barFill} style={{ width: `${max ? Math.max(3, (value / max) * 100) : 0}%`, opacity: value ? 1 : 0.25 }} />
    </div>
    <strong>{value}</strong>
  </div>
);

export default function LeadSummary({ company, onShowDue }) {
  const token = localStorage.getItem("authToken");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await getLeadSummaryAPI(
        { company: company || undefined, from: from || undefined, to: to || undefined },
        token
      );
      setData(res.data.summary);
    } catch (err) {
      setError(errorMessage(err, "Could not load the summary"));
    } finally {
      setLoading(false);
    }
  }, [company, from, to, token]);

  useEffect(() => { load(); }, [load]);

  const s = data;
  const maxStatus = s ? Math.max(1, ...STATUS_ORDER.map((k) => s.statusCounts[k] || 0)) : 1;
  const maxLost = s ? Math.max(1, ...s.lostReasons.map((r) => r.count)) : 1;
  const maxAging = s ? Math.max(1, ...s.openAging.map((r) => r.count)) : 1;

  return (
    <div>
      <div className={styles.filterRow}>
        <div>
          <div className={styles.label}>Added from</div>
          <BookingDatePicker value={from} onChange={setFrom} placeholder="Any date" />
        </div>
        <div>
          <div className={styles.label}>Added to</div>
          <BookingDatePicker value={to} minDate={from || undefined} onChange={setTo} placeholder="Any date" />
        </div>
        {(from || to) && (
          <div style={{ alignSelf: "flex-end" }}>
            <button type="button" className={`${styles.btn} ${styles.btnGhost}`} onClick={() => { setFrom(""); setTo(""); }}>
              Clear dates
            </button>
          </div>
        )}
      </div>

      {error && <div className={styles.errorText}>{error}</div>}
      {loading && !s && <div className={styles.spinner} />}

      {s && (
        <>
          <div className={styles.statGrid}>
            <div className={styles.stat}><div className={styles.statValue}>{s.statusCounts.total}</div><div className={styles.statLabel}>Total leads</div></div>
            <div className={styles.stat}><div className={styles.statValue}>{s.conversionRate}%</div><div className={styles.statLabel}>Converted (of all leads)</div></div>
            <div className={styles.stat}><div className={styles.statValue}>{s.winRate}%</div><div className={styles.statLabel}>Converted vs not interested</div></div>
            <div className={styles.stat}>
              <div className={styles.statValue}>{s.avgFirstResponseHours === null ? "–" : `${s.avgFirstResponseHours} h`}</div>
              <div className={styles.statLabel}>Avg first response</div>
            </div>
            <div className={styles.stat}>
              <div className={styles.statValue}>{inr(s.openPipelineValue) || "₹0"}</div>
              <div className={styles.statLabel}>Open quotes ({s.openQuotedLeads})</div>
            </div>
            <div className={styles.stat} style={{ cursor: s.dueCount ? "pointer" : "default" }} onClick={() => s.dueCount && onShowDue?.()}>
              <div className={styles.statValue}>{s.dueCount}</div>
              <div className={styles.statLabel}>Follow-ups due</div>
            </div>
            <div className={styles.stat}><div className={styles.statValue}>{s.overdueCount}</div><div className={styles.statLabel}>Overdue</div></div>
            <div className={styles.stat}><div className={styles.statValue}>{s.staleCount}</div><div className={styles.statLabel}>No contact 2+ days</div></div>
          </div>

          <div className={styles.card2}>
            <h4 className={styles.sectionTitle}>By status</h4>
            {STATUS_ORDER.map((k) => <Bar key={k} label={STATUS_META[k].label} value={s.statusCounts[k] || 0} max={maxStatus} />)}
          </div>

          <div className={styles.card2}>
            <h4 className={styles.sectionTitle}>Why customers were not interested</h4>
            {s.lostReasons.length === 0 && <div className={styles.hint}>No “not interested” leads in this period.</div>}
            {s.lostReasons.map((r) => <Bar key={r.code} label={r.label} value={r.count} max={maxLost} />)}
          </div>

          <div className={styles.card2}>
            <h4 className={styles.sectionTitle}>Open leads by age</h4>
            {s.openAging.map((r) => <Bar key={r.label} label={r.label} value={r.count} max={maxAging} />)}
          </div>

          <div className={styles.card2} style={{ overflowX: "auto" }}>
            <h4 className={styles.sectionTitle}>Sources</h4>
            {s.bySource.length === 0 ? (
              <div className={styles.hint}>No leads yet.</div>
            ) : (
              <table className={styles.table}>
                <thead><tr><th>Source</th><th>Leads</th><th>Converted</th><th>Rate</th></tr></thead>
                <tbody>
                  {s.bySource.map((r) => (
                    <tr key={r.source}><td>{r.source}</td><td>{r.total}</td><td>{r.converted}</td><td>{r.rate}%</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  );
}
