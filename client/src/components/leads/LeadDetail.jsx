import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import BookingDatePicker from "../BookingDatePicker";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import {
  X,
  Phone,
  Clock,
  Calendar,
  Users,
  IndianRupee,
  Ship,
  Activity,
  Check,
  UserCheck,
  CalendarX,
  Flag,
  ChevronDown,
  ChevronRight,
  User,
  MessageCircle,
  CalendarPlus,
  NotebookPen,
  Pencil,
  CircleCheck,
  Trash2,
  RotateCcw,
  Eye,
  FileText,
} from "lucide-react";
import styles from "../../styles/Leads.module.css";
import {
  getLeadAPI,
  updateLeadAPI,
  updateLeadStatusAPI,
  assignLeadAPI,
  addLeadQuotationAPI,
  addLeadActivityAPI,
  deleteLeadAPI,
} from "../../services/operations/leadAPI";
import {
  STATUS_META,
  OPEN_STATUSES,
  LOST_REASONS,
  QUOTE_CHANNELS,
  FOLLOW_UP_CHOICES,
  addDaysYmd,
  todayIST,
  formatYmd,
  formatDateTime,
  followUpYmd,
  displayName,
  personName,
  formatInquiry,
  bookingText,
  paxText,
  budgetText,
  inr,
  latestQuotation,
  waLink,
  followUpMessage,
  bookingNotesFromLead,
  errorMessage,
} from "./leadConstants";

const nextDateFromChoice = (choice) =>
  choice === "none" ? null : addDaysYmd(todayIST(), Number(choice));

const formatStepTime = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const datePart = d.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
  const timePart = d
    .toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true })
    .toLowerCase();
  return `${datePart}, ${timePart}`;
};

/** Action button: full text on desktop; on phones a small icon with a short word under it */
function Act({ icon: Icon, label, short, className, ...rest }) {
  return (
    <button type="button" className={`${styles.btn} ${className} ${styles.act}`} aria-label={label} title={label} {...rest}>
      {React.createElement(Icon, { size: 17, className: styles.actIcon })}
      <span className={styles.actText}>{label}</span>
      <span className={styles.actShort}>{short || label}</span>
    </button>
  );
}

const TL_ICON = {
  call: { Icon: Phone, cls: styles.tlBadgeGreen },
  whatsapp: { Icon: MessageCircle, cls: styles.tlBadgeGreen },
  followup: { Icon: Calendar, cls: styles.tlBadgeOrange },
  quotation: { Icon: FileText, cls: styles.tlBadgeAmber },
  status: { Icon: Check, cls: styles.tlBadgeBlue },
  note: { Icon: NotebookPen, cls: styles.tlBadgeIndigo },
  system: { Icon: null, cls: styles.tlBadgeDot },
};

export default function LeadDetail({ leadId, initialPanel = null, meta, onClose, onChanged, onEdit }) {
  const navigate = useNavigate();
  const token = localStorage.getItem("authToken");

  const [lead, setLead] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [panel, setPanel] = useState(initialPanel === "followup" || initialPanel === "note" || initialPanel === "quote" ? initialPanel : null);
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [showAllTimeline, setShowAllTimeline] = useState(false);
  const statusMenuRef = useRef(null);

  // follow-up (WhatsApp)
  const [waText, setWaText] = useState("");
  const [waNext, setWaNext] = useState("2");
  // quotation
  const [q, setQ] = useState({ amount: "", tokenAmount: "", yachtId: "", validUntil: "", sentVia: "WhatsApp", note: "" });
  // staged changes saved together via single bottom Save button
  const [draftStatus, setDraftStatus] = useState("");
  const [draftFuDate, setDraftFuDate] = useState("");
  const [assignTo, setAssignTo] = useState("");
  // lost / completed details
  const [lostCode, setLostCode] = useState("price_too_high");
  const [lostNote, setLostNote] = useState("");
  const [doneNote, setDoneNote] = useState("");
  // note / call
  const [noteType, setNoteType] = useState("note");
  const [noteText, setNoteText] = useState("");
  const [noteNext, setNoteNext] = useState("keep");

  const load = useCallback(async () => {
    try {
      const res = await getLeadAPI(leadId, token);
      setLead(res.data.lead);
    } catch (err) {
      setLoadError(errorMessage(err, "Could not load this lead"));
    }
  }, [leadId, token]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!lead) return;
    setDraftStatus(lead.status || "");
    setDraftFuDate(followUpYmd(lead));
    setAssignTo(String(lead.assignedTo || lead.createdBy || ""));
  }, [lead]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") {
        if (statusMenuOpen) setStatusMenuOpen(false);
        else if (!busy) onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy, statusMenuOpen]);

  useEffect(() => {
    if (!statusMenuOpen) return;
    const handleOutside = (e) => {
      if (statusMenuRef.current && !statusMenuRef.current.contains(e.target)) {
        setStatusMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [statusMenuOpen]);

  const open = lead && OPEN_STATUSES.includes(lead.status);
  const last = latestQuotation(lead);
  const companyYachts = useMemo(
    () => (meta?.yachts || []).filter((y) => lead && String(y.company) === String(lead.company)),
    [meta, lead]
  );

  // Runs an API call, updates the lead from the reply, reports errors inline
  const run = async (fn, okMsg) => {
    setBusy(true);
    setError("");
    try {
      const res = await fn();
      if (res.data?.lead) setLead(res.data.lead);
      if (okMsg) toast.success(okMsg);
      onChanged?.();
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const openPanel = (name) => {
    setError("");
    setStatusMenuOpen(false);
    setPanel((p) => (p === name ? null : name));
    if (name === "followup" && lead) setWaText(followUpMessage(lead));
    if (name === "quote" && lead) {
      const l = latestQuotation(lead);
      setQ({
        amount: l ? String(l.amount) : "",
        tokenAmount: l && l.tokenAmount ? String(l.tokenAmount) : "",
        yachtId: l?.yachtId || lead.yachtPreference || "",
        validUntil: "",
        sentVia: "WhatsApp",
        note: "",
      });
    }
  };

  const selectDraftStatus = (next) => {
    setError("");
    setStatusMenuOpen(false);
    setDraftStatus(next);
    if (next === "follow_up" && !draftFuDate) {
      setDraftFuDate(addDaysYmd(todayIST(), 2));
    }
  };

  const sendWhatsApp = async () => {
    // Open WhatsApp first (inside the click) so the browser does not block it
    window.open(waLink(lead.phone, waText), "_blank", "noopener");
    const ok = await run(
      () => addLeadActivityAPI(lead._id, { type: "whatsapp", nextFollowUpAt: nextDateFromChoice(waNext) }, token),
      "Follow-up logged"
    );
    if (ok) setPanel(null);
  };

  const saveQuotation = async (e) => {
    e.preventDefault();
    const body = {
      amount: Number(q.amount),
      tokenAmount: q.tokenAmount === "" ? undefined : Number(q.tokenAmount),
      yachtId: q.yachtId || null,
      validUntil: q.validUntil || undefined,
      sentVia: q.sentVia,
      note: q.note,
    };
    const ok = await run(() => addLeadQuotationAPI(lead._id, body, token), "Quotation saved");
    if (ok) setPanel(null);
  };

  // ── assignee (the assign control is admin-only) ──
  const assigneeId = String(lead?.assignedTo || lead?.createdBy || "");
  const savedFuYmd = followUpYmd(lead);
  const effectiveStatus = (open ? draftStatus : lead?.status) || lead?.status || "";
  const isAdmin = meta?.me?.type === "admin";
  const assignable = (meta?.people || []).filter(
    (p) => ["admin", "onsite"].includes(p.type) && (p.company || []).map(String).includes(String(lead?.company))
  );

  const statusChanged = Boolean(lead && open && effectiveStatus && effectiveStatus !== lead.status);
  const fuChanged = Boolean(lead && open && draftFuDate !== savedFuYmd);
  const assignChanged = Boolean(lead && open && isAdmin && assignTo && assignTo !== assigneeId);
  const notePending = Boolean(lead && open && panel === "note" && noteText.trim());
  const hasPendingChanges = statusChanged || fuChanged || assignChanged || notePending;

  const reopenLead = () => {
    setStatusMenuOpen(false);
    return run(
      () => updateLeadStatusAPI(lead._id, { status: "contacted" }, token),
      "Lead reopened"
    );
  };

  const saveAllChanges = async () => {
    if (!lead || !open || !hasPendingChanges) return;
    if (effectiveStatus === "completed" && !doneNote.trim()) {
      const msg = "Please enter what was done to mark as completed";
      setError(msg);
      toast.error(msg);
      return;
    }
    if (effectiveStatus === "lost" && lostCode === "other" && !lostNote.trim()) {
      const msg = "Please add a note when the reason is Other";
      setError(msg);
      toast.error(msg);
      return;
    }

    setBusy(true);
    setError("");
    try {
      let latestLead = lead;

      // 1. Assign first while lead is still guaranteed open on backend
      if (assignChanged) {
        const res = await assignLeadAPI(lead._id, assignTo, token);
        if (res.data?.lead) latestLead = res.data.lead;
      }

      // 2. Save pending note if user typed one in the Note box
      if (notePending) {
        const noteBody = { type: noteType, text: noteText.trim() };
        if (!fuChanged && noteNext !== "keep") {
          noteBody.nextFollowUpAt = nextDateFromChoice(noteNext);
        }
        const res = await addLeadActivityAPI(lead._id, noteBody, token);
        if (res.data?.lead) latestLead = res.data.lead;
      }

      // 3. Status update and/or follow-up date update
      if (statusChanged && effectiveStatus === "follow_up") {
        const nextWhen = draftFuDate || addDaysYmd(todayIST(), 2);
        const res = await updateLeadStatusAPI(
          lead._id,
          { status: "follow_up", nextFollowUpAt: nextWhen },
          token
        );
        if (res.data?.lead) latestLead = res.data.lead;
      } else if (statusChanged && effectiveStatus === "lost") {
        const res = await updateLeadStatusAPI(
          lead._id,
          { status: "lost", lostReason: { code: lostCode, note: lostNote.trim() } },
          token
        );
        if (res.data?.lead) latestLead = res.data.lead;
      } else if (statusChanged && effectiveStatus === "completed") {
        const res = await updateLeadStatusAPI(
          lead._id,
          { status: "completed", note: doneNote.trim() },
          token
        );
        if (res.data?.lead) latestLead = res.data.lead;
      } else {
        if (statusChanged) {
          const res = await updateLeadStatusAPI(lead._id, { status: effectiveStatus }, token);
          if (res.data?.lead) latestLead = res.data.lead;
        }
        if (fuChanged) {
          const res = await updateLeadAPI(
            lead._id,
            { nextFollowUpAt: draftFuDate || null },
            token
          );
          if (res.data?.lead) latestLead = res.data.lead;
        }
      }

      setLead(latestLead);
      setLostNote("");
      setDoneNote("");
      if (notePending) {
        setNoteText("");
        setNoteNext("keep");
        setPanel(null);
      }
      toast.success(
        statusChanged && !assignChanged && !fuChanged
          ? effectiveStatus === "lost"
            ? "Saved as not interested"
            : effectiveStatus === "completed"
            ? "Marked as completed"
            : effectiveStatus === "follow_up"
            ? "Follow up planned"
            : "Status updated"
          : assignChanged && !statusChanged && !fuChanged
          ? "Lead assigned"
          : fuChanged && !statusChanged && !assignChanged
          ? draftFuDate
            ? "Follow-up date saved"
            : "Follow-up cleared"
          : "Changes saved"
      );
      onChanged?.();
    } catch (err) {
      const msg = errorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const saveNote = async (e) => {
    e.preventDefault();
    const body = { type: noteType, text: noteText };
    if (open && noteNext !== "keep") body.nextFollowUpAt = nextDateFromChoice(noteNext);
    const ok = await run(() => addLeadActivityAPI(lead._id, body, token), "Saved");
    if (ok) { setNoteText(""); setNoteNext("keep"); setPanel(null); }
  };

  const createBooking = () => {
    navigate("/create-booking", {
      state: {
        source: "lead",
        leadId: lead._id,
        leadName: lead.customerName,
        leadContact: lead.phone,
        leadEmail: lead.email || "",
        leadPax: lead.pax,
        leadAmount: last?.amount || "",
        leadNotes: bookingNotesFromLead(lead),
        date: lead.preferredDate,
      },
    });
  };

  const remove = async () => {
    setBusy(true);
    setError("");
    try {
      await deleteLeadAPI(lead._id, token);
      toast.success("Lead deleted");
      onChanged?.();
      onClose();
    } catch (err) {
      const msg = errorMessage(err);
      setError(msg);
      toast.error(msg);
      setBusy(false);
    }
  };

  const meta_ = lead ? STATUS_META[effectiveStatus] || STATUS_META[lead.status] : null;

  const kvIcon = (k, v, IconComp, isPhone = false) =>
    v ? (
      <div className={styles.kvItem}>
        <div className={styles.k}>{k}</div>
        <div className={`${styles.v} ${styles.vRow}`}>
          {IconComp && <IconComp size={15} className={styles.kvIcon} />}
          <span className={isPhone ? styles.kvPhoneLink : ""}>{v}</span>
        </div>
      </div>
    ) : null;

  // keep the page behind the sheet from scrolling while it is open
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  // Build 5-stage calling cycle stepper (action keys resolved during render to avoid stale closures)
  const steps = useMemo(() => {
    if (!lead) return [];
    const st = effectiveStatus || lead.status;
    const isNew = st === "new";
    const isContacted = st === "contacted";
    const isFollowUp = st === "follow_up" || st === "quotation_sent";
    const isLost = st === "lost";
    const isClosed = st === "completed" || st === "converted";

    const fuSub = draftFuDate
      ? formatYmd(draftFuDate, false)
      : "";

    return [
      {
        key: "new",
        label: "New",
        sub: formatStepTime(lead.createdAt),
        state: isNew ? "active" : "done",
        Icon: Check,
        action: null,
      },
      {
        key: "contacted",
        label: "Contacted",
        sub: formatStepTime(lead.firstContactedAt || (isContacted ? lead.lastContactedAt : "")),
        state: isContacted ? "active" : isFollowUp || isClosed || (isLost && lead.firstContactedAt) ? "blueDone" : "idle",
        Icon: Phone,
        action: open && !isContacted ? "contacted" : null,
      },
      {
        key: "follow_up",
        label: st === "quotation_sent" ? "Quotation sent" : "Follow-up",
        sub: fuSub,
        state: isFollowUp ? "active" : isClosed ? "done" : "idle",
        Icon: UserCheck,
        action: open ? "follow_up" : null,
      },
      {
        key: "lost",
        label: "Not Interested",
        sub: isLost && lead.closedAt ? formatStepTime(lead.closedAt) : "",
        state: isLost ? "lost" : "idle",
        Icon: CalendarX,
        action: open ? "lost" : null,
      },
      {
        key: "closed",
        label: st === "converted" ? "Converted" : "Closed/Completed",
        sub: isClosed && lead.closedAt ? formatStepTime(lead.closedAt) : "",
        state: isClosed ? "doneActive" : "idle",
        Icon: Flag,
        action: open ? "completed" : null,
      },
    ];
  }, [lead, open, effectiveStatus, draftFuDate]);

  const handleStepClick = (action) => {
    if (!action || busy) return;
    selectDraftStatus(action);
  };

  const allActivities = useMemo(() => [...(lead?.activities || [])].reverse(), [lead]);
  const visibleActivities = showAllTimeline ? allActivities : allActivities.slice(0, 4);

  // Drawn on <body> so the app's top bar / bottom nav can never sit on top of it
  return createPortal(
    <div className={styles.overlay} role="dialog" aria-modal="true" onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className={`${styles.modal} ${styles.detailModal}`}>
        <div className={styles.modalHead}>
          <div>
            <h3 className={styles.modalTitle}>{lead ? displayName(lead) : "Lead"}</h3>
            {lead && meta_ && (
              <span className={styles.detailHeaderBadge} style={{ background: meta_.bg, color: meta_.color }}>
                {meta_.label}
              </span>
            )}
          </div>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className={styles.modalBody}>
          {!lead && !loadError && <div className={styles.spinner} />}
          {loadError && <div className={styles.errorText}>{loadError}</div>}

          {lead && (
            <>
              {/* 3-column summary grid */}
              <div className={styles.kvGrid3}>
                <div className={styles.kvCol}>
                  {kvIcon("Name", lead.customerName || "—")}
                  {kvIcon("Booking date | time", bookingText(lead), Calendar)}
                  {kvIcon("Yacht preference", lead.yachtPreferenceName, Ship)}
                  {kvIcon("Alternate phone", lead.altPhone ? <a href={`tel:${lead.altPhone}`}>{lead.altPhone}</a> : "", Phone, true)}
                </div>
                <div className={styles.kvCol}>
                  {kvIcon("Number", <a href={`tel:${lead.phone}`}>{lead.phone}</a>, Phone, true)}
                  {kvIcon("Guests", paxText(lead), Users)}
                  {kvIcon("Email", lead.email)}
                  {kvIcon("Created by", String(lead.createdBy) !== assigneeId ? personName(meta, lead.createdBy) : "")}
                </div>
                <div className={styles.kvCol}>
                  {kvIcon("Inquiry date | time", formatInquiry(lead.createdAt), Clock)}
                  {kvIcon("Budget", budgetText(lead), IndianRupee)}
                  {kvIcon("Last contact", lead.lastContactedAt ? formatDateTime(lead.lastContactedAt) : "")}
                  {kvIcon("Follow-ups sent", lead.followUpCount ? String(lead.followUpCount) : "")}
                  {lead.status === "lost" && kvIcon("Reason", `${LOST_REASONS.find((r) => r.code === lead.lostReason?.code)?.label || ""}${lead.lostReason?.note ? ` — ${lead.lostReason.note}` : ""}`)}
                </div>
              </div>

              {lead.requirements && (
                <div className={styles.panel} style={{ marginTop: 0, marginBottom: 12 }}>
                  <div className={styles.k}>Note</div>
                  <div className={styles.v} style={{ whiteSpace: "pre-wrap" }}>{lead.requirements}</div>
                </div>
              )}

              {/* Lead Status & Calling Cycle Stepper */}
              <div className={styles.cycleBox}>
                <div className={styles.cycleHead}>
                  <span className={styles.cycleHeadIcon}><Activity size={16} /></span>
                  <span className={styles.cycleHeadTitle}>Lead Status &amp; Calling Cycle</span>
                </div>

                <div className={styles.stepper}>
                  {steps.map((s, idx) => {
                    const prevDone = idx > 0 && ["done", "blueDone", "doneActive"].includes(steps[idx - 1].state) && s.state !== "idle";
                    const lineCls =
                      s.state === "done" || (prevDone && s.state === "doneActive")
                        ? styles.stepLineGreen
                        : prevDone || s.state === "active" || s.state === "blueDone"
                        ? styles.stepLineBlue
                        : styles.stepLineGray;
                    const circleCls =
                      s.state === "done"
                        ? styles.stepCircleGreen
                        : s.state === "blueDone"
                        ? styles.stepCircleBlue
                        : s.state === "active"
                        ? styles.stepCircleActive
                        : s.state === "lost"
                        ? styles.stepCircleLost
                        : s.state === "doneActive"
                        ? styles.stepCircleGreenActive
                        : styles.stepCircleIdle;

                    return (
                      <div
                        key={s.key}
                        className={`${styles.stepItem} ${s.action ? styles.stepClickable : ""}`}
                        onClick={s.action && !busy ? () => handleStepClick(s.action) : undefined}
                        role={s.action ? "button" : undefined}
                        tabIndex={s.action ? 0 : undefined}
                        onKeyDown={s.action ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handleStepClick(s.action); } } : undefined}
                      >
                        {idx > 0 && <span className={`${styles.stepLine} ${lineCls}`} aria-hidden="true" />}
                        <span className={`${styles.stepCircle} ${circleCls}`}>
                          <s.Icon size={16} />
                        </span>
                        <span className={`${styles.stepLbl} ${s.state === "active" ? styles.stepLblActive : s.state === "lost" ? styles.stepLblLost : ""}`}>
                          {s.label}
                        </span>
                        {s.sub && (
                          <span className={`${styles.stepSub} ${s.state === "active" ? styles.stepSubActive : ""}`}>
                            {s.sub}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Current Status + Follow up Date row */}
              {open && (
                <div className={styles.statusBarWrap}>
                  <div className={styles.statusBar}>
                    <div className={styles.statusBarGroup} ref={statusMenuRef}>
                      <span className={styles.statusBarLbl}>Current Status:</span>
                      <div className={styles.statusDropWrap}>
                        <button
                          type="button"
                          className={styles.statusDropBtn}
                          disabled={busy}
                          aria-expanded={statusMenuOpen}
                          onClick={() => setStatusMenuOpen((v) => !v)}
                        >
                          <UserCheck size={15} />
                          <span>{meta_?.label}</span>
                          <ChevronDown size={15} />
                        </button>
                        {statusMenuOpen && (
                          <div className={styles.statusDropMenu}>
                            <button
                              type="button"
                              className={`${styles.statusDropItem} ${effectiveStatus === "contacted" ? styles.statusDropItemOn : ""}`}
                              disabled={busy}
                              onClick={() => selectDraftStatus("contacted")}
                            >
                              Contacted
                            </button>
                            <button
                              type="button"
                              className={`${styles.statusDropItem} ${effectiveStatus === "follow_up" ? styles.statusDropItemOn : ""}`}
                              disabled={busy}
                              onClick={() => selectDraftStatus("follow_up")}
                            >
                              Follow up
                            </button>
                            <button
                              type="button"
                              className={`${styles.statusDropItem} ${effectiveStatus === "lost" ? styles.statusDropItemOn : ""}`}
                              disabled={busy}
                              onClick={() => selectDraftStatus("lost")}
                            >
                              Not interested
                            </button>
                            <button
                              type="button"
                              className={`${styles.statusDropItem} ${effectiveStatus === "completed" ? styles.statusDropItemOn : ""}`}
                              disabled={busy}
                              onClick={() => selectDraftStatus("completed")}
                            >
                              Completed
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className={styles.fuDueGroup}>
                      <span className={styles.statusBarLbl}>Follow up Date:</span>
                      <span className={`${styles.fuDateVal} ${draftFuDate ? styles.fuDateValSet : ""}`}>
                        {draftFuDate ? formatYmd(draftFuDate) : "Not set"}
                      </span>
                      <BookingDatePicker
                        value={draftFuDate}
                        minDate={todayIST()}
                        onChange={(ymd) => setDraftFuDate(ymd)}
                        panelAlign="right"
                        initialOpen={initialPanel === "fu"}
                        disabled={busy}
                        renderTrigger={({ toggle, showCal, disabled }) => (
                          <button
                            type="button"
                            className={`${styles.calIconBtn} ${showCal ? styles.calIconBtnActive : ""}`}
                            onClick={toggle}
                            disabled={disabled}
                            aria-label="Select follow-up date"
                            title="Select follow-up date"
                          >
                            <Calendar size={15} />
                          </button>
                        )}
                      />
                    </div>
                  </div>

                  {effectiveStatus === "lost" && (
                    <div className={styles.panel}>
                      <div className={styles.field}>
                        <label className={styles.label}>Not interested reason *</label>
                        <select className={styles.select} value={lostCode} onChange={(e) => setLostCode(e.target.value)}>
                          {LOST_REASONS.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
                        </select>
                      </div>
                      <div className={styles.field} style={{ marginTop: 8 }}>
                        <label className={styles.label}>Note{lostCode === "other" ? " *" : ""}</label>
                        <textarea className={styles.textarea} value={lostNote} maxLength={500} required={lostCode === "other"} onChange={(e) => setLostNote(e.target.value)} placeholder="Optional details" />
                      </div>
                    </div>
                  )}

                  {effectiveStatus === "completed" && (
                    <div className={styles.panel}>
                      <div className={styles.field}>
                        <label className={styles.label}>What was done? *</label>
                        <textarea className={styles.textarea} value={doneNote} maxLength={500} required onChange={(e) => setDoneNote(e.target.value)} placeholder="e.g. Shared details on call, no booking needed" />
                      </div>
                      <div className={styles.hint} style={{ marginTop: 6 }}>Completed means the inquiry was handled without a booking. It cannot be reopened.</div>
                    </div>
                  )}
                </div>
              )}

              {/* Assigned to & Action Buttons */}
              <div className={styles.detailActionBlock}>
                <div className={styles.assignRow}>
                  <span className={styles.k}>Assigned to</span>
                  {isAdmin && open ? (
                    <div className={styles.assignSelectWrap}>
                      <User size={15} className={styles.assignUserIc} />
                      <select
                        className={`${styles.select} ${styles.assignSel}`}
                        value={assignTo || assigneeId}
                        onChange={(e) => setAssignTo(e.target.value)}
                      >
                        {!assignable.some((p) => String(p._id) === assigneeId) && (
                          <option value={assigneeId}>{personName(meta, assigneeId) || "—"}</option>
                        )}
                        {assignable.map((p) => (
                          <option key={p._id} value={p._id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <strong>{personName(meta, assigneeId) || "—"}</strong>
                  )}
                </div>

                <div className={styles.actionRow}>
                  {open && (
                    <>
                      <Act icon={MessageCircle} label="WhatsApp" className={styles.btnGreen} onClick={() => openPanel("followup")} />
                      <Act icon={CalendarPlus} label="Create booking" short="Booking" className={styles.btnNavy} onClick={createBooking} />
                      <Act icon={NotebookPen} label="Note" className={styles.btnGhost} onClick={() => openPanel("note")} />
                      <Act icon={Pencil} label="Edit" className={styles.btnGhost} onClick={() => onEdit(lead)} />
                      <Act icon={CircleCheck} label="Completed" className={styles.btnGhost} onClick={() => selectDraftStatus("completed")} />
                    </>
                  )}
                  {lead.status === "lost" && (
                    <Act icon={RotateCcw} label="Reopen lead" short="Reopen" className={styles.btnNavy} disabled={busy} onClick={reopenLead} />
                  )}
                  {lead.status === "converted" && lead.convertedBookingId && (
                    <Act icon={Eye} label="View booking" short="View" className={styles.btnNavy} onClick={() => navigate("/bookings", { state: { bookingId: lead.convertedBookingId } })} />
                  )}
                  {!open && (
                    <Act icon={NotebookPen} label="Note" className={styles.btnGhost} onClick={() => openPanel("note")} />
                  )}
                  {lead.status !== "converted" && (
                    <Act icon={Trash2} label="Delete" className={styles.btnDangerSoft} disabled={busy} onClick={remove} />
                  )}
                </div>

                {error && <div className={styles.errorText} style={{ marginTop: 10 }}>{error}</div>}

                {panel === "followup" && open && (
                  <div className={styles.panel}>
                    <div className={styles.label}>Message (you can edit it)</div>
                    <textarea className={styles.textarea} value={waText} onChange={(e) => setWaText(e.target.value)} />
                    <div className={styles.row} style={{ marginTop: 8, flexWrap: "wrap" }}>
                      <span className={styles.label} style={{ margin: 0 }}>Remind me</span>
                      <select className={styles.select} style={{ maxWidth: 170 }} value={waNext} onChange={(e) => setWaNext(e.target.value)}>
                        {FOLLOW_UP_CHOICES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                      </select>
                      <button type="button" className={`${styles.btn} ${styles.btnGreen}`} disabled={busy || !waText.trim()} onClick={sendWhatsApp}>
                        Open WhatsApp &amp; log
                      </button>
                    </div>
                    <div className={styles.hint} style={{ marginTop: 6 }}>
                      This opens WhatsApp with the message ready. You press send there; nothing is sent automatically.
                    </div>
                  </div>
                )}

                {panel === "quote" && open && (
                  <form className={styles.panel} onSubmit={saveQuotation}>
                    <div className={styles.formGrid}>
                      <div className={styles.field}>
                        <label className={styles.label}>Amount (₹) *</label>
                        <input className={styles.input} type="number" min="1" required inputMode="numeric" value={q.amount} onChange={(e) => setQ({ ...q, amount: e.target.value })} />
                      </div>
                      <div className={styles.field}>
                        <label className={styles.label}>Token amount (₹)</label>
                        <input className={styles.input} type="number" min="0" inputMode="numeric" value={q.tokenAmount} onChange={(e) => setQ({ ...q, tokenAmount: e.target.value })} />
                      </div>
                      <div className={styles.field}>
                        <label className={styles.label}>Yacht</label>
                        <select className={styles.select} value={q.yachtId} onChange={(e) => setQ({ ...q, yachtId: e.target.value })}>
                          <option value="">Not specified</option>
                          {companyYachts.map((y) => <option key={y._id} value={y._id}>{y.name}</option>)}
                        </select>
                      </div>
                      <div className={styles.field}>
                        <label className={styles.label}>Sent via</label>
                        <select className={styles.select} value={q.sentVia} onChange={(e) => setQ({ ...q, sentVia: e.target.value })}>
                          {QUOTE_CHANNELS.map((c) => <option key={c}>{c}</option>)}
                        </select>
                      </div>
                      <div className={styles.field}>
                        <label className={styles.label}>Valid until</label>
                        <BookingDatePicker value={q.validUntil} minDate={todayIST()} onChange={(v) => setQ({ ...q, validUntil: v })} placeholder="Pick a date" />
                      </div>
                      <div className={styles.field}>
                        <label className={styles.label}>Note</label>
                        <input className={styles.input} maxLength={500} value={q.note} onChange={(e) => setQ({ ...q, note: e.target.value })} />
                      </div>
                    </div>
                    <div className={styles.hint} style={{ margin: "8px 0" }}>
                      {lead.quotations?.length ? "This saves a new version; earlier quotations are kept." : "If no follow-up is planned, one is set for 2 days from now."}
                    </div>
                    <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`} disabled={busy}>Save quotation</button>
                  </form>
                )}

                {panel === "note" && (
                  <form className={styles.panel} onSubmit={saveNote}>
                    <div className={styles.row} style={{ flexWrap: "wrap" }}>
                      {open && (
                        <select className={styles.select} style={{ maxWidth: 140 }} value={noteType} onChange={(e) => setNoteType(e.target.value)}>
                          <option value="note">Note</option>
                          <option value="call">Call</option>
                        </select>
                      )}
                      {open && (
                        <select className={styles.select} style={{ maxWidth: 190 }} value={noteNext} onChange={(e) => setNoteNext(e.target.value)}>
                          <option value="keep">Keep follow-up as is</option>
                          {FOLLOW_UP_CHOICES.map((c) => <option key={c.value} value={c.value}>Remind: {c.label}</option>)}
                        </select>
                      )}
                    </div>
                    <textarea className={styles.textarea} style={{ marginTop: 8 }} value={noteText} maxLength={1000} required onChange={(e) => setNoteText(e.target.value)} placeholder="What happened?" />
                    <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`} style={{ marginTop: 8 }} disabled={busy}>Save note</button>
                  </form>
                )}
              </div>

              {/* quotations */}
              {lead.quotations?.length > 0 && (
                <div className={styles.section}>
                  <h4 className={styles.sectionTitle}>Quotations</h4>
                  {[...lead.quotations].reverse().map((x, i) => (
                    <div key={x._id} className={styles.quote}>
                      <strong>#{lead.quotations.length - i}: {inr(x.amount)}</strong>
                      {x.tokenAmount ? ` · token ${inr(x.tokenAmount)}` : ""}
                      {x.yachtName ? ` · ${x.yachtName}` : ""}
                      <div className={styles.tlTime}>
                        {formatDateTime(x.sentAt)} via {x.sentVia}
                        {x.validUntil ? ` · valid until ${formatYmd(x.validUntil)}` : ""}
                        {x.note ? ` · ${x.note}` : ""}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* timeline */}
              <div className={styles.section}>
                <div className={styles.tlHead}>
                  <h4 className={styles.sectionTitle} style={{ margin: 0, display: "flex", alignItems: "center", gap: 6 }}>
                    <Clock size={15} />
                    <span>Timeline</span>
                  </h4>
                  {allActivities.length > 4 && (
                    <button type="button" className={styles.tlViewAll} onClick={() => setShowAllTimeline((v) => !v)}>
                      <span>{showAllTimeline ? "Show recent" : `View all (${allActivities.length})`}</span>
                      <ChevronRight size={14} />
                    </button>
                  )}
                </div>
                <ul className={styles.timeline}>
                  {visibleActivities.map((a) => {
                    const cfg = TL_ICON[a.type] || TL_ICON.note;
                    const IconComp = cfg.Icon;
                    return (
                      <li key={a._id} className={styles.tlItem}>
                        <span className={`${styles.tlBadge} ${cfg.cls}`}>
                          {IconComp ? <IconComp size={12} /> : <span className={styles.tlInnerDot} />}
                        </span>
                        <div className={styles.tlContent}>
                          <div className={styles.tlText}>{a.text || a.type}</div>
                          <div className={styles.tlTime}>{formatStepTime(a.at)}</div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </>
          )}
        </div>

        {lead && open && (
          <div className={styles.modalFoot}>
            <button
              type="button"
              className={`${styles.btn} ${effectiveStatus === "lost" ? styles.btnDanger : styles.btnPrimary} ${styles.btnWide}`}
              disabled={busy || !hasPendingChanges}
              onClick={saveAllChanges}
            >
              {busy ? "Saving…" : "Save"}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
