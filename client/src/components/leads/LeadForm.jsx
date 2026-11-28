import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import YachtSelect from "../YachtSelect";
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

// Fixed 2-hour slots, 6 am to midnight (change START_HOUR / END_HOUR / STEP to adjust)
const START_HOUR = 6;
const END_HOUR = 24;
const STEP = 2;
const hh = (h) => `${String(h % 24).padStart(2, "0")}:00`;
const SLOTS = [];
for (let h = START_HOUR; h < END_HOUR; h += STEP) SLOTS.push({ start: hh(h), end: hh(h + STEP) });

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dowOf = (ymd) => DOW[new Date(`${ymd}T00:00:00Z`).getUTCDay()];

/** "14:00","16:00" -> "2:00 – 4:00 pm" ; "11:00","13:00" -> "11:00 am – 1:00 pm" */
const part = (t) => {
  const [h, m] = t.split(":").map(Number);
  return { txt: `${h % 12 || 12}:${String(m).padStart(2, "0")}`, ap: h >= 12 ? "pm" : "am" };
};
const slotLabel = (start, end) => {
  const a = part(start);
  if (!end) return `${a.txt} ${a.ap}`;
  const b = part(end);
  return a.ap === b.ap ? `${a.txt} – ${b.txt} ${b.ap}` : `${a.txt} ${a.ap} – ${b.txt} ${b.ap}`;
};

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

function Row({ label, children }) {
  return (
    <div className={styles.cRow}>
      <div className={styles.cLabel}>{label}</div>
      {children}
    </div>
  );
}

/** One compact row:  ‹  [ 2:00 – 4:00 pm ▾ ]  ›  with a "Custom time" option that shows a time box */
function SlotPicker({ value, onChange }) {
  const [customOn, setCustomOn] = useState(false);
  const idx = SLOTS.findIndex((x) => x.start === value);
  const isCustom = customOn || (!!value && idx === -1); // an older / custom time counts as custom
  const go = (d) => {
    const next = idx === -1 ? (d > 0 ? 0 : SLOTS.length - 1) : idx + d;
    if (next >= 0 && next < SLOTS.length) {
      setCustomOn(false);
      onChange(SLOTS[next].start);
    }
  };
  const pick = (v) => {
    if (v === "custom") {
      setCustomOn(true);
      if (idx !== -1) onChange(""); // a stock slot no longer applies
    } else {
      setCustomOn(false);
      onChange(v);
    }
  };
  return (
    <>
      <div className={styles.slotBar}>
        <button type="button" aria-label="Earlier slot" disabled={idx === 0} onClick={() => go(-1)}>‹</button>
        <label className={`${styles.slotMid} ${value ? styles.slotMidOn : ""}`}>
          <span aria-hidden="true">🕒</span>
          <select aria-label="Time slot" value={isCustom ? "custom" : value} onChange={(e) => pick(e.target.value)}>
            <option value="">Any time</option>
            {SLOTS.map((x) => (
              <option key={x.start} value={x.start}>{slotLabel(x.start, x.end)}</option>
            ))}
            <option value="custom">{isCustom && value ? `Custom · ${slotLabel(value, "")}` : "Custom time…"}</option>
          </select>
        </label>
        <button type="button" aria-label="Later slot" disabled={idx === SLOTS.length - 1} onClick={() => go(1)}>›</button>
      </div>
      {isCustom && (
        <div className={styles.flexLine} style={{ marginTop: 6 }}>
          <span>Start time</span>
          <input className={`${styles.input} ${styles.dateIn}`} type="time" aria-label="Custom start time" value={value} onChange={(e) => onChange(e.target.value)} />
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
  const [showMore, setShowMore] = useState(
    editing && !!(lead.preferredDate || lead.altPhone || lead.email || lead.packageInterest || lead.yachtPreference)
  );
  const followUpTouched = useRef(editing); // once the user sets/clears it, stop auto-filling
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
    // the coming Saturday and Sunday (skip ones already shown)
    for (let i = 2; i <= 8 && list.length < 5; i++) {
      const ymd = addDaysYmd(today, i);
      const d = dowOf(ymd);
      if (d === "Sat" || d === "Sun") list.push({ ymd, label: d });
    }
    return list;
  }, [today]);

  // Flexible-dates range text — hidden together with the flexible UI for now
  /*
  const range = useMemo(() => {
    if (!form.preferredDate || !form.flexible) return "";
    const d = Math.max(0, Math.min(30, parseInt(form.flexibleDays, 10) || 0));
    if (!d) return "";
    return `${formatYmd(addDaysYmd(form.preferredDate, -d), false)} – ${formatYmd(addDaysYmd(form.preferredDate, d))}`;
  }, [form.preferredDate, form.flexible, form.flexibleDays]);

  */

  const clear = () => {
    setForm(blank(companies.length === 1 ? companies[0]._id : form.company));
    setError("");
    setDupWarn("");
    initialFollowUp.current = "";
    followUpTouched.current = false;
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

  const sheet = (
    <div className={styles.overlay} role="dialog" aria-modal="true" onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}>
      <form className={styles.modal} onSubmit={submit}>
        <div className={styles.modalHead}>
          <h3 className={styles.modalTitle}>{editing ? "Edit lead" : "Capture lead"}</h3>
          <button type="button" className={styles.close} onClick={onClose} disabled={saving} aria-label="Close">×</button>
        </div>

        <div className={styles.modalBody}>
          {!editing && multiCompany && (
            <Row label="Company">
              <select className={styles.select} value={form.company} onChange={(e) => setForm((f) => ({ ...f, company: e.target.value, yachtPreference: "", bookingTime: "" }))} required>
                <option value="">Choose a company…</option>
                {companies.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
              </select>
            </Row>
          )}

          {/* 1. Name (+ phone, which is required) */}
          <Row label="Name & phone">
            <div className={styles.twoCol}>
              <input className={styles.input} value={form.customerName} onChange={set("customerName")} maxLength={100} placeholder="Name" autoComplete="off" />
              <input ref={phoneRef} className={styles.input} type="tel" inputMode="tel" value={form.phone} onChange={set("phone")} onBlur={checkDuplicate} placeholder="Phone *" required />
            </div>
            {dupWarn && <div className={styles.warnText} style={{ marginTop: 6 }}>{dupWarn}</div>}
          </Row>

          {/* 2. Date */}
          <Row label="Date">
            <div className={styles.chipLine}>
              {quickDates.map((d) => (
                <button key={d.ymd} type="button" className={`${styles.mini} ${form.preferredDate === d.ymd ? styles.miniOn : ""}`} onClick={() => setBookingDate(d.ymd)}>
                  {d.label}
                </button>
              ))}
              <input
                className={`${styles.input} ${styles.dateIn}`}
                type="date"
                aria-label="Pick a date"
                min={editing ? undefined : today}
                value={form.preferredDate}
                onChange={(e) => setBookingDate(e.target.value)}
              />
            </div>
            {/* Flexible dates — hidden for now
            {form.preferredDate && (
              <div className={styles.flexLine}>
                <label className={styles.check}>
                  <input type="checkbox" checked={form.flexible} onChange={set("flexible")} /> Flexible
                </label>
                {form.flexible && (
                  <>
                    <span>±</span>
                    <input className={`${styles.input} ${styles.tinyIn}`} type="number" min="1" max="30" value={form.flexibleDays} onChange={set("flexibleDays")} />
                    <span>days</span>
                    {range && <span className={styles.hint}>{range}</span>}
                  </>
                )}
              </div>
            )}
            */}
          </Row>

          {/* 3. Time, as slots */}
          <Row label="Time slot">
            <SlotPicker value={form.bookingTime} onChange={(v) => setForm((f) => ({ ...f, bookingTime: v }))} />
          </Row>

          {/* 4. Yacht */}
          <Row label="Yacht (optional)">
            <YachtSelect
              className={styles.input}
              name="yachtPreference"
              yachts={yachts}
              value={form.yachtPreference}
              placeholder="Any yacht — tap to search or select"
              onChange={(e) => setForm((f) => ({ ...f, yachtPreference: e.target.value }))}
            />
            {form.yachtPreference && (
              <button type="button" className={styles.clearLink} onClick={() => setForm((f) => ({ ...f, yachtPreference: "" }))}>
                ✕ Clear yacht
              </button>
            )}
          </Row>

          {/* 5. Guests */}
          <Row label="Guests">
            <div className={styles.twoCol}>
              <Stepper label="Adults" value={form.adults} onChange={(v) => setForm((f) => ({ ...f, adults: v }))} />
              <Stepper label="Kids" value={form.kids} onChange={(v) => setForm((f) => ({ ...f, kids: v }))} />
            </div>
          </Row>

          {/* 6. Budget */}
          <Row label="Budget (₹)">
            <div className={styles.twoCol}>
              <input className={styles.input} type="number" min="0" inputMode="numeric" aria-label="Budget from" value={form.budgetMin} onChange={set("budgetMin")} placeholder="From" />
              <input className={styles.input} type="number" min="0" inputMode="numeric" aria-label="Budget up to" value={form.budgetMax} onChange={set("budgetMax")} placeholder="Up to" />
            </div>
          </Row>

          {/* 7. Note */}
          <Row label="Note">
            <textarea className={styles.textarea} rows={2} style={{ minHeight: 52 }} value={form.requirements} onChange={set("requirements")} maxLength={1000} placeholder="Anything worth remembering" />
          </Row>

          {/* Follow-up — optional */}
          <Row label="Follow-up (optional) · auto: day before booking">
            <div className={styles.chipLine}>
              {[["Today", 0], ["Tomorrow", 1], ["3 days", 3], ["1 week", 7]].map(([label, d]) => (
                <button key={label} type="button" className={`${styles.mini} ${form.nextFollowUp === addDaysYmd(today, d) ? styles.miniOn : ""}`} onClick={() => setFollowUp(addDaysYmd(today, d))}>{label}</button>
              ))}
              {form.nextFollowUp && (
                <button type="button" className={styles.mini} onClick={() => setFollowUp("")}>None</button>
              )}
              <input className={`${styles.input} ${styles.dateIn}`} type="date" aria-label="Follow-up date" min={today} value={form.nextFollowUp} onChange={(e) => setFollowUp(e.target.value)} />
            </div>
          </Row>

          {/* 8. Everything else */}
          <button type="button" className={styles.moreToggle} onClick={() => setShowMore((v) => !v)} aria-expanded={showMore}>
            {showMore ? "Less ▲" : "More: occasion, source, follow-up… ▼"}
          </button>

          {showMore && (
            <>
              <Row label="Occasion">
                <div className={styles.chipLine}>
                  {OCCASIONS.map((o) => (
                    <button key={o} type="button" className={`${styles.mini} ${form.occasion === o ? styles.miniOn : ""}`} onClick={() => setForm((f) => ({ ...f, occasion: f.occasion === o ? "" : o }))}>{o}</button>
                  ))}
                </div>
                {form.occasion === "Other" && (
                  <input className={styles.input} style={{ marginTop: 6 }} value={form.occasionOther} onChange={set("occasionOther")} maxLength={100} placeholder="Describe the occasion" />
                )}
              </Row>
              <Row label="Source">
                <div className={styles.chipLine}>
                  {SOURCES.map((x) => (
                    <button key={x} type="button" className={`${styles.mini} ${form.source === x ? styles.miniOn : ""}`} onClick={() => setForm((f) => ({ ...f, source: f.source === x ? "" : x }))}>{x}</button>
                  ))}
                </div>
              </Row>
              <Row label="Package & contact">
                <input className={styles.input} value={form.packageInterest} onChange={set("packageInterest")} maxLength={200} placeholder="Package (e.g. Birthday celebration)" />
                <div className={styles.twoCol} style={{ marginTop: 6 }}>
                  <input className={styles.input} type="tel" inputMode="tel" value={form.altPhone} onChange={set("altPhone")} placeholder="Alternate phone" />
                  <input className={styles.input} type="email" value={form.email} onChange={set("email")} placeholder="Email" />
                </div>
              </Row>
            </>
          )}

          {error && <div className={styles.errorText} style={{ marginTop: 8 }}>{error}</div>}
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