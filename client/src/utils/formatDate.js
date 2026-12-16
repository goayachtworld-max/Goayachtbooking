const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Formats a booking date as DD-MMM-YYYY (e.g. "16-Dec-2026").
 */
export function formatBookingDate(d, fallback = "—") {
  if (!d) return fallback;
  let y, m, day;
  if (typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d)) {
    [y, m, day] = d.slice(0, 10).split("-");
  } else {
    const dt = new Date(d);
    if (Number.isNaN(dt.getTime())) return fallback || String(d);
    [y, m, day] = dt.toISOString().slice(0, 10).split("-");
  }
  const mon = MONTHS[Number(m) - 1];
  if (!mon) return fallback || String(d);
  return `${String(day).padStart(2, "0")}-${mon}-${y}`;
}
