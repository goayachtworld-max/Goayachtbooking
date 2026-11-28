// utils/clipSlots.js
// A booking or lock keeps its EXACT times; a neighbouring slot that it only partly
// overlaps keeps the free remainder instead of being shown as fully booked.
// (Same rule the server applies when it saves a day's slot layout.)
//   slots   [{ start: "HH:MM", end: "HH:MM", ...extra }]
//   ranges  [{ start: "HH:MM", end: "HH:MM" }]   booked + locked ranges of the day
// Returns slots sorted by start. Nothing is changed when there are no ranges, or no
// base slots (a yacht without a time grid keeps showing nothing).
const toMin = (t = "00:00") => {
  const [h, m] = String(t).split(":").map(Number);
  return h * 60 + (m || 0);
};
const toHHMM = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export function clipSlotsAroundRanges(slots = [], ranges = []) {
  if (!slots.length || !ranges.length) return slots;

  const prot = [];
  const seen = new Set();
  for (const r of ranges) {
    const s = toMin(r.start);
    const e = toMin(r.end);
    if (!(e > s)) continue;
    const key = `${s}-${e}`;
    if (seen.has(key)) continue;
    seen.add(key);
    prot.push({ start: s, end: e });
  }
  if (!prot.length) return slots;

  const out = [];
  for (const slot of slots) {
    let pieces = [{ start: toMin(slot.start), end: toMin(slot.end), src: slot }];
    for (const p of prot) {
      const next = [];
      for (const piece of pieces) {
        if (!(piece.start < p.end && piece.end > p.start)) {
          next.push(piece);
          continue;
        }
        if (piece.start < p.start) next.push({ ...piece, end: p.start });
        if (piece.end > p.end) next.push({ ...piece, start: p.end });
      }
      pieces = next;
    }
    for (const piece of pieces) {
      // untouched slots keep all their original fields; clipped pieces get new times
      const same = piece.start === toMin(piece.src.start) && piece.end === toMin(piece.src.end);
      out.push(same ? piece.src : { ...piece.src, start: toHHMM(piece.start), end: toHHMM(piece.end) });
    }
  }
  for (const p of prot) out.push({ start: toHHMM(p.start), end: toHHMM(p.end) });

  out.sort((a, b) => toMin(a.start) - toMin(b.start) || toMin(a.end) - toMin(b.end));
  const unique = [];
  for (const s of out) {
    const last = unique[unique.length - 1];
    if (last && last.start === s.start && last.end === s.end) continue;
    unique.push(s);
  }
  return unique;
}