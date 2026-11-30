import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import YachtSelect from "../YachtSelect";
import BookingDatePicker from "../BookingDatePicker";
import toast from "react-hot-toast";
import styles from "../../styles/Leads.module.css";
import {
  createLeadAPI,
  updateLeadAPI,
  checkLeadDuplicateAPI,
} from "../../services/operations/leadAPI";
import {
  SOURCES,
  OCCASIONS,
  STATUS_META,
  addDaysYmd,
  todayIST,
  followUpYmd,
  // formatYmd, // needed again when the flexible-dates UI is turned back on
  errorMessage,
} from "./leadConstants";

/* ───────────── time helpers ───────────── */
const toMin = (t) => {
  if (!t) return NaN;
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
const part = (t) => {
  const [h, m] = t.split(":").map(Number);
  return { txt: `${h % 12 || 12}:${String(m).padStart(2, "0")}`, ap: h >= 12 ? "pm" : "am" };
};
/** "14:00","16:00" -> "2:00 – 4:00 pm" ; "11:00","13:00" -> "11:00 am – 1:00 pm" */
const slotLabel = (start, end) => {
  const a = part(start);
  if (!end) return `${a.txt} ${a.ap}`;
  const b = part(end);
  return a.ap === b.ap ? `${a.txt} – ${b.txt} ${b.ap}` : `${a.txt} ${a.ap} – ${b.txt} ${b.ap}`;
};
const hourLabel = (h) => `${h % 12 || 12} ${h % 24 >= 12 ? "pm" : "am"}`;
const durationText = (mins) => {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h ? `${h} hr` : ""}${h && m ? " " : ""}${m ? `${m} min` : ""}`;
};

// Stock slots: 2-hour blocks from 6 am to midnight, plus two half-hour-offset evening slots
const START_HOUR = 6;
const END_HOUR = 24;
const STEP = 2;
const hh = (h) => `${String(h % 24).padStart(2, "0")}:00`;
const SLOTS = [];
for (let h = START_HOUR; h < END_HOUR; h += STEP) SLOTS.push({ start: hh(h), end: hh(h + STEP) });
SLOTS.push({ start: "15:30", end: "17:30" }, { start: "17:30", end: "19:30" });
SLOTS.sort((a, b) => a.start.localeCompare(b.start));

const MINUTES = ["00", "15", "30", "45"]; // custom times move in quarter hours
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function Stepper({ label, value, onChange, max = 500 }) {
  const n = Number(value) || 0;
  return (
    <div className={styles.stepCtl} aria-label={label}>
      <button type="button" aria-label={`Fewer ${label}`} disabled={n <= 0} onClick={() => onChange(String(Math.max(0, n - 1)))}>−</button>
      <div className={styles.stepMid}>
        <input type="number" min="0" max={max} inputMode="numeric" value={value} placeholder="0" onChange={(e) => onChange(e.target.value)} />
        <span>{label}</span>
      </div>
      <button type="button" aria-label={`More ${label}`} onClick={() => onChange(String(Math.min(max, n + 1)))}>+</button>
    </div>
  );
}

function Field({ label, span2, children }) {
  return (
    <div className={`${styles.fF} ${span2 ? styles.fSpan2 : ""}`}>
      <label className={styles.fLbl}>{label}</label>
      {children}
    </div>
  );
}

function Panel({ dot, title, children }) {
  return (
    <div className={styles.fPanel}>
      <div className={styles.fSh}><span className={styles.fDot} style={{ background: dot }} />{title}</div>
      {children}
    </div>
  );
}

/** Hour + quarter-hour pair:  [ 7 pm ] : [ 15 ]   (short lists — no long scrolling) */
function HourMin({ value, onChange, fromHour, toHour, allowEmpty, ariaLabel, invalid }) {
  const m = toMin(value);
  const hour = Number.isNaN(m) ? "" : Math.floor(m / 60);
  const min = Number.isNaN(m) ? "00" : String(m % 60).padStart(2, "0");
  const hours = [];
  for (let h = fromHour; h <= toHour; h++) hours.push(h);
  const cls = `${styles.fInp} ${styles.hmSel} ${invalid ? styles.fInpErr : ""}`;
  return (
    <div className={styles.hm}>
      <select className={cls} aria-label={`${ariaLabel} hour`} value={hour === "" ? "" : String(hour)} onChange={(e) => (e.target.value === "" ? onChange("") : onChange(`${String(Number(e.target.value) % 24).padStart(2, "0")}:${min}`))}>
        {allowEmpty && <option value="">—</option>}
        {!allowEmpty && hour === "" && <option value="">Hr</option>}
        {hours.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
      </select>
      <span className={styles.hmColon}>:</span>
      <select className={cls} aria-label={`${ariaLabel} minutes`} value={min} disabled={hour === ""} onChange={(e) => onChange(`${String(Number(hour) % 24).padStart(2, "0")}:${e.target.value}`)}>
        {MINUTES.map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
    </div>
  );
}

/** One row:  ‹  [ 2:00 – 4:00 pm ▾ ]  ›  — arrows step through the slots, "Custom time…" opens Start / End */
function SlotPicker({ start, end, onChange }) {
  const [customOn, setCustomOn] = useState(false);
  const idx = SLOTS.findIndex((x) => x.start === start && x.end === end);
  const isCustom = customOn || (!!start && idx === -1); // an older / custom time counts as custom

  const go = (d) => {
    const next = idx === -1 ? (d > 0 ? 0 : SLOTS.length - 1) : idx + d;
    if (next >= 0 && next < SLOTS.length) {
      setCustomOn(false);
      onChange(SLOTS[next].start, SLOTS[next].end);
    }
  };
  const pick = (v) => {
    if (v === "custom") {
      setCustomOn(true);
      if (idx === -1 && !start) onChange("16:00", "18:00"); // a sensible starting point to adjust
    } else {
      setCustomOn(false);
      const slot = SLOTS.find((x) => x.start === v);
      onChange(slot ? slot.start : "", slot ? slot.end : "");
    }
  };

  const sMin = toMin(start);
  const eMin = toMin(end);
  const bad = !!end && !!start && eMin <= sMin && eMin !== 0; // 00:00 = midnight, still valid
  const startHour = Number.isNaN(sMin) ? 6 : Math.floor(sMin / 60);
  const dur = !!end && !!start && !bad ? (eMin === 0 ? 1440 : eMin) - sMin : 0;

  return (
    <>
      <div className={styles.slotBar}>
        <button type="button" aria-label="Earlier slot" disabled={idx === 0} onClick={() => go(-1)}>‹</button>
        <label className={`${styles.slotMid} ${start ? styles.slotMidOn : ""}`}>
          <span aria-hidden="true">🕒</span>
          <select aria-label="Time slot" value={isCustom ? "custom" : start} onChange={(e) => pick(e.target.value)}>
            <option value="">Any time</option>
            {SLOTS.map((x) => (
              <option key={x.start} value={x.start}>{slotLabel(x.start, x.end)}</option>
            ))}
            <option value="custom">{isCustom && start ? `Custom · ${slotLabel(start, end)}` : "Custom time…"}</option>
          </select>
        </label>
        <button type="button" aria-label="Later slot" disabled={idx === SLOTS.length - 1} onClick={() => go(1)}>›</button>
      </div>

      {isCustom && (
        <div className={styles.customBox}>
          <div className={styles.fPair}>
            <div>
              <div className={styles.fLblSm}>Start</div>
              <HourMin
                ariaLabel="Start"
                value={start}
                fromHour={6}
                toHour={23}
                invalid={bad}
                onChange={(v) => {
                  // keep the end after the start when the start moves
                  const ns = toMin(v);
                  const keepEnd = end && !Number.isNaN(ns) && (toMin(end) > ns || toMin(end) === 0);
                  onChange(v, keepEnd ? end : "");
                }}
              />
            </div>
            <div>
              <div className={styles.fLblSm}>End</div>
              <HourMin
                ariaLabel="End"
                value={end}
                fromHour={startHour}
                toHour={Math.min(startHour + 8, 24)}
                allowEmpty
                invalid={bad}
                onChange={(v) => onChange(start, v)}
              />
            </div>
          </div>
          {bad ? (
            <div className={styles.fErrMsg}>⛔ End time must be after start time.</div>
          ) : (
            dur > 0 && <div className={styles.fHint}>Duration: {durationText(dur)}</div>
          )}
        </div>
      )}
    </>
  );
}

const blank = (companyId) => ({
  company: companyId || "",
  phone: "",
  customerName: "",
  adults: "",
  kids: "",
  budgetMin: "",
  budgetMax: "",
  occasion: "",
  occasionOther: "",
  requirements: "", // shown as "Note"
  // more details
  preferredDate: "",
  bookingTime: "",
  bookingEndTime: "",
  flexible: false,
  flexibleDays: "3",
  source: "", // none by default
  yachtPreference: "",
  packageInterest: "",
  altPhone: "",
  email: "",
  nextFollowUp: "",
});

const fromLead = (l) => ({
  company: l.company,
  phone: l.phone || "",
  customerName: l.customerName || "",
  adults: l.adults ? String(l.adults) : "",
  kids: l.kids ? String(l.kids) : "",
  budgetMin: typeof l.budgetMin === "number" ? String(l.budgetMin) : "",
  budgetMax: typeof l.budgetMax === "number" ? String(l.budgetMax) : "",
  occasion: l.occasion || "",
  occasionOther: l.occasionOther || "",
  requirements: l.requirements || "",
  preferredDate: l.preferredDate || "",
  bookingTime: l.bookingTime || "",
  bookingEndTime: l.bookingEndTime || "",
  flexible: !!l.flexible,
  flexibleDays: String(l.flexibleDays || 3),
  source: l.source || "",
  yachtPreference: l.yachtPreference || "",
  packageInterest: l.packageInterest || "",
  altPhone: l.altPhone || "",
  email: l.email || "",
  nextFollowUp: followUpYmd(l),
});

export default function LeadForm({ lead, meta, onClose, onSaved }) {
  const editing = !!lead;
  const companies = meta?.companies || [];
  const multiCompany = companies.length > 1;
  const token = localStorage.getItem("authToken");

  const startValues = () =>
    editing ? fromLead(lead) : blank(companies.length === 1 ? companies[0]._id : "");

  const [form, setForm] = useState(startValues);
  const initialFollowUp = useRef(editing ? followUpYmd(lead) : "");
  const followUpTouched = useRef(editing); // once the user sets/clears it, stop auto-filling
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [dupWarn, setDupWarn] = useState("");
  const [showMore, setShowMore] = useState(
    editing && !!(lead.altPhone || lead.email || lead.packageInterest || lead.occasion || lead.source)
  );
  const nameRef = useRef(null);

  useEffect(() => {
    // on phones the keyboard would cover the form, so only auto-focus on larger screens
    if (!editing && window.innerWidth >= 720) nameRef.current?.focus();
  }, [editing]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !saving && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  // keep the page behind the sheet from scrolling
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  const set = (k) => (e) => {
    const v = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [k]: v }));
  };

  const yachts = useMemo(() => {
    const all = meta?.yachts || [];
    const cid = editing ? lead.company : form.company;
    return cid ? all.filter((y) => String(y.company) === String(cid)) : all;
  }, [meta, form.company, editing, lead]);
  const yachtName = yachts.find((y) => String(y._id || y.id) === String(form.yachtPreference))?.name;

  const today = todayIST();

  // Default follow-up: the day before the booking date, or today if the booking is today/tomorrow
  const autoFollowUp = (bookingYmd) => {
    if (!bookingYmd) return "";
    const dayBefore = addDaysYmd(bookingYmd, -1);
    return dayBefore < today ? today : dayBefore;
  };
  const setBookingDate = (ymd) =>
    setForm((f) => ({
      ...f,
      preferredDate: ymd,
      nextFollowUp: followUpTouched.current ? f.nextFollowUp : autoFollowUp(ymd),
    }));
  const setFollowUp = (ymd) => {
    followUpTouched.current = true;
    setForm((f) => ({ ...f, nextFollowUp: ymd }));
  };
  const quickDates = useMemo(() => {
    const list = [
      { ymd: today, label: "Today" },
      { ymd: addDaysYmd(today, 1), label: "Tomorrow" },
    ];
    // the coming Saturday and Sunday
    for (let i = 2; i <= 8 && list.length < 4; i++) {
      const ymd = addDaysYmd(today, i);
      const d = DOW[new Date(`${ymd}T00:00:00Z`).getUTCDay()];
      if (d === "Sat" || d === "Sun") list.push({ ymd, label: d });
    }
    return list;
  }, [today]);

  // Flexible-dates UI is hidden for now (see git history to bring it back)

  const clear = () => {
    setForm(blank(companies.length === 1 ? companies[0]._id : form.company));
    setError("");
    setDupWarn("");
    initialFollowUp.current = "";
    followUpTouched.current = false;
    nameRef.current?.focus();
  };

  const checkDuplicate = async () => {
    setDupWarn("");
    if (form.phone.replace(/\D/g, "").length < 10) return;
    try {
      const res = await checkLeadDuplicateAPI(form.phone, editing ? lead._id : undefined, token);
      const m = res.data?.matches || [];
      if (m.length) {
        const first = m[0];
        setDupWarn(
          `You already have an open lead for this number: ${first.customerName || "no name"} (${STATUS_META[first.status]?.label || first.status}).` +
            (m.length > 1 ? ` +${m.length - 1} more.` : "")
        );
      }
    } catch {
      /* a failed check must never block saving */
    }
  };

  const numOr = (v, empty) => (v === "" ? empty : Number(v));

  const submit = async (e) => {
    e.preventDefault();
    setError("");

    if (!editing && multiCompany && !form.company) {
      setError("Please choose a company for this lead");
      return;
    }
    const sM = toMin(form.bookingTime);
    const eM = toMin(form.bookingEndTime);
    if (form.bookingTime && form.bookingEndTime && eM <= sM && eM !== 0) {
      setError("End time must be after the start time");
      return;
    }

    const payload = {
      phone: form.phone,
      customerName: form.customerName,
      adults: numOr(form.adults, 0),
      kids: numOr(form.kids, 0),
      budgetMin: numOr(form.budgetMin, null),
      budgetMax: numOr(form.budgetMax, null),
      occasion: form.occasion,
      occasionOther: form.occasion === "Other" ? form.occasionOther : "",
      requirements: form.requirements,
      preferredDate: form.preferredDate || null,
      bookingTime: form.bookingTime || null,
      bookingEndTime: form.bookingTime ? form.bookingEndTime || null : null,
      flexible: !!form.preferredDate && form.flexible,
      flexibleDays: form.preferredDate && form.flexible ? Number(form.flexibleDays) || 0 : 0,
      ...(form.source ? { source: form.source } : {}),
      yachtPreference: form.yachtPreference || null,
      packageInterest: form.packageInterest,
      altPhone: form.altPhone,
      email: form.email,
    };
    if (!editing && multiCompany) payload.company = form.company;
    // Re-sending an unchanged follow-up date would re-arm today's reminder, so only send changes
    if (editing ? form.nextFollowUp !== initialFollowUp.current : !!form.nextFollowUp) {
      payload.nextFollowUpAt = form.nextFollowUp || null;
    }

    setSaving(true);
    try {
      const res = editing
        ? await updateLeadAPI(lead._id, payload, token)
        : await createLeadAPI(payload, token);
      toast.success(editing ? "Lead updated" : "Lead saved");
      onSaved(res.data.lead);
    } catch (err) {
      setError(errorMessage(err, "Could not save the lead"));
    } finally {
      setSaving(false);
    }
  };

  const chip = (on) => `${styles.fChip} ${on ? styles.fChipOn : ""}`;
  const guests = (Number(form.adults) || 0) + (Number(form.kids) || 0);
  const summaryEmpty = !form.customerName && !form.preferredDate && !yachtName && !form.bookingTime && !guests;

  const sheet = (
    <div className={styles.overlay} role="dialog" aria-modal="true" onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}>
      <form className={`${styles.modal} ${styles.modalForm}`} onSubmit={submit}>
        <div className={styles.modalHead}>
          <h3 className={styles.modalTitle}>{editing ? "Edit Lead" : "Capture Lead"}</h3>
          <button type="button" className={styles.close} onClick={onClose} disabled={saving} aria-label="Close">×</button>
        </div>

        <div className={styles.modalBody}>
          {/* live summary — same dark bar as Create Booking */}
          {!summaryEmpty && (
            <div className={styles.fSum}>
              {form.customerName && <span className={styles.fPill}>👤 <b>{form.customerName}</b></span>}
              {form.preferredDate && <span className={styles.fPill}>📅 <b>{new Date(`${form.preferredDate}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</b></span>}
              {form.bookingTime && <span className={styles.fPill}>🕐 <b>{slotLabel(form.bookingTime, form.bookingEndTime)}</b></span>}
              {yachtName && <span className={styles.fPill}>⛵ <b>{yachtName}</b></span>}
              {guests > 0 && <span className={styles.fPill}>👥 <b>{guests} pax</b></span>}
            </div>
          )}

          <div className={styles.fRow1}>
            {/* ── Customer ── */}
            <Panel dot="#1d6fa4" title="Customer">
              {!editing && multiCompany && (
                <Field label="Company">
                  <select className={styles.fInp} value={form.company} onChange={(e) => setForm((f) => ({ ...f, company: e.target.value, yachtPreference: "" }))} required>
                    <option value="">Choose a company…</option>
                    {companies.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
                  </select>
                </Field>
              )}
              <Field label="Full Name">
                <input ref={nameRef} className={styles.fInp} value={form.customerName} onChange={set("customerName")} maxLength={100} placeholder="Customer name" autoComplete="off" />
              </Field>
              <Field label="Contact">
                <input className={styles.fInp} type="tel" inputMode="tel" value={form.phone} onChange={set("phone")} onBlur={checkDuplicate} placeholder="+91 00000 00000" required />
                {dupWarn && <div className={styles.fWarnMsg}>⚠ {dupWarn}</div>}
              </Field>
            </Panel>

            {/* ── Booking details ── */}
            <Panel dot="#c9a84c" title="Booking Details">
              <div className={styles.fG2}>
                <Field label="Date">
                  <BookingDatePicker
                    value={form.preferredDate}
                    minDate={editing ? undefined : today}
                    onChange={setBookingDate}
                    placeholder="Pick a date"
                  />
                  <div className={styles.fChips}>
                    {quickDates.map((d) => (
                      <button key={d.ymd} type="button" className={chip(form.preferredDate === d.ymd)} onClick={() => setBookingDate(d.ymd)}>{d.label}</button>
                    ))}
                  </div>
                </Field>

                <Field label="Time Slot">
                  <SlotPicker
                    start={form.bookingTime}
                    end={form.bookingEndTime}
                    onChange={(s2, e2) => setForm((f) => ({ ...f, bookingTime: s2, bookingEndTime: e2 }))}
                  />
                </Field>

                <Field label="Yacht (optional)" span2>
                  <YachtSelect
                    className={styles.fInp}
                    name="yachtPreference"
                    yachts={yachts}
                    value={form.yachtPreference}
                    placeholder="Any yacht — search or select"
                    onChange={(e) => setForm((f) => ({ ...f, yachtPreference: e.target.value }))}
                  />
                  {form.yachtPreference && (
                    <button type="button" className={styles.clearLink} onClick={() => setForm((f) => ({ ...f, yachtPreference: "" }))}>✕ Clear yacht</button>
                  )}
                </Field>

                <Field label="Guests" span2>
                  <div className={styles.fPair}>
                    <Stepper label="Adults" value={form.adults} onChange={(v) => setForm((f) => ({ ...f, adults: v }))} />
                    <Stepper label="Kids" value={form.kids} onChange={(v) => setForm((f) => ({ ...f, kids: v }))} />
                  </div>
                </Field>
              </div>
            </Panel>
          </div>

          {/* ── Budget, note, follow-up ── */}
          <div style={{ marginTop: 12 }}>
            <Panel dot="#10b981" title="Budget, Note & Follow-up">
              <div className={styles.fG2}>
                <Field label="Budget (₹)">
                  <div className={styles.fPair}>
                    <input className={styles.fInp} type="number" min="0" inputMode="numeric" aria-label="Budget from" value={form.budgetMin} onChange={set("budgetMin")} placeholder="From" />
                    <input className={styles.fInp} type="number" min="0" inputMode="numeric" aria-label="Budget up to" value={form.budgetMax} onChange={set("budgetMax")} placeholder="Up to" />
                  </div>
                </Field>
                <Field label="Note">
                  <textarea className={`${styles.fInp} ${styles.fTa}`} rows={2} value={form.requirements} onChange={set("requirements")} maxLength={1000} placeholder="Anything worth remembering" />
                </Field>
                <Field label="Follow-up (optional) · auto: day before booking" span2>
                  <div className={styles.fChips} style={{ marginTop: 0, marginBottom: 8 }}>
                    {[["Today", 0], ["Tomorrow", 1], ["3 days", 3], ["1 week", 7]].map(([label, d]) => (
                      <button key={label} type="button" className={chip(form.nextFollowUp === addDaysYmd(today, d))} onClick={() => setFollowUp(addDaysYmd(today, d))}>{label}</button>
                    ))}
                    {form.nextFollowUp && (
                      <button type="button" className={styles.fChip} onClick={() => setFollowUp("")}>None</button>
                    )}
                  </div>
                  <BookingDatePicker value={form.nextFollowUp} minDate={today} onChange={setFollowUp} placeholder="Pick follow-up date" />
                </Field>
              </div>
            </Panel>
          </div>

          {/* ── Everything else ── */}
          <div style={{ margin: "12px 0 0" }}>
            <button type="button" className={`${styles.fExtToggle} ${showMore ? styles.fExtOpen : ""}`} onClick={() => setShowMore((v) => !v)} aria-expanded={showMore}>
              {showMore ? "▲ Less" : "▼ More: occasion, source, package, contact…"}
            </button>
          </div>

          {showMore && (
            <div style={{ marginTop: 12 }}>
              <Panel dot="#8b5cf6" title="More Details">
                <div className={styles.fG2}>
                  <Field label="Occasion" span2>
                    <div className={styles.fChips} style={{ marginTop: 0 }}>
                      {OCCASIONS.map((o) => (
                        <button key={o} type="button" className={chip(form.occasion === o)} onClick={() => setForm((f) => ({ ...f, occasion: f.occasion === o ? "" : o }))}>{o}</button>
                      ))}
                    </div>
                    {form.occasion === "Other" && (
                      <input className={styles.fInp} style={{ marginTop: 8 }} value={form.occasionOther} onChange={set("occasionOther")} maxLength={100} placeholder="Describe the occasion" />
                    )}
                  </Field>
                  <Field label="Source" span2>
                    <div className={styles.fChips} style={{ marginTop: 0 }}>
                      {SOURCES.map((x) => (
                        <button key={x} type="button" className={chip(form.source === x)} onClick={() => setForm((f) => ({ ...f, source: f.source === x ? "" : x }))}>{x}</button>
                      ))}
                    </div>
                  </Field>
                  <Field label="Package" span2>
                    <input className={styles.fInp} value={form.packageInterest} onChange={set("packageInterest")} maxLength={200} placeholder="e.g. Birthday celebration" />
                  </Field>
                  <Field label="Alternate phone">
                    <input className={styles.fInp} type="tel" inputMode="tel" value={form.altPhone} onChange={set("altPhone")} placeholder="+91 00000 00000" />
                  </Field>
                  <Field label="Email">
                    <input className={styles.fInp} type="email" value={form.email} onChange={set("email")} placeholder="email@example.com" />
                  </Field>
                </div>
              </Panel>
            </div>
          )}

          {error && <div className={styles.fErrBanner}>⚠ {error}</div>}
        </div>

        <div className={styles.modalFoot}>
          {editing ? (
            <button type="button" className={`${styles.btn} ${styles.btnGhost}`} onClick={onClose} disabled={saving}>Cancel</button>
          ) : (
            <button type="button" className={`${styles.btn} ${styles.btnGhost}`} onClick={clear} disabled={saving}>Clear</button>
          )}
          <button type="submit" className={styles.fSubmit} disabled={saving}>
            {saving ? "Saving…" : editing ? "Save Changes" : "Save Lead"}
          </button>
        </div>
      </form>
    </div>
  );

  // Rendered on <body> so the app's navbar / bottom bar can never sit on top of it
  return createPortal(sheet, document.body);
}
