// utils/slotEditLimits.js
// Limits for the start / end time pickers in the slot popup (Calendar page).
// Only slots that are really taken (booked, pending, locked) limit the choices.
// A FREE neighbouring slot never does: saving trims it automatically (adjustSlots).
const toMin = (t = "00:00") => {
  const [h, m] = String(t).split(":").map(Number);
  return h * 60 + (m || 0);
};
const toHHMM = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export const BLOCKING_TYPES = ["booked", "pending", "locked"];

export function getEditLimits(daySlots = [], selectedSlot, sailStartMin = 0) {
  const baseStart = toMin(selectedSlot.start);
  const blockers = daySlots.filter(
    (s) => s.start !== selectedSlot.start && BLOCKING_TYPES.includes(s.type)
  );

  // first taken slot after this one: the end time cannot go past its start
  const nextBlocker =
    blockers
      .filter((s) => toMin(s.start) > baseStart)
      .sort((a, b) => toMin(a.start) - toMin(b.start))[0] || null;

  // last taken slot before this one: the start time cannot go before its end
  const minStartMin = blockers.reduce((acc, s) => {
    const end = toMin(s.end);
    return end <= baseStart ? Math.max(acc, end) : acc;
  }, sailStartMin);

  return {
    maxEndMin: nextBlocker ? toMin(nextBlocker.start) : 23 * 60 + 59,
    minStartMin,
    // pending bookings are shown as "booked" everywhere in the app
    blockerLabel: nextBlocker ? (nextBlocker.type === "pending" ? "booked" : nextBlocker.type) : "",
    hasNextBlocker: !!nextBlocker,
  };
}

// adjustSlots leaves a 1-minute gap next to the edited slot (e.g. a free slot that
// starts at 17:01). Close it so free slots start exactly where the edited slot ends.
export function closeOneMinuteGaps(slots, start, end) {
  const startMin = toMin(start);
  const endMin = toMin(end);
  return slots.map((s) => {
    if (s.start === start && s.end === end) return s;
    let a = s.start;
    let b = s.end;
    if (toMin(a) === endMin + 1) a = end;
    if (toMin(b) === startMin - 1) b = start;
    return a === s.start && b === s.end ? s : { ...s, start: a, end: b };
  });
}