import React, { useEffect, useState } from "react";
import { getBookingHistoryAPI } from "../services/operations/bookingAPI";

/* "Who did what" list for one booking, newest first. Rows only: the page puts it inside its own card. */
const ICON = { created: "🆕", status: "🔄", payment: "💳", rescheduled: "📅", details: "✏️", amounts: "💰", settled: "✅" };
const ROLE = { onsite: "staff", backdesk: "agent" };
const when = (d) => new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });

const CSS = `
  .bh-row { display: flex; gap: 10px; padding: 9px 0; border-top: 1px solid #f1f5f9; }
  .bh-row:first-child { border-top: 0; }
  .bh-ic { width: 28px; height: 28px; border-radius: 50%; background: #f1f5f9; display: flex; align-items: center; justify-content: center; font-size: 13px; flex-shrink: 0; }
  .bh-body { min-width: 0; }
  .bh-text { font-size: 13px; font-weight: 600; color: #0f172a; line-height: 1.35; word-break: break-word; }
  .bh-meta { font-size: 11px; color: #64748b; margin-top: 2px; }
  .bh-empty { font-size: 12.5px; color: #94a3b8; padding: 6px 0; }
`;

export default function BookingHistory({ bookingId }) {
  const [rows, setRows] = useState(null); // null = loading
  const [err, setErr] = useState("");

  useEffect(() => {
    let live = true;
    setRows(null);
    getBookingHistoryAPI(bookingId, localStorage.getItem("authToken"))
      .then((r) => live && setRows(r.history || []))
      .catch(() => live && (setErr("Could not load history"), setRows([])));
    return () => { live = false; };
  }, [bookingId]);

  return (
    <div>
      <style>{CSS}</style>
      {rows === null && <div className="bh-empty">Loading…</div>}
      {rows && rows.length === 0 && <div className="bh-empty">{err || "No recorded actions yet"}</div>}
      {rows && rows.map((h) => (
        <div className="bh-row" key={h._id}>
          <div className="bh-ic">{ICON[h.action] || "•"}</div>
          <div className="bh-body">
            <div className="bh-text">{h.text}</div>
            <div className="bh-meta">
              {h.byName || "Unknown"}{h.byType ? ` · ${ROLE[h.byType] || h.byType}` : ""} · {when(h.at)}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
