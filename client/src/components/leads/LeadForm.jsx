import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { buildSlotsForYacht } from "../../utils/buildSlotsForYacht";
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
  formatYmd,
  formatTime12,
  errorMessage,
} from "./leadConstants";

// Used when no yacht is picked yet (or a yacht has no slot setup)
const TIME_PRESETS = [
  { time: "09:00", label: "Morning", icon: "🌅" },
  { time: "13:00", label: "Afternoon", icon: "☀️" },
  { time: "17:30", label: "Sunset", icon: "🌇" },
  { time: "19:30", label: "Evening", icon: "🌃" },
  { time: "21:30", label: "Night", icon: "🌙" },
];

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dowOf = (ymd) => DOW[new Date(`${ymd}T00:00:00Z`).getUTCDay()];

function Stepper({ label, value, onChange, max = 500 }) {
  const n = Number(value) || 0;
  return (
    <div className={styles.stepper}>
      <span className={styles.stepLabel}>{label}</span>
      <div className={styles.stepCtl}>
        <button type="button" aria-label={`Fewer ${label}`} disabled={n <= 0} onClick={() => onChange(String(Math.max(0, n - 1)))}>−</button>
        <input type="number" min="0" max={max} inputMode="numeric" value={value} placeholder="0" onChange={(e) => onChange(e.target.value)} />
        <button type="button" aria-label={`More ${label}`} onClick={() => onChange(String(Math.min(max, n + 1)))}>+</button>
      </div>
    </div>
  );
}

function Section({ icon, title, children }) {
  return (
    <section className={styles.fSection}>
      <h4 className={styles.fSectionTitle}><span aria-hidden="true">{icon}</span> {title}</h4>
      {children}
    </section>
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
  flexible: false,
  flexibleDays: "3",
  source: "WhatsApp",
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
  flexible: !!l.flexible,
  flexibleDays: String(l.flexibleDays || 3),
  source: l.source || "Other",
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
  const [showMore, setShowMore] = useState(
    editing && !!(lead.preferredDate || lead.altPhone || lead.email || lead.packageInterest || lead.yachtPreference)
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [dupWarn, setDupWarn] = useState("");
  const phoneRef = useRef(null);

  useEffect(() => {
    if (!editing) phoneRef.current?.focus();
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

  const selectedYacht = useMemo(
    () => yachts.find((y) => String(y._id) === String(form.yachtPreference)),
    [yachts, form.yachtPreference]
  );
  const slots = useMemo(() => (selectedYacht ? buildSlotsForYacht(selectedYacht) : []), [selectedYacht]);
  const slotValues = slots.map((x) => x.start);
  const customTime = !!form.bookingTime && !slotValues.includes(form.bookingTime) && !TIME_PRESETS.some((t) => t.time === form.bookingTime);
  const [showCustomTime, setShowCustomTime] = useState(false);

  const today = todayIST();
  const quickDates = useMemo(() => {
    const list = [
      { ymd: today, label: "Today" },
      { ymd: addDaysYmd(today, 1), label: "Tomorrow" },
    ];
    // the coming Saturday and Sunday (skip ones already shown)
    for (let i = 2; i <= 8 && list.length < 5; i++) {
      const ymd = addDaysYmd(today, i);
      const d = dowOf(ymd);
      if (d === "Sat" || d === "Sun") list.push({ ymd, label: d });
    }
    return list;
  }, [today]);

  const range = useMemo(() => {
    if (!form.preferredDate || !form.flexible) return "";
    const d = Math.max(0, Math.min(30, parseInt(form.flexibleDays, 10) || 0));
    if (!d) return "";
    return `${formatYmd(addDaysYmd(form.preferredDate, -d), false)} – ${formatYmd(addDaysYmd(form.preferredDate, d))}`;
  }, [form.preferredDate, form.flexible, form.flexibleDays]);

  const clear = () => {
    setForm(blank(companies.length === 1 ? companies[0]._id : form.company));
    setError("");
    setDupWarn("");
    initialFollowUp.current = "";
    phoneRef.current?.focus();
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
      flexible: !!form.preferredDate && form.flexible,
      flexibleDays: form.preferredDate && form.flexible ? Number(form.flexibleDays) || 0 : 0,
      source: form.source,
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

  const pill = (active) => `${styles.optPill} ${active ? styles.optPillOn : ""}`;

  const sheet = (
    <div className={styles.overlay} role="dialog" aria-modal="true" onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}>
      <form className={styles.modal} onSubmit={submit}>
        <div className={styles.modalHead}>
          <div>
            <h3 className={styles.modalTitle}>{editing ? "Edit lead" : "Capture lead"}</h3>
            <p className={styles.modalSub}>{editing ? "Update the details below" : "Takes under a minute"}</p>
          </div>
          <button type="button" className={styles.close} onClick={onClose} disabled={saving} aria-label="Close">×</button>
        </div>

        <div className={styles.modalBody}>
          {!editing && multiCompany && (
            <Section icon="🏢" title="Company">
              <div className={styles.pillWrap}>
                {companies.map((c) => (
                  <button key={c._id} type="button" className={pill(form.company === c._id)} onClick={() => setForm((f) => ({ ...f, company: c._id, yachtPreference: "" }))}>
                    {c.name}
                  </button>
                ))}
              </div>
            </Section>
          )}

          {/* ── 1. WHEN & WHICH YACHT ── */}
          <Section icon="⛵" title="Yacht">
            {yachts.length === 0 ? (
              <p className={styles.hint}>{multiCompany && !form.company ? "Choose a company to see its yachts" : "No yachts found"}</p>
            ) : (
              <div className={styles.pillWrap}>
                <button type="button" className={pill(!form.yachtPreference)} onClick={() => setForm((f) => ({ ...f, yachtPreference: "", bookingTime: "" }))}>
                  Any yacht
                </button>
                {yachts.map((y) => (
                  <button key={y._id} type="button" className={pill(form.yachtPreference === y._id)} onClick={() => setForm((f) => ({ ...f, yachtPreference: y._id, bookingTime: "" }))}>
                    {y.name}
                  </button>
                ))}
              </div>
            )}
          </Section>

          <Section icon="📅" title="Booking date">
            <div className={styles.pillWrap}>
              {quickDates.map((d) => (
                <button key={d.ymd} type="button" className={pill(form.preferredDate === d.ymd)} onClick={() => setForm((f) => ({ ...f, preferredDate: d.ymd }))}>
                  <strong>{d.label}</strong>
                  <small>{formatYmd(d.ymd, false)}</small>
                </button>
              ))}
            </div>
            <input
              className={styles.input}
              style={{ marginTop: 8 }}
              type="date"
              aria-label="Pick another date"
              min={editing ? undefined : today}
              value={form.preferredDate}
              onChange={set("preferredDate")}
            />
            {form.preferredDate && (
              <div className={styles.flexBox}>
                <label className={styles.check}>
                  <input type="checkbox" checked={form.flexible} onChange={set("flexible")} />
                  Dates are flexible
                </label>
                {form.flexible && (
                  <div className={styles.row} style={{ marginTop: 6, flexWrap: "wrap" }}>
                    <span>±</span>
                    <input className={styles.input} style={{ width: 80 }} type="number" min="1" max="30" value={form.flexibleDays} onChange={set("flexibleDays")} />
                    <span>days</span>
                    {range && <span className={styles.hint}>→ {range}</span>}
                  </div>
                )}
              </div>
            )}
          </Section>

          <Section icon="🕒" title="Booking time">
            {slots.length > 0 ? (
              <>
                <p className={styles.hint} style={{ margin: "0 0 8px" }}>{selectedYacht.name} slots — tap one</p>
                <div className={styles.slotGrid}>
                  {slots.map((sl) => (
                    <button key={sl.start} type="button" className={`${styles.slot} ${form.bookingTime === sl.start ? styles.slotOn : ""}`} onClick={() => setForm((f) => ({ ...f, bookingTime: f.bookingTime === sl.start ? "" : sl.start }))}>
                      <strong>{formatTime12(sl.start)}</strong>
                      <small>to {formatTime12(sl.end)}</small>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div className={styles.slotGrid}>
                {TIME_PRESETS.map((t) => (
                  <button key={t.time} type="button" className={`${styles.slot} ${form.bookingTime === t.time ? styles.slotOn : ""}`} onClick={() => setForm((f) => ({ ...f, bookingTime: f.bookingTime === t.time ? "" : t.time }))}>
                    <strong>{t.icon} {t.label}</strong>
                    <small>{formatTime12(t.time)}</small>
                  </button>
                ))}
              </div>
            )}
            <div className={styles.row} style={{ marginTop: 8, flexWrap: "wrap" }}>
              <button type="button" className={`${styles.btn} ${styles.btnGhost} ${styles.btnSmall}`} onClick={() => setShowCustomTime((v) => !v)}>
                {showCustomTime || customTime ? "Hide custom time" : "Other time"}
              </button>
              {form.bookingTime && (
                <button type="button" className={`${styles.btn} ${styles.btnGhost} ${styles.btnSmall}`} onClick={() => setForm((f) => ({ ...f, bookingTime: "" }))}>
                  Clear time
                </button>
              )}
              {form.bookingTime && <span className={styles.hint}>Selected: <strong>{formatTime12(form.bookingTime)}</strong></span>}
            </div>
            {(showCustomTime || customTime) && (
              <input className={styles.input} style={{ marginTop: 8, maxWidth: 200 }} type="time" aria-label="Custom time" value={form.bookingTime} onChange={set("bookingTime")} />
            )}
          </Section>

          {/* ── 2. WHO ── */}
          <Section icon="📞" title="Customer">
            <div className={styles.formGrid}>
              <div className={styles.field}>
                <label className={styles.label}>Phone number *</label>
                <input ref={phoneRef} className={styles.input} type="tel" inputMode="tel" value={form.phone} onChange={set("phone")} onBlur={checkDuplicate} placeholder="98765 43210" required />
              </div>
              <div className={styles.field}>
                <label className={styles.label}>Name</label>
                <input className={styles.input} value={form.customerName} onChange={set("customerName")} maxLength={100} placeholder="Optional" />
              </div>
              {dupWarn && <div className={`${styles.warnText} ${styles.span2}`}>{dupWarn}</div>}
            </div>
          </Section>

          <Section icon="👥" title="Guests">
            <div className={styles.stepRow}>
              <Stepper label="Adults" value={form.adults} onChange={(v) => setForm((f) => ({ ...f, adults: v }))} />
              <Stepper label="Kids" value={form.kids} onChange={(v) => setForm((f) => ({ ...f, kids: v }))} />
            </div>
          </Section>

          <Section icon="💰" title="Budget (₹)">
            <div className={styles.formGrid}>
              <input className={styles.input} type="number" min="0" inputMode="numeric" aria-label="Budget from" value={form.budgetMin} onChange={set("budgetMin")} placeholder="From" />
              <input className={styles.input} type="number" min="0" inputMode="numeric" aria-label="Budget up to" value={form.budgetMax} onChange={set("budgetMax")} placeholder="Up to" />
            </div>
          </Section>

          <Section icon="🎉" title="Occasion">
            <div className={styles.pillWrap}>
              {OCCASIONS.map((o) => (
                <button key={o} type="button" className={pill(form.occasion === o)} onClick={() => setForm((f) => ({ ...f, occasion: f.occasion === o ? "" : o }))}>
                  {o}
                </button>
              ))}
            </div>
            {form.occasion === "Other" && (
              <input className={styles.input} style={{ marginTop: 8 }} value={form.occasionOther} onChange={set("occasionOther")} maxLength={100} placeholder="Describe the occasion" />
            )}
          </Section>

          <Section icon="📝" title="Note">
            <textarea className={styles.textarea} style={{ minHeight: 70 }} value={form.requirements} onChange={set("requirements")} maxLength={1000} placeholder="Anything worth remembering" />
          </Section>

          <button type="button" className={styles.moreToggle} onClick={() => setShowMore((v) => !v)} aria-expanded={showMore}>
            {showMore ? "Hide extra details ▲" : "Source, follow-up & more ▼"}
          </button>

          {showMore && (
            <div className={styles.moreBox}>
              <Section icon="📣" title="Source">
                <div className={styles.pillWrap}>
                  {SOURCES.map((s2) => (
                    <button key={s2} type="button" className={pill(form.source === s2)} onClick={() => setForm((f) => ({ ...f, source: s2 }))}>{s2}</button>
                  ))}
                </div>
              </Section>

              <Section icon="⏰" title="Next follow-up">
                <div className={styles.pillWrap}>
                  {[["Tomorrow", 1], ["In 2 days", 2], ["In 3 days", 3], ["In 1 week", 7]].map(([label, d]) => (
                    <button key={label} type="button" className={pill(form.nextFollowUp === addDaysYmd(today, d))} onClick={() => setForm((f) => ({ ...f, nextFollowUp: addDaysYmd(today, d) }))}>
                      {label}
                    </button>
                  ))}
                  {form.nextFollowUp && (
                    <button type="button" className={pill(false)} onClick={() => setForm((f) => ({ ...f, nextFollowUp: "" }))}>No reminder</button>
                  )}
                </div>
                <input className={styles.input} style={{ marginTop: 8, maxWidth: 220 }} type="date" aria-label="Follow-up date" min={today} value={form.nextFollowUp} onChange={set("nextFollowUp")} />
              </Section>

              <Section icon="📦" title="Other details">
                <div className={styles.formGrid}>
                  <div className={`${styles.field} ${styles.span2}`}>
                    <label className={styles.label}>Package</label>
                    <input className={styles.input} value={form.packageInterest} onChange={set("packageInterest")} maxLength={200} placeholder="e.g. Birthday celebration" />
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label}>Alternate phone</label>
                    <input className={styles.input} type="tel" inputMode="tel" value={form.altPhone} onChange={set("altPhone")} />
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label}>Email</label>
                    <input className={styles.input} type="email" value={form.email} onChange={set("email")} />
                  </div>
                </div>
              </Section>
            </div>
          )}

          {error && <div className={styles.errorText} style={{ marginTop: 12 }}>{error}</div>}
        </div>

        <div className={styles.modalFoot}>
          {editing ? (
            <button type="button" className={`${styles.btn} ${styles.btnGhost}`} onClick={onClose} disabled={saving}>Cancel</button>
          ) : (
            <button type="button" className={`${styles.btn} ${styles.btnGhost}`} onClick={clear} disabled={saving}>Clear</button>
          )}
          <button type="submit" className={`${styles.btn} ${styles.btnPrimary} ${styles.btnWide}`} disabled={saving}>
            {saving ? "Saving…" : editing ? "Save changes" : "Save lead"}
          </button>
        </div>
      </form>
    </div>
  );

  // Rendered on <body> so the app's navbar / bottom bar can never sit on top of it
  return createPortal(sheet, document.body);
}
