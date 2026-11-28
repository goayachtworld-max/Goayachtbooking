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
  TIME_PREFS,
  STATUS_META,
  addDaysYmd,
  todayIST,
  followUpYmd,
  formatYmd,
  errorMessage,
} from "./leadConstants";

const emptyForm = (companyId) => ({
  company: companyId || "",
  customerName: "",
  phone: "",
  altPhone: "",
  email: "",
  pax: "",
  occasion: "Birthday",
  occasionOther: "",
  packageInterest: "",
  requirements: "",
  preferredDate: "",
  flexible: false,
  flexibleDays: "3",
  timePreference: "",
  durationHours: "",
  yachtPreference: "",
  budgetMin: "",
  budgetMax: "",
  source: "WhatsApp",
  nextFollowUp: "",
});

const fromLead = (l) => ({
  company: l.company,
  customerName: l.customerName || "",
  phone: l.phone || "",
  altPhone: l.altPhone || "",
  email: l.email || "",
  pax: String(l.pax ?? ""),
  occasion: l.occasion || "Other",
  occasionOther: l.occasionOther || "",
  packageInterest: l.packageInterest || "",
  requirements: l.requirements || "",
  preferredDate: l.preferredDate || "",
  flexible: !!l.flexible,
  flexibleDays: String(l.flexibleDays || 3),
  timePreference: l.timePreference || "",
  durationHours: l.durationHours ? String(l.durationHours) : "",
  yachtPreference: l.yachtPreference || "",
  budgetMin: typeof l.budgetMin === "number" ? String(l.budgetMin) : "",
  budgetMax: typeof l.budgetMax === "number" ? String(l.budgetMax) : "",
  source: l.source || "Other",
  nextFollowUp: followUpYmd(l),
});

export default function LeadForm({ lead, meta, onClose, onSaved }) {
  const editing = !!lead;
  const companies = meta?.companies || [];
  const multiCompany = companies.length > 1;
  const token = localStorage.getItem("authToken");

  const [form, setForm] = useState(() =>
    editing ? fromLead(lead) : emptyForm(companies.length === 1 ? companies[0]._id : "")
  );
  const initialFollowUp = useRef(editing ? followUpYmd(lead) : "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [dupWarn, setDupWarn] = useState("");

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !saving && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  const set = (k) => (e) => {
    const v = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [k]: v }));
  };

  // Yachts of the lead's company only
  const yachts = useMemo(() => {
    const all = meta?.yachts || [];
    const cid = editing ? lead.company : form.company;
    return cid ? all.filter((y) => String(y.company) === String(cid)) : all;
  }, [meta, form.company, editing, lead]);

  const range = useMemo(() => {
    if (!form.preferredDate) return "";
    const d = form.flexible ? Math.max(0, Math.min(30, parseInt(form.flexibleDays, 10) || 0)) : 0;
    if (!d) return "";
    return `${formatYmd(addDaysYmd(form.preferredDate, -d), false)} – ${formatYmd(addDaysYmd(form.preferredDate, d))}`;
  }, [form.preferredDate, form.flexible, form.flexibleDays]);

  const checkDuplicate = async () => {
    setDupWarn("");
    if (!form.phone || form.phone.replace(/\D/g, "").length < 10) return;
    try {
      const res = await checkLeadDuplicateAPI(form.phone, editing ? lead._id : undefined, token);
      const m = res.data?.matches || [];
      if (m.length) {
        const first = m[0];
        setDupWarn(
          `You already have an open lead for this number: ${first.customerName} (${STATUS_META[first.status]?.label || first.status}).` +
            (m.length > 1 ? ` +${m.length - 1} more.` : "")
        );
      }
    } catch {
      /* a failed check must never block saving */
    }
  };

  const num = (v) => (v === "" ? null : Number(v));

  const submit = async (e) => {
    e.preventDefault();
    setError("");

    if (!editing && multiCompany && !form.company) {
      setError("Please choose a company for this lead");
      return;
    }

    const payload = {
      customerName: form.customerName,
      phone: form.phone,
      altPhone: form.altPhone,
      email: form.email,
      pax: form.pax === "" ? undefined : Number(form.pax),
      occasion: form.occasion,
      occasionOther: form.occasion === "Other" ? form.occasionOther : "",
      packageInterest: form.packageInterest,
      requirements: form.requirements,
      preferredDate: form.preferredDate,
      flexible: form.flexible,
      flexibleDays: form.flexible ? Number(form.flexibleDays) || 0 : 0,
      timePreference: form.timePreference,
      durationHours: num(form.durationHours),
      yachtPreference: form.yachtPreference || null,
      budgetMin: num(form.budgetMin),
      budgetMax: num(form.budgetMax),
      source: form.source,
    };
    // Company only when the user has several; one company is filled in by the server
    if (!editing && multiCompany) payload.company = form.company;
    // Follow-up date: send only when it changed (re-sending would re-arm today's reminder)
    if (!editing || form.nextFollowUp !== initialFollowUp.current) {
      payload.nextFollowUpAt = form.nextFollowUp || null;
    }

    setSaving(true);
    try {
      const res = editing
        ? await updateLeadAPI(lead._id, payload, token)
        : await createLeadAPI(payload, token);
      toast.success(editing ? "Lead updated" : "Lead added");
      onSaved(res.data.lead);
    } catch (err) {
      setError(errorMessage(err, "Could not save the lead"));
    } finally {
      setSaving(false);
    }
  };

  const minDate = editing ? undefined : todayIST();

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true">
      <form className={styles.modal} onSubmit={submit}>
        <div className={styles.modalHead}>
          <h3 className={styles.modalTitle}>{editing ? "Edit lead" : "New lead"}</h3>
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
              <label className={styles.label}>Customer name *</label>
              <input className={styles.input} value={form.customerName} onChange={set("customerName")} maxLength={100} required />
            </div>
            <div className={styles.field}>
              <label className={styles.label}>Phone *</label>
              <input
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
            {dupWarn && <div className={`${styles.warnText} ${styles.span2}`}>{dupWarn}</div>}

            <div className={styles.field}>
              <label className={styles.label}>Alternate phone</label>
              <input className={styles.input} type="tel" inputMode="tel" value={form.altPhone} onChange={set("altPhone")} />
            </div>
            <div className={styles.field}>
              <label className={styles.label}>Email</label>
              <input className={styles.input} type="email" value={form.email} onChange={set("email")} />
            </div>

            <div className={styles.field}>
              <label className={styles.label}>Guests (pax) *</label>
              <input className={styles.input} type="number" min="1" max="500" inputMode="numeric" value={form.pax} onChange={set("pax")} required />
            </div>
            <div className={styles.field}>
              <label className={styles.label}>Source</label>
              <select className={styles.select} value={form.source} onChange={set("source")}>
                {SOURCES.map((s) => <option key={s}>{s}</option>)}
              </select>
            </div>

            <div className={styles.field}>
              <label className={styles.label}>Occasion</label>
              <select className={styles.select} value={form.occasion} onChange={set("occasion")}>
                {OCCASIONS.map((o) => <option key={o}>{o}</option>)}
              </select>
            </div>
            {form.occasion === "Other" ? (
              <div className={styles.field}>
                <label className={styles.label}>Describe the occasion *</label>
                <input className={styles.input} value={form.occasionOther} onChange={set("occasionOther")} maxLength={100} />
              </div>
            ) : (
              <div className={styles.field}>
                <label className={styles.label}>Package</label>
                <input className={styles.input} value={form.packageInterest} onChange={set("packageInterest")} maxLength={200} placeholder="e.g. Birthday celebration package" />
              </div>
            )}

            <div className={styles.field}>
              <label className={styles.label}>Preferred date *</label>
              <input className={styles.input} type="date" min={minDate} value={form.preferredDate} onChange={set("preferredDate")} required />
            </div>
            <div className={styles.field}>
              <label className={styles.label}>Time preference</label>
              <select className={styles.select} value={form.timePreference} onChange={set("timePreference")}>
                {TIME_PREFS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </div>

            <div className={`${styles.field} ${styles.span2}`}>
              <label className={styles.check}>
                <input type="checkbox" checked={form.flexible} onChange={set("flexible")} />
                Dates are flexible
              </label>
              {form.flexible && (
                <div className={styles.row} style={{ marginTop: 6 }}>
                  <span>± </span>
                  <input
                    className={styles.input}
                    style={{ width: 90 }}
                    type="number"
                    min="1"
                    max="30"
                    value={form.flexibleDays}
                    onChange={set("flexibleDays")}
                  />
                  <span>days</span>
                  {range && <span className={styles.hint}>→ {range}</span>}
                </div>
              )}
            </div>

            <div className={styles.field}>
              <label className={styles.label}>Duration (hours)</label>
              <input className={styles.input} type="number" min="0.5" max="24" step="0.5" value={form.durationHours} onChange={set("durationHours")} />
            </div>
            <div className={styles.field}>
              <label className={styles.label}>Yacht preference</label>
              <select className={styles.select} value={form.yachtPreference} onChange={set("yachtPreference")}>
                <option value="">No preference</option>
                {yachts.map((y) => <option key={y._id} value={y._id}>{y.name}</option>)}
              </select>
            </div>

            <div className={styles.field}>
              <label className={styles.label}>Budget from (₹)</label>
              <input className={styles.input} type="number" min="0" inputMode="numeric" value={form.budgetMin} onChange={set("budgetMin")} />
            </div>
            <div className={styles.field}>
              <label className={styles.label}>Budget up to (₹)</label>
              <input className={styles.input} type="number" min="0" inputMode="numeric" value={form.budgetMax} onChange={set("budgetMax")} />
            </div>

            <div className={`${styles.field} ${styles.span2}`}>
              <label className={styles.label}>Special requirements</label>
              <textarea className={styles.textarea} value={form.requirements} onChange={set("requirements")} maxLength={1000} placeholder="Cake, decoration, music, food…" />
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

            {error && <div className={`${styles.errorText} ${styles.span2}`}>{error}</div>}
          </div>
        </div>

        <div className={styles.modalFoot}>
          <button type="button" className={`${styles.btn} ${styles.btnGhost}`} onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`} disabled={saving}>
            {saving ? "Saving…" : editing ? "Save changes" : "Add lead"}
          </button>
        </div>
      </form>
    </div>
  );
}
