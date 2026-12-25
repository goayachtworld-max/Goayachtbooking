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
  STATUS_META,
  addDaysYmd,
  todayIST,
  followUpYmd,
  formatYmd,
  LEAD_SLOTS,
  slotEndFor,
  errorMessage,
} from "./leadConstants";

/* ───────────── time helpers (same format as Create Booking) ───────────── */
const toMin = (t) => {
  if (!t) return NaN;
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
const minToHHMM = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const to12 = (t) => {
  if (!t) return "";
  const [h0, m] = t.split(":").map(Number);
  const h = h0 % 24;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
};
const endMinutes = (t) => (toMin(t) || 1440); // 00:00 as an end time means midnight

const SLOTS = LEAD_SLOTS; // stock slots (shared with the lead card)
const isStock = (s, e) => SLOTS.some((x) => x.start === s && x.end === e);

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

const blank = (companyId) => ({
  company: companyId || "",
  assignedTo: "",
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
  assignedTo: String(l.assignedTo?._id || l.assignedTo || l.createdBy?._id || l.createdBy || ""),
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
  bookingEndTime: l.bookingEndTime || slotEndFor(l.bookingTime) || "",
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
  const savingRef = useRef(false);
  const [error, setError] = useState("");
  const [dupWarn, setDupWarn] = useState("");
  const [bookingWarn, setBookingWarn] = useState("");
  const dupReqRef = useRef(0);
  const [showMore, setShowMore] = useState(
    editing && !!(lead.altPhone || lead.email)
  );
  const nameRef = useRef(null);

  // Custom time works like Create Booking: pick a slot, then optionally "✎ Edit" its start / end
  const [customOn, setCustomOn] = useState(
    editing && !!lead.bookingTime && !isStock(lead.bookingTime, lead.bookingEndTime || slotEndFor(lead.bookingTime))
  );
  const baseSlot = useRef({ start: editing ? lead.bookingTime || "" : "", end: editing ? lead.bookingEndTime || slotEndFor(lead.bookingTime) || "" : "" });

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
  const isAdmin = meta?.me?.type === "admin";
  const assignable = useMemo(() => {
    const cid = editing ? lead.company : form.company;
    return (meta?.people || []).filter(
      (p) => ["admin", "onsite"].includes(p.type) && (!cid || (p.company || []).map(String).includes(String(cid)))
    );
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
  // "10 Dec – 16 Dec" for a flexible booking date
  const flexRange = useMemo(() => {
    const n = Math.max(0, Math.min(30, Number(form.flexibleDays) || 0));
    if (!form.preferredDate || !form.flexible || !n) return "";
    return `${formatYmd(addDaysYmd(form.preferredDate, -n), false)} – ${formatYmd(addDaysYmd(form.preferredDate, n), false)}`;
  }, [form.preferredDate, form.flexible, form.flexibleDays]);

  const clear = () => {
    setForm(blank(companies.length === 1 ? companies[0]._id : form.company));
    setError("");
    setDupWarn("");
    setBookingWarn("");
    initialFollowUp.current = "";
    followUpTouched.current = false;
    setCustomOn(false);
    baseSlot.current = { start: "", end: "" };
    nameRef.current?.focus();
  };

  const checkDuplicate = async (phoneArg = form.phone) => {
    const digits = String(phoneArg || "").replace(/\D/g, "");
    if (digits.length < 10) {
      setDupWarn("");
      setBookingWarn("");
      return;
    }
    const mine = ++dupReqRef.current;
    try {
      const cid = editing ? lead.company : form.company;
      const res = await checkLeadDuplicateAPI(phoneArg, editing ? lead._id : undefined, token, cid);
      if (mine !== dupReqRef.current) return;

      const m = res.data?.matches || [];
      if (m.length) {
        const first = m[0];
        const statusLabel = STATUS_META[first.status]?.label || first.status;
        const ownerPart = first.assigneeName && !first.isOwn ? ` · Owner: ${first.assigneeName}` : "";
        setDupWarn(
          `Open lead already exists for this number: ${first.customerName || "no name"} (${statusLabel}${ownerPart})` +
            (m.length > 1 ? ` +${m.length - 1} more` : "") +
            "."
        );
      } else {
        setDupWarn("");
      }

      const b = res.data?.bookingMatches || [];
      if (b.length) {
        const first = b[0];
        const when = first.date ? formatYmd(first.date, false) : "";
        setBookingWarn(
          `Active booking already exists for this number: ${first.customerName || "Customer"}` +
            (first.yachtName ? ` · ${first.yachtName}` : "") +
            (when ? ` on ${when}` : "") +
            (first.status ? ` (${first.status})` : "") +
            (b.length > 1 ? ` +${b.length - 1} more` : "") +
            "."
        );
      } else {
        setBookingWarn("");
      }
    } catch {
      /* a failed check must never block saving */
    }
  };

  useEffect(() => {
    const digits = String(form.phone || "").replace(/\D/g, "");
    if (digits.length < 10) {
      setDupWarn("");
      setBookingWarn("");
      return;
    }
    const t = setTimeout(() => { checkDuplicate(form.phone); }, 350);
    return () => clearTimeout(t);
  }, [form.phone, form.company]);

  const numOr = (v, empty) => (v === "" ? empty : Number(v));

  const submit = async (e) => {
    e.preventDefault();
    if (savingRef.current) return;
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
    const origAssignee = editing
      ? String(lead.assignedTo?._id || lead.assignedTo || lead.createdBy?._id || lead.createdBy || "")
      : "";
    if (isAdmin && form.assignedTo && (!editing || form.assignedTo !== origAssignee)) {
      payload.assignedTo = form.assignedTo;
    }
    // Re-sending an unchanged follow-up date would re-arm today's reminder, so only send changes
    if (editing ? form.nextFollowUp !== initialFollowUp.current : !!form.nextFollowUp) {
      payload.nextFollowUpAt = form.nextFollowUp || null;
    }

    savingRef.current = true;
    setSaving(true);
    try {
      const res = editing
        ? await updateLeadAPI(lead._id, payload, token)
        : await createLeadAPI(payload, token);
      toast.success(editing ? "Lead updated" : "Lead saved");
      onSaved(res.data.lead);
    } catch (err) {
      savingRef.current = false;
      setError(errorMessage(err, "Could not save the lead"));
    } finally {
      setSaving(false);
    }
  };

  // ── time slot / custom time ──
  const slotValue = isStock(form.bookingTime, form.bookingEndTime) ? form.bookingTime : form.bookingTime ? "__custom" : "";
  const pickSlot = (v) => {
    const slot = SLOTS.find((x) => x.start === v);
    baseSlot.current = { start: slot ? slot.start : "", end: slot ? slot.end : "" };
    setCustomOn(false);
    setForm((f) => ({ ...f, bookingTime: slot ? slot.start : "", bookingEndTime: slot ? slot.end : "" }));
  };
  const toggleCustom = () => {
    if (customOn) {
      // cancel: back to the slot that was selected
      const { start, end } = baseSlot.current;
      setForm((f) => ({ ...f, bookingTime: start, bookingEndTime: end }));
      setCustomOn(false);
    } else {
      if (isStock(form.bookingTime, form.bookingEndTime)) baseSlot.current = { start: form.bookingTime, end: form.bookingEndTime };
      setCustomOn(true);
    }
  };

  const curStart = toMin(form.bookingTime);
  const curEnd = form.bookingEndTime ? endMinutes(form.bookingEndTime) : NaN;
  const invalidTime = !Number.isNaN(curStart) && !Number.isNaN(curEnd) && curEnd <= curStart;
  // options sit around the selected slot (like Create Booking): short lists, no scrolling
  const baseS = toMin(baseSlot.current.start);
  const baseE = baseSlot.current.end ? endMinutes(baseSlot.current.end) : baseS + 120;
  const withCurrent = (list, cur) => [...new Set(Number.isNaN(cur) ? list : [...list, cur])].sort((x, y) => x - y);
  const startOpts = Number.isNaN(baseS)
    ? []
    : withCurrent([-60, -30, 0, 30, 60, 90].map((d) => baseS + d).filter((m) => m >= 0 && m < 1440), curStart);
  const endOpts = Number.isNaN(baseS)
    ? []
    : withCurrent([-60, -30, 0, 30, 60, 90, 120, 150, 180].map((d) => baseE + d).filter((m) => m > 0 && m <= 1440), curEnd);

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
              {form.bookingTime && <span className={styles.fPill}>🕐 <b>{to12(form.bookingTime)}{form.bookingEndTime ? `–${to12(form.bookingEndTime)}` : ""}</b></span>}
              {yachtName && <span className={styles.fPill}>⛵ <b>{yachtName}</b></span>}
              {guests > 0 && <span className={styles.fPill}>👥 <b>{guests} pax</b></span>}
            </div>
          )}

          <div className={styles.fRow1}>
            {/* ── Customer ── */}
            <Panel dot="#1d6fa4" title="Customer">
              {!editing && multiCompany && (
                <Field label="Company">
                  <select className={styles.fInp} value={form.company} onChange={(e) => setForm((f) => ({ ...f, company: e.target.value, yachtPreference: "", assignedTo: "" }))} required>
                    <option value="">Choose a company…</option>
                    {companies.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
                  </select>
                </Field>
              )}
              <Field label="Full Name">
                <input ref={nameRef} className={styles.fInp} value={form.customerName} onChange={set("customerName")} maxLength={100} placeholder="Customer name" autoComplete="off" />
              </Field>
              <Field label="Contact">
                <input className={styles.fInp} type="tel" inputMode="tel" value={form.phone} onChange={set("phone")} onBlur={() => checkDuplicate(form.phone)} placeholder="+91 00000 00000" required />
                {dupWarn && <div className={styles.fWarnMsg}>⚠ {dupWarn}</div>}
                {bookingWarn && <div className={styles.fWarnMsg}>⚠ {bookingWarn}</div>}
              </Field>
              {isAdmin && (assignable.length > 0 || (editing && form.assignedTo)) && (() => {
                const hasSelected = assignable.some((p) => String(p._id) === String(form.assignedTo));
                const assignOptions =
                  editing && form.assignedTo && !hasSelected
                    ? [
                        {
                          _id: form.assignedTo,
                          name:
                            (meta?.people || []).find((p) => String(p._id) === String(form.assignedTo))?.name ||
                            "Current assignee",
                        },
                        ...assignable,
                      ]
                    : assignable;
                return (
                  <Field label="Assign to">
                    <select className={styles.fInp} value={form.assignedTo} onChange={set("assignedTo")}>
                      {!editing && <option value="">Myself (default)</option>}
                      {assignOptions.map((p) => (
                        <option key={p._id} value={p._id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                );
              })()}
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
                  {form.preferredDate && (
                    <div className={styles.flexLine}>
                      <label className={styles.fCheck}>
                        <input type="checkbox" checked={form.flexible} onChange={set("flexible")} /> Flexible dates
                      </label>
                      {form.flexible && (
                        <>
                          <span>±</span>
                          <input
                            className={`${styles.fInp} ${styles.fTiny}`}
                            type="number"
                            min="1"
                            max="30"
                            inputMode="numeric"
                            aria-label="Flexible days"
                            value={form.flexibleDays}
                            onChange={set("flexibleDays")}
                          />
                          <span>days</span>
                          {flexRange && <span className={styles.fHint} style={{ margin: 0 }}>{flexRange}</span>}
                        </>
                      )}
                    </div>
                  )}
                </Field>

                <Field label={<>Time Slot{customOn && <span className={styles.fNote}> overridden by custom</span>}</>}>
                  <select
                    className={styles.fInp}
                    value={slotValue}
                    onChange={(e) => pickSlot(e.target.value)}
                    disabled={customOn}
                    style={{ opacity: customOn ? 0.4 : 1, cursor: customOn ? "not-allowed" : "pointer" }}
                  >
                    <option value="">— Any time —</option>
                    {SLOTS.map((x) => (
                      <option key={x.start} value={x.start}>{to12(x.start)} – {to12(x.end)}</option>
                    ))}
                    {slotValue === "__custom" && (
                      <option value="__custom" disabled>Custom · {to12(form.bookingTime)}{form.bookingEndTime ? ` – ${to12(form.bookingEndTime)}` : ""}</option>
                    )}
                  </select>
                </Field>

                {/* custom time — same Start / End override as Create Booking */}
                {form.bookingTime && (
                  <div className={`${styles.fF} ${styles.fSpan2}`}>
                    <div className={styles.fCustomHead}>
                      <label className={styles.fLbl} style={{ margin: 0 }}>
                        Custom Time <span className={styles.fNote}>opt. — override selected slot</span>
                      </label>
                      <button type="button" className={`${styles.fEditBtn} ${customOn ? styles.fEditBtnOn : ""}`} onClick={toggleCustom}>
                        {customOn ? "✕ Cancel" : "✎ Edit"}
                      </button>
                    </div>
                    {customOn && (
                      <div className={styles.fPair} style={{ gap: 10 }}>
                        <div>
                          <label className={`${styles.fLblSm} ${invalidTime ? styles.fLblErr : ""}`}>Start Time</label>
                          <select
                            className={`${styles.fInp} ${invalidTime ? styles.fInpErr : ""}`}
                            value={Number.isNaN(curStart) ? "" : minToHHMM(curStart)}
                            onChange={(e) => setForm((f) => ({ ...f, bookingTime: e.target.value }))}
                          >
                            {startOpts.map((m) => <option key={m} value={minToHHMM(m)}>{to12(minToHHMM(m))}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className={`${styles.fLblSm} ${invalidTime ? styles.fLblErr : ""}`}>End Time</label>
                          <select
                            className={`${styles.fInp} ${invalidTime ? styles.fInpErr : ""}`}
                            value={form.bookingEndTime || ""}
                            onChange={(e) => setForm((f) => ({ ...f, bookingEndTime: e.target.value }))}
                          >
                            {!form.bookingEndTime && <option value="">—</option>}
                            {endOpts.map((m) => <option key={m} value={minToHHMM(m)} disabled={m <= curStart}>{to12(minToHHMM(m))}</option>)}
                          </select>
                        </div>
                        {invalidTime && <div className={`${styles.fErrMsg} ${styles.fSpan2}`} style={{ gridColumn: "span 2" }}>⛔ End time must be after start time.</div>}
                      </div>
                    )}
                  </div>
                )}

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
              {showMore ? "▲ Less" : "▼ More: alternate phone, email"}
            </button>
          </div>

          {showMore && (
            <div style={{ marginTop: 12 }}>
              <Panel dot="#8b5cf6" title="Contact Details">
                <div className={styles.fG2}>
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