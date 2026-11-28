import React, { useEffect, useMemo, useRef, useState } from "react";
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
  errorMessage,
} from "./leadConstants";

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

  const set = (k) => (e) => {
    const v = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [k]: v }));
  };

  const yachts = useMemo(() => {
    const all = meta?.yachts || [];
    const cid = editing ? lead.company : form.company;
    return cid ? all.filter((y) => String(y.company) === String(cid)) : all;
  }, [meta, form.company, editing, lead]);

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

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true">
      <form className={styles.modal} onSubmit={submit}>
        <div className={styles.modalHead}>
          <h3 className={styles.modalTitle}>{editing ? "Edit lead" : "Capture lead"}</h3>
          <button type="button" className={styles.close} onClick={onClose} disabled={saving} aria-label="Close">
            ×
          </button>
        </div>

        <div className={styles.modalBody}>
          <div className={styles.formGrid}>
            {!editing && multiCompany && (
              <div className={`${styles.field} ${styles.span2}`}>
                <label className={styles.label}>Company *</label>
                <select className={styles.select} value={form.company} onChange={set("company")} required>
                  <option value="">Choose a company…</option>
                  {companies.map((c) => (
                    <option key={c._id} value={c._id}>{c.name}</option>
                  ))}
                </select>
              </div>
            )}

            <div className={styles.field}>
              <label className={styles.label}>Phone number *</label>
              <input
                ref={phoneRef}
                className={styles.input}
                type="tel"
                inputMode="tel"
                value={form.phone}
                onChange={set("phone")}
                onBlur={checkDuplicate}
                placeholder="98765 43210"
                required
              />
            </div>
            <div className={styles.field}>
              <label className={styles.label}>Customer name</label>
              <input className={styles.input} value={form.customerName} onChange={set("customerName")} maxLength={100} placeholder="Optional" />
            </div>
            {dupWarn && <div className={`${styles.warnText} ${styles.span2}`}>{dupWarn}</div>}

            <div className={styles.field}>
              <label className={styles.label}>Adults</label>
              <input className={styles.input} type="number" min="0" max="500" inputMode="numeric" value={form.adults} onChange={set("adults")} placeholder="0" />
            </div>
            <div className={styles.field}>
              <label className={styles.label}>Kids</label>
              <input className={styles.input} type="number" min="0" max="500" inputMode="numeric" value={form.kids} onChange={set("kids")} placeholder="0" />
            </div>

            <div className={styles.field}>
              <label className={styles.label}>Budget from (₹)</label>
              <input className={styles.input} type="number" min="0" inputMode="numeric" value={form.budgetMin} onChange={set("budgetMin")} placeholder="Optional" />
            </div>
            <div className={styles.field}>
              <label className={styles.label}>Budget up to (₹)</label>
              <input className={styles.input} type="number" min="0" inputMode="numeric" value={form.budgetMax} onChange={set("budgetMax")} placeholder="Optional" />
            </div>

            <div className={`${styles.field} ${form.occasion === "Other" ? "" : styles.span2}`}>
              <label className={styles.label}>Occasion</label>
              <select className={styles.select} value={form.occasion} onChange={set("occasion")}>
                <option value="">Optional</option>
                {OCCASIONS.map((o) => <option key={o}>{o}</option>)}
              </select>
            </div>
            {form.occasion === "Other" && (
              <div className={styles.field}>
                <label className={styles.label}>Describe it *</label>
                <input className={styles.input} value={form.occasionOther} onChange={set("occasionOther")} maxLength={100} />
              </div>
            )}

            <div className={`${styles.field} ${styles.span2}`}>
              <label className={styles.label}>Note</label>
              <textarea className={styles.textarea} style={{ minHeight: 60 }} value={form.requirements} onChange={set("requirements")} maxLength={1000} placeholder="Anything worth remembering" />
            </div>

            <div className={styles.span2}>
              <button type="button" className={`${styles.btn} ${styles.btnGhost} ${styles.btnSmall}`} onClick={() => setShowMore((v) => !v)}>
                {showMore ? "Hide details ▲" : "More details ▼"}
              </button>
            </div>

            {showMore && (
              <>
                <div className={styles.field}>
                  <label className={styles.label}>Booking date</label>
                  <input className={styles.input} type="date" min={editing ? undefined : todayIST()} value={form.preferredDate} onChange={set("preferredDate")} />
                </div>
                <div className={styles.field}>
                  <label className={styles.label}>Booking time</label>
                  <input className={styles.input} type="time" value={form.bookingTime} onChange={set("bookingTime")} />
                </div>

                {form.preferredDate && (
                  <div className={`${styles.field} ${styles.span2}`}>
                    <label className={styles.check}>
                      <input type="checkbox" checked={form.flexible} onChange={set("flexible")} />
                      Dates are flexible
                    </label>
                    {form.flexible && (
                      <div className={styles.row} style={{ marginTop: 6 }}>
                        <span>± </span>
                        <input className={styles.input} style={{ width: 90 }} type="number" min="1" max="30" value={form.flexibleDays} onChange={set("flexibleDays")} />
                        <span>days</span>
                        {range && <span className={styles.hint}>→ {range}</span>}
                      </div>
                    )}
                  </div>
                )}

                <div className={styles.field}>
                  <label className={styles.label}>Source</label>
                  <select className={styles.select} value={form.source} onChange={set("source")}>
                    {SOURCES.map((s) => <option key={s}>{s}</option>)}
                  </select>
                </div>
                <div className={styles.field}>
                  <label className={styles.label}>Yacht preference</label>
                  <select className={styles.select} value={form.yachtPreference} onChange={set("yachtPreference")}>
                    <option value="">No preference</option>
                    {yachts.map((y) => <option key={y._id} value={y._id}>{y.name}</option>)}
                  </select>
                </div>

                <div className={styles.field}>
                  <label className={styles.label}>Package</label>
                  <input className={styles.input} value={form.packageInterest} onChange={set("packageInterest")} maxLength={200} placeholder="e.g. Birthday celebration" />
                </div>
                <div className={styles.field}>
                  <label className={styles.label}>Alternate phone</label>
                  <input className={styles.input} type="tel" inputMode="tel" value={form.altPhone} onChange={set("altPhone")} />
                </div>
                <div className={`${styles.field} ${styles.span2}`}>
                  <label className={styles.label}>Email</label>
                  <input className={styles.input} type="email" value={form.email} onChange={set("email")} />
                </div>

                <div className={`${styles.field} ${styles.span2}`}>
                  <label className={styles.label}>Next follow-up</label>
                  <div className={styles.row} style={{ flexWrap: "wrap" }}>
                    <input className={styles.input} style={{ maxWidth: 190 }} type="date" min={todayIST()} value={form.nextFollowUp} onChange={set("nextFollowUp")} />
                    {[["Tomorrow", 1], ["2 days", 2], ["1 week", 7]].map(([label, d]) => (
                      <button key={label} type="button" className={`${styles.btn} ${styles.btnGhost} ${styles.btnSmall}`} onClick={() => setForm((f) => ({ ...f, nextFollowUp: addDaysYmd(todayIST(), d) }))}>
                        {label}
                      </button>
                    ))}
                    {form.nextFollowUp && (
                      <button type="button" className={`${styles.btn} ${styles.btnGhost} ${styles.btnSmall}`} onClick={() => setForm((f) => ({ ...f, nextFollowUp: "" }))}>
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}

            {error && <div className={`${styles.errorText} ${styles.span2}`}>{error}</div>}
          </div>
        </div>

        <div className={styles.modalFoot}>
          {editing ? (
            <button type="button" className={`${styles.btn} ${styles.btnGhost}`} onClick={onClose} disabled={saving}>
              Cancel
            </button>
          ) : (
            <button type="button" className={`${styles.btn} ${styles.btnGhost}`} onClick={clear} disabled={saving}>
              Clear
            </button>
          )}
          <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`} disabled={saving}>
            {saving ? "Saving…" : editing ? "Save changes" : "Save"}
          </button>
        </div>
      </form>
    </div>
  );
}
