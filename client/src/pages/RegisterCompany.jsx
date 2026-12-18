import React, { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import {
  Building2,
  Plus,
  Search,
  Pencil,
  Trash2,
  User,
  Mail,
  Phone,
  MapPin,
  Users,
  Ship,
  Power,
  X,
  AlertTriangle,
} from "lucide-react";
import toast from "react-hot-toast";
import {
  getAllCompaniesAPI,
  registerCompanyAPI,
  updateCompanyAPI,
  updateCompanyStatusAPI,
  deleteCompanyAPI,
} from "../services/operations/companyAPI";

const FIELDS_ADMIN = [
  { name: "username", label: "Username",  type: "text",     placeholder: "Enter username",       req: true },
  { name: "password", label: "Password",  type: "password", placeholder: "Minimum 6 characters", req: true },
  { name: "name",     label: "Full Name", type: "text",     placeholder: "Admin's full name",    req: true },
  { name: "email",    label: "Email",     type: "email",    placeholder: "admin@company.com",    req: true },
  { name: "contact",  label: "Contact",   type: "tel",      placeholder: "10–15 digit number",   req: true },
];

const FIELDS_COMPANY = [
  { name: "companyName", label: "Company Name", type: "text", placeholder: "Enter company name", req: true },
  { name: "companyCode", label: "Company Code", type: "text", placeholder: "Short unique code",  req: true },
];

const EMPTY_CREATE = {
  username: "", password: "", name: "", email: "", contact: "",
  companyName: "", companyCode: "", address: "",
};

function RegisterCompany() {
  const navigate = useNavigate();
  const token = localStorage.getItem("authToken");
  const currentUser = useMemo(() => {
    try { return JSON.parse(localStorage.getItem("user") || "{}"); }
    catch { return {}; }
  }, []);
  const myCompanyIds = useMemo(
    () => (currentUser?.company || []).map(String),
    [currentUser]
  );

  // List state
  const [companies, setCompanies] = useState([]);
  const [loading, setLoading]     = useState(true);
  const [search, setSearch]       = useState("");
  const [statusFilter, setStatusFilter] = useState(""); // "" | "active" | "inactive"
  const [busyId, setBusyId]       = useState(null);

  // Create modal state
  const [showCreate, setShowCreate]   = useState(false);
  const [form, setForm]               = useState(EMPTY_CREATE);
  const [creating, setCreating]       = useState(false);
  const [createErr, setCreateErr]     = useState("");
  const [fieldErr, setFieldErr]       = useState({});
  const [showPass, setShowPass]       = useState(false);

  // Edit modal state
  const [editing, setEditing]         = useState(null);
  const [editForm, setEditForm]       = useState({
    name: "", code: "", email: "", contact: "", address: "", disclaimer: "", status: "active",
  });
  const [editErr, setEditErr]         = useState("");
  const [editFieldErr, setEditFieldErr] = useState({});
  const [savingEdit, setSavingEdit]   = useState(false);

  // Delete confirm modal state
  const [confirmDelete, setConfirmDelete] = useState(null);

  const loadCompanies = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await getAllCompaniesAPI(token);
      setCompanies(res?.companies || []);
    } catch (err) {
      toast.error(err?.message || "Failed to load companies");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadCompanies();
  }, [loadCompanies]);

  const counts = useMemo(() => {
    const active = companies.filter((c) => c.status !== "inactive").length;
    return {
      total: companies.length,
      active,
      inactive: companies.length - active,
    };
  }, [companies]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return companies.filter((c) => {
      if (statusFilter && (c.status || "active") !== statusFilter) return false;
      if (!q) return true;
      return (
        c.name?.toLowerCase().includes(q) ||
        c.code?.toLowerCase().includes(q) ||
        c.email?.toLowerCase().includes(q) ||
        c.contact?.toLowerCase().includes(q) ||
        c.address?.toLowerCase().includes(q) ||
        c.companyOwner?.name?.toLowerCase().includes(q) ||
        c.companyOwner?.username?.toLowerCase().includes(q)
      );
    });
  }, [companies, search, statusFilter]);

  /* ── Create handlers ── */
  const openCreateModal = () => {
    setForm(EMPTY_CREATE);
    setFieldErr({});
    setCreateErr("");
    setShowPass(false);
    setShowCreate(true);
  };

  const handleCreateChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({
      ...prev,
      [name]: name === "companyCode" ? value.toUpperCase() : value,
    }));
    setFieldErr((prev) => ({ ...prev, [name]: "" }));
    setCreateErr("");
  };

  const validateCreate = () => {
    const e = {};
    if (!form.username.trim())    e.username    = "Username is required";
    if (!form.password.trim())    e.password    = "Password is required";
    if (form.password && form.password.length < 6) e.password = "Minimum 6 characters";
    if (!form.name.trim())        e.name        = "Full name is required";
    if (!form.email.trim())       e.email       = "Email is required";
    if (!form.contact.trim())     e.contact     = "Contact is required";
    if (!form.companyName.trim()) e.companyName = "Company name is required";
    if (!form.companyCode.trim()) e.companyCode = "Company code is required";
    if (!form.address.trim())     e.address     = "Address is required";
    return e;
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    const errs = validateCreate();
    if (Object.keys(errs).length) { setFieldErr(errs); return; }
    try {
      setCreating(true);
      await registerCompanyAPI(token, form);
      toast.success("Company & Admin created successfully!");
      setShowCreate(false);
      loadCompanies();
    } catch (err) {
      setCreateErr(err?.message || "Failed to create company. Please try again.");
    } finally {
      setCreating(false);
    }
  };

  /* ── Edit handlers ── */
  const openEditModal = (c) => {
    setEditing(c);
    setEditForm({
      name: c.name || "",
      code: c.code || "",
      email: c.email || "",
      contact: c.contact || "",
      address: c.address || "",
      disclaimer: c.disclaimer || "",
      status: c.status || "active",
    });
    setEditErr("");
    setEditFieldErr({});
  };

  const handleEditChange = (e) => {
    const { name, value } = e.target;
    setEditForm((prev) => ({
      ...prev,
      [name]: name === "code" ? value.toUpperCase() : value,
    }));
    setEditFieldErr((prev) => ({ ...prev, [name]: "" }));
    setEditErr("");
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!editing) return;
    const errs = {};
    if (!editForm.name.trim() || editForm.name.trim().length < 2) {
      errs.name = "Company name (min 2 chars) is required";
    }
    if (!editForm.code.trim()) {
      errs.code = "Company code is required";
    }
    if (editForm.email.trim() && !/^\S+@\S+\.\S+$/.test(editForm.email.trim())) {
      errs.email = "Invalid email format";
    }
    if (editForm.contact.trim() && !/^\+?[0-9]{10,15}$/.test(editForm.contact.trim())) {
      errs.contact = "Contact must be 10–15 digits";
    }
    if (Object.keys(errs).length) { setEditFieldErr(errs); return; }

    try {
      setSavingEdit(true);
      const res = await updateCompanyAPI(token, editing._id, editForm);
      if (res?.company) {
        setCompanies((prev) => prev.map((x) => (x._id === editing._id ? res.company : x)));
      } else {
        loadCompanies();
      }
      toast.success("Company updated successfully!");
      setEditing(null);
    } catch (err) {
      setEditErr(err?.message || "Failed to update company");
    } finally {
      setSavingEdit(false);
    }
  };

  /* ── Status toggle ── */
  const handleToggleStatus = async (c) => {
    if (busyId === c._id) return;
    const nextStatus = c.status === "inactive" ? "active" : "inactive";
    setBusyId(c._id);
    try {
      const res = await updateCompanyStatusAPI(token, c._id, nextStatus);
      setCompanies((prev) =>
        prev.map((x) => (x._id === c._id ? (res?.company || { ...x, status: nextStatus }) : x))
      );
      toast.success(nextStatus === "active" ? "Company activated" : "Company deactivated");
    } catch (err) {
      toast.error(err?.message || "Failed to update status");
    } finally {
      setBusyId(null);
    }
  };

  /* ── Delete ── */
  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    const target = confirmDelete;
    setBusyId(target._id);
    try {
      await deleteCompanyAPI(token, target._id);
      setCompanies((prev) => prev.filter((x) => x._id !== target._id));
      toast.success("Company deleted");
      setConfirmDelete(null);
    } catch (err) {
      toast.error(err?.message || "Failed to delete company");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div style={{ background: "#f1f5f9", minHeight: "100dvh", padding: "18px 14px 88px", fontFamily: "system-ui,-apple-system,'Segoe UI',sans-serif" }}>
      <style>{`
        @keyframes rc-fade { from{opacity:0;transform:translateY(8px)} to{opacity:1;transform:translateY(0)} }
        @keyframes rc-spin { to { transform: rotate(360deg); } }
        .rc-inp:focus { border-color: #1d6fa4 !important; box-shadow: 0 0 0 3px rgba(29,111,164,0.13) !important; outline: none; }
        .rc-inp::placeholder { color: #94a3b8; }
        .rc-textarea:focus { border-color: #1d6fa4 !important; box-shadow: 0 0 0 3px rgba(29,111,164,0.13) !important; outline: none; }
        .rc-textarea::placeholder { color: #94a3b8; }
        .rc-back:hover { background: rgba(255,255,255,0.18) !important; }
        .rc-cards-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
        @media (max-width: 767px) { .rc-cards-grid { grid-template-columns: 1fr; } }
        @media (max-width: 620px) { .rc-grid2 { grid-template-columns: 1fr !important; } .rc-span2 { grid-column: span 1 !important; } }
      `}</style>

      <div style={{ maxWidth: 1080, margin: "0 auto", animation: "rc-fade 0.22s ease" }}>
        {/* ── Header ── */}
        <div style={{
          background: "linear-gradient(135deg, #051829 0%, #0a2d4a 60%, #0d4a6e 100%)",
          borderRadius: 16, padding: "18px 20px", marginBottom: 16,
          display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap",
          boxShadow: "0 4px 24px rgba(5,24,41,0.18)",
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <button
              type="button"
              className="rc-back"
              onClick={() => navigate(-1)}
              title="Go back"
              style={{
                width: 36, height: 36, borderRadius: 10, border: "1px solid rgba(255,255,255,0.18)",
                background: "rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.8)",
                cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="15 18 9 12 15 6"/></svg>
            </button>
            <div>
              <div style={{ fontSize: "0.64rem", fontWeight: 700, color: "#c9a84c", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 3 }}>
                Superadmin · Company Master
              </div>
              <h1 style={{ fontSize: "1.3rem", fontWeight: 800, color: "#fff", margin: 0, lineHeight: 1.15 }}>
                Companies
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            style={{
              display: "inline-flex", alignItems: "center", gap: 7,
              padding: "9px 16px", borderRadius: 10, border: "none",
              background: "linear-gradient(135deg, #c9a84c, #b58d2e)",
              color: "#051829", fontWeight: 800, fontSize: "0.84rem",
              cursor: "pointer", boxShadow: "0 3px 12px rgba(201,168,76,0.35)",
            }}
          >
            <Plus size={16} strokeWidth={2.7} />
            New Company
          </button>
        </div>

        {/* ── Search + Status Filter Bar ── */}
        <div style={{
          background: "#fff", borderRadius: 14, border: "1px solid #e2e8f0",
          padding: "12px 14px", marginBottom: 16,
          display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap",
          boxShadow: "0 1px 6px rgba(5,24,41,0.05)",
        }}>
          <div style={{ position: "relative", flex: "1 1 240px", minWidth: 0 }}>
            <Search size={15} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
            <input
              type="text"
              className="rc-inp"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search company, code, owner, email, contact…"
              style={{
                width: "100%", height: 38, padding: "0 32px 0 34px",
                borderRadius: 10, border: "1.5px solid #e2e8f0",
                fontSize: "0.84rem", color: "#0a2d4a", background: "#f8fafc", boxSizing: "border-box",
              }}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", border: "none", background: "transparent", color: "#94a3b8", cursor: "pointer", padding: 2 }}
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            {[
              { value: "",         label: "All",      count: counts.total,    activeBg: "#0a2d4a", color: "#475569" },
              { value: "active",   label: "Active",   count: counts.active,   activeBg: "#16a34a", color: "#15803d" },
              { value: "inactive", label: "Inactive", count: counts.inactive, activeBg: "#64748b", color: "#475569" },
            ].map((pill) => {
              const active = statusFilter === pill.value;
              return (
                <button
                  key={pill.value || "all"}
                  type="button"
                  onClick={() => setStatusFilter(pill.value)}
                  style={{
                    display: "inline-flex", alignItems: "center", gap: 6,
                    padding: "6px 12px", borderRadius: 99,
                    border: `1.5px solid ${active ? pill.activeBg : "#e2e8f0"}`,
                    background: active ? pill.activeBg : "#fff",
                    color: active ? "#fff" : pill.color,
                    fontSize: "0.76rem", fontWeight: 700, cursor: "pointer",
                  }}
                >
                  {pill.label}
                  <span style={{
                    background: active ? "rgba(255,255,255,0.22)" : "#f1f5f9",
                    color: active ? "#fff" : "#64748b",
                    borderRadius: 99, padding: "0 6px", fontSize: "0.68rem", fontWeight: 800,
                  }}>
                    {pill.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* ── Company Cards ── */}
        {loading ? (
          <div className="rc-cards-grid">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} style={{ background: "#fff", borderRadius: 14, border: "1px solid #e2e8f0", padding: 18 }}>
                <div style={{ width: "55%", height: 15, background: "#e2e8f0", borderRadius: 6, marginBottom: 10 }} />
                <div style={{ width: "80%", height: 12, background: "#f1f5f9", borderRadius: 6, marginBottom: 8 }} />
                <div style={{ width: "65%", height: 12, background: "#f1f5f9", borderRadius: 6 }} />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ background: "#fff", borderRadius: 16, border: "1.5px dashed #cbd5e1", padding: "42px 20px", textAlign: "center", color: "#64748b" }}>
            <Building2 size={36} strokeWidth={1.6} style={{ color: "#94a3b8", marginBottom: 10 }} />
            <div style={{ fontWeight: 700, fontSize: "0.96rem", color: "#0a2d4a" }}>
              {companies.length === 0 ? "No companies registered yet" : "No matching companies"}
            </div>
            <div style={{ fontSize: "0.82rem", marginTop: 4 }}>
              {companies.length === 0 ? "Click “New Company” to create your first company and admin." : "Try clearing your search or status filter."}
            </div>
          </div>
        ) : (
          <div className="rc-cards-grid">
            {filtered.map((c) => {
              const isActive = (c.status || "active") === "active";
              const isBusy = busyId === c._id;
              const isOwnCompany = myCompanyIds.includes(String(c._id));

              return (
                <div
                  key={c._id}
                  style={{
                    background: "#fff",
                    borderRadius: 14,
                    border: "1px solid #e2e8f0",
                    borderLeft: `4px solid ${isActive ? "#1d6fa4" : "#94a3b8"}`,
                    boxShadow: "0 2px 10px rgba(5,24,41,0.06)",
                    padding: "16px 18px",
                    display: "flex",
                    flexDirection: "column",
                    gap: 10,
                    opacity: isActive ? 1 : 0.85,
                  }}
                >
                  {/* Top row: Name + Code + Status */}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <span style={{ fontWeight: 800, fontSize: "1rem", color: "#051829" }}>{c.name}</span>
                        {c.code && (
                          <span style={{
                            fontSize: "0.68rem", fontWeight: 800, padding: "2px 8px", borderRadius: 6,
                            background: "#eff6ff", color: "#1d4ed8", border: "1px solid #bfdbfe", letterSpacing: "0.04em",
                          }}>
                            {c.code}
                          </span>
                        )}
                      </div>
                      {c.companyOwner && (
                        <div style={{ display: "flex", alignItems: "center", gap: 5, fontSize: "0.76rem", color: "#475569", marginTop: 4 }}>
                          <User size={13} style={{ color: "#64748b", flexShrink: 0 }} />
                          <span>
                            <strong>{c.companyOwner.name}</strong>
                            {c.companyOwner.username ? ` (@${c.companyOwner.username})` : ""}
                          </span>
                        </div>
                      )}
                    </div>

                    <span style={{
                      fontSize: "0.68rem", fontWeight: 800, padding: "3px 10px", borderRadius: 99,
                      background: isActive ? "#dcfce7" : "#f1f5f9",
                      color: isActive ? "#15803d" : "#64748b",
                      border: `1px solid ${isActive ? "#86efac" : "#cbd5e1"}`,
                      textTransform: "capitalize", flexShrink: 0,
                    }}>
                      {c.status || "active"}
                    </span>
                  </div>

                  {/* Contact + Address */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: "0.79rem", color: "#475569" }}>
                    {c.email && (
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <Mail size={13} style={{ color: "#94a3b8", flexShrink: 0 }} />
                        <span style={{ wordBreak: "break-all" }}>{c.email}</span>
                      </div>
                    )}
                    {c.contact && (
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <Phone size={13} style={{ color: "#94a3b8", flexShrink: 0 }} />
                        <span>{c.contact}</span>
                      </div>
                    )}
                    {c.address && (
                      <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
                        <MapPin size={13} style={{ color: "#94a3b8", flexShrink: 0, marginTop: 2 }} />
                        <span style={{ lineHeight: 1.4 }}>{c.address}</span>
                      </div>
                    )}
                    {c.disclaimer && (
                      <div style={{ fontSize: "0.74rem", color: "#64748b", background: "#f8fafc", padding: "6px 9px", borderRadius: 8, border: "1px solid #f1f5f9", lineHeight: 1.4 }}>
                        <strong style={{ color: "#475569" }}>Disclaimer:</strong> {c.disclaimer}
                      </div>
                    )}
                  </div>

                  {/* Usage counts */}
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: "0.72rem", fontWeight: 700, padding: "3px 9px", borderRadius: 8, background: "#f8fafc", color: "#334155", border: "1px solid #e2e8f0" }}>
                      <Users size={12} /> {c.employeeCount || 0} Users
                    </span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: "0.72rem", fontWeight: 700, padding: "3px 9px", borderRadius: 8, background: "#f8fafc", color: "#334155", border: "1px solid #e2e8f0" }}>
                      <Ship size={12} /> {c.yachtCount || 0} Yachts
                    </span>
                  </div>

                  {/* Actions */}
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: "auto", paddingTop: 10, borderTop: "1px solid #f1f5f9", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => openEditModal(c)}
                      style={{
                        flex: 1, minWidth: 80, padding: "7px 10px", borderRadius: 9,
                        border: "1.5px solid #cbd5e1", background: "#fff", color: "#0a2d4a",
                        fontSize: "0.76rem", fontWeight: 700, cursor: isBusy ? "not-allowed" : "pointer",
                        display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5,
                      }}
                    >
                      <Pencil size={13} /> Edit
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleToggleStatus(c)}
                      style={{
                        flex: 1, minWidth: 96, padding: "7px 10px", borderRadius: 9,
                        border: `1.5px solid ${isActive ? "#fde68a" : "#bbf7d0"}`,
                        background: isActive ? "#fffbeb" : "#f0fdf4",
                        color: isActive ? "#b45309" : "#15803d",
                        fontSize: "0.76rem", fontWeight: 700, cursor: isBusy ? "not-allowed" : "pointer",
                        display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5,
                      }}
                    >
                      <Power size={13} /> {isActive ? "Deactivate" : "Activate"}
                    </button>

                    <button
                      type="button"
                      disabled={isBusy || isOwnCompany}
                      title={isOwnCompany ? "Cannot delete your own company" : "Delete company"}
                      onClick={() => !isOwnCompany && setConfirmDelete(c)}
                      style={{
                        padding: "7px 11px", borderRadius: 9,
                        border: `1.5px solid ${isOwnCompany ? "#e2e8f0" : "#fecaca"}`,
                        background: isOwnCompany ? "#f8fafc" : "#fef2f2",
                        color: isOwnCompany ? "#94a3b8" : "#dc2626",
                        fontSize: "0.76rem", fontWeight: 700,
                        cursor: isBusy || isOwnCompany ? "not-allowed" : "pointer",
                        display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5,
                      }}
                    >
                      <Trash2 size={13} /> Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Create Company & Admin Modal ── */}
      {showCreate && createPortal(
        <div
          onClick={(e) => { if (e.target === e.currentTarget && !creating) setShowCreate(false); }}
          style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(5,24,41,0.58)", backdropFilter: "blur(3px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 14 }}
        >
          <div style={{ background: "#fff", borderRadius: 18, width: "100%", maxWidth: 760, maxHeight: "92dvh", overflowY: "auto", boxShadow: "0 24px 60px rgba(5,24,41,0.32)" }}>
            <div style={{ background: "linear-gradient(135deg,#051829,#0d4a6e)", padding: "16px 20px", borderRadius: "18px 18px 0 0", display: "flex", alignItems: "center", justifyContent: "space-between", position: "sticky", top: 0, zIndex: 2 }}>
              <div>
                <div style={{ color: "#c9a84c", fontSize: "0.65rem", fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.1em" }}>Setup</div>
                <div style={{ color: "#fff", fontSize: "1.1rem", fontWeight: 800 }}>Create Company &amp; Admin</div>
              </div>
              <button type="button" onClick={() => !creating && setShowCreate(false)} style={{ width: 32, height: 32, borderRadius: "50%", border: "1.5px solid rgba(255,255,255,0.2)", background: "transparent", color: "#cbd5e1", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <X size={16} />
              </button>
            </div>

            {createErr && (
              <div style={{ margin: "14px 20px 0", background: "#fef2f2", border: "1.5px solid #fca5a5", color: "#dc2626", fontSize: "0.84rem", fontWeight: 600, padding: "10px 14px", borderRadius: 10 }}>
                {createErr}
              </div>
            )}

            <form onSubmit={handleCreateSubmit} noValidate>
              <Section dot="#1d6fa4" title="Admin Details" subtitle="Login credentials and contact info for the company administrator">
                <div className="rc-grid2" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                  {FIELDS_ADMIN.map((f) => (
                    <RCField key={f.name} label={f.label} required={f.req} error={fieldErr[f.name]}>
                      {f.name === "password" ? (
                        <div style={{ position: "relative" }}>
                          <input
                            className="rc-inp"
                            style={inpStyle(fieldErr[f.name])}
                            type={showPass ? "text" : "password"}
                            name="password"
                            value={form.password}
                            onChange={handleCreateChange}
                            placeholder={f.placeholder}
                          />
                          <button
                            type="button"
                            onClick={() => setShowPass((v) => !v)}
                            style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", cursor: "pointer", color: "#94a3b8", padding: 4, display: "flex" }}
                          >
                            {showPass
                              ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                              : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                            }
                          </button>
                        </div>
                      ) : (
                        <input
                          className="rc-inp"
                          style={inpStyle(fieldErr[f.name])}
                          type={f.type}
                          name={f.name}
                          value={form[f.name]}
                          onChange={handleCreateChange}
                          placeholder={f.placeholder}
                        />
                      )}
                    </RCField>
                  ))}
                </div>
              </Section>

              <div style={{ height: 1, background: "#f1f5f9" }} />

              <Section dot="#c9a84c" title="Company Details" subtitle="Legal name, short code, and registered address">
                <div className="rc-grid2" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                  {FIELDS_COMPANY.map((f) => (
                    <RCField key={f.name} label={f.label} required={f.req} error={fieldErr[f.name]}>
                      <input
                        className="rc-inp"
                        style={inpStyle(fieldErr[f.name])}
                        type={f.type}
                        name={f.name}
                        value={form[f.name]}
                        onChange={handleCreateChange}
                        placeholder={f.placeholder}
                      />
                    </RCField>
                  ))}

                  <div className="rc-span2" style={{ gridColumn: "span 2" }}>
                    <RCField label="Address" required error={fieldErr.address}>
                      <textarea
                        className="rc-textarea"
                        style={{
                          width: "100%", padding: "10px 12px", fontSize: "0.9rem",
                          border: `1.5px solid ${fieldErr.address ? "#f87171" : "#e2e8f0"}`,
                          borderRadius: 10, background: "#fff", color: "#1e293b",
                          fontFamily: "inherit", resize: "vertical", minHeight: 78, boxSizing: "border-box",
                        }}
                        name="address"
                        rows={3}
                        value={form.address}
                        onChange={handleCreateChange}
                        placeholder="Street, city, state, PIN"
                      />
                    </RCField>
                  </div>
                </div>
              </Section>

              <div style={{ padding: "0 20px 20px", display: "flex", gap: 10 }}>
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => setShowCreate(false)}
                  style={{ flex: 1, height: 46, borderRadius: 10, border: "1.5px solid #e2e8f0", background: "#fff", color: "#475569", fontWeight: 700, cursor: "pointer" }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  style={{ flex: 2, height: 46, borderRadius: 10, border: "none", background: creating ? "#94a3b8" : "linear-gradient(90deg, #051829 0%, #0d4a6e 100%)", color: "#e8d5a0", fontWeight: 800, cursor: creating ? "not-allowed" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
                >
                  {creating ? "Creating…" : "Create Company & Admin"}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ── Edit Company Modal ── */}
      {editing && createPortal(
        <div
          onClick={(e) => { if (e.target === e.currentTarget && !savingEdit) setEditing(null); }}
          style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(5,24,41,0.58)", backdropFilter: "blur(3px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 14 }}
        >
          <div style={{ background: "#fff", borderRadius: 18, width: "100%", maxWidth: 640, maxHeight: "92dvh", overflowY: "auto", boxShadow: "0 24px 60px rgba(5,24,41,0.32)" }}>
            <div style={{ background: "linear-gradient(135deg,#051829,#0d4a6e)", padding: "16px 20px", borderRadius: "18px 18px 0 0", display: "flex", alignItems: "center", justifyContent: "space-between", position: "sticky", top: 0, zIndex: 2 }}>
              <div>
                <div style={{ color: "#c9a84c", fontSize: "0.65rem", fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.1em" }}>Update</div>
                <div style={{ color: "#fff", fontSize: "1.1rem", fontWeight: 800 }}>Edit Company</div>
              </div>
              <button type="button" onClick={() => !savingEdit && setEditing(null)} style={{ width: 32, height: 32, borderRadius: "50%", border: "1.5px solid rgba(255,255,255,0.2)", background: "transparent", color: "#cbd5e1", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <X size={16} />
              </button>
            </div>

            {editErr && (
              <div style={{ margin: "14px 20px 0", background: "#fef2f2", border: "1.5px solid #fca5a5", color: "#dc2626", fontSize: "0.84rem", fontWeight: 600, padding: "10px 14px", borderRadius: 10 }}>
                {editErr}
              </div>
            )}

            <form onSubmit={handleEditSubmit} noValidate style={{ padding: 20 }}>
              <div className="rc-grid2" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                <RCField label="Company Name" required error={editFieldErr.name}>
                  <input className="rc-inp" style={inpStyle(editFieldErr.name)} name="name" value={editForm.name} onChange={handleEditChange} placeholder="Company name" />
                </RCField>
                <RCField label="Company Code" required error={editFieldErr.code}>
                  <input className="rc-inp" style={inpStyle(editFieldErr.code)} name="code" value={editForm.code} onChange={handleEditChange} placeholder="Code" />
                </RCField>
                <RCField label="Email" error={editFieldErr.email}>
                  <input className="rc-inp" style={inpStyle(editFieldErr.email)} type="email" name="email" value={editForm.email} onChange={handleEditChange} placeholder="company@email.com" />
                </RCField>
                <RCField label="Contact" error={editFieldErr.contact}>
                  <input className="rc-inp" style={inpStyle(editFieldErr.contact)} type="tel" name="contact" value={editForm.contact} onChange={handleEditChange} placeholder="10–15 digits" />
                </RCField>
                <div className="rc-span2" style={{ gridColumn: "span 2" }}>
                  <RCField label="Address">
                    <textarea
                      className="rc-textarea"
                      style={{ width: "100%", padding: "10px 12px", fontSize: "0.9rem", border: "1.5px solid #e2e8f0", borderRadius: 10, background: "#fff", color: "#1e293b", fontFamily: "inherit", resize: "vertical", minHeight: 72, boxSizing: "border-box" }}
                      name="address"
                      rows={2}
                      value={editForm.address}
                      onChange={handleEditChange}
                      placeholder="Registered address"
                    />
                  </RCField>
                </div>
                <div className="rc-span2" style={{ gridColumn: "span 2" }}>
                  <RCField label="Disclaimer">
                    <textarea
                      className="rc-textarea"
                      style={{ width: "100%", padding: "10px 12px", fontSize: "0.9rem", border: "1.5px solid #e2e8f0", borderRadius: 10, background: "#fff", color: "#1e293b", fontFamily: "inherit", resize: "vertical", minHeight: 68, boxSizing: "border-box" }}
                      name="disclaimer"
                      rows={2}
                      value={editForm.disclaimer}
                      onChange={handleEditChange}
                      placeholder="Boarding pass / booking disclaimer (optional)"
                    />
                  </RCField>
                </div>
                <RCField label="Status">
                  <select className="rc-inp" style={inpStyle(false)} name="status" value={editForm.status} onChange={handleEditChange}>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </RCField>
              </div>

              <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={() => setEditing(null)}
                  style={{ flex: 1, height: 44, borderRadius: 10, border: "1.5px solid #e2e8f0", background: "#fff", color: "#475569", fontWeight: 700, cursor: "pointer" }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  style={{ flex: 2, height: 44, borderRadius: 10, border: "none", background: savingEdit ? "#94a3b8" : "linear-gradient(90deg, #051829 0%, #0d4a6e 100%)", color: "#e8d5a0", fontWeight: 800, cursor: savingEdit ? "not-allowed" : "pointer" }}
                >
                  {savingEdit ? "Saving…" : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ── Delete Confirmation Modal ── */}
      {confirmDelete && createPortal(
        <div
          onClick={(e) => { if (e.target === e.currentTarget && busyId !== confirmDelete._id) setConfirmDelete(null); }}
          style={{ position: "fixed", inset: 0, zIndex: 10000, background: "rgba(5,24,41,0.58)", backdropFilter: "blur(3px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
        >
          <div style={{ background: "#fff", borderRadius: 16, width: "100%", maxWidth: 400, padding: 20, boxShadow: "0 20px 50px rgba(5,24,41,0.32)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, color: "#dc2626", fontWeight: 800, fontSize: "1rem", marginBottom: 8 }}>
              <AlertTriangle size={20} />
              Delete Company?
            </div>
            <p style={{ fontSize: "0.86rem", color: "#475569", margin: "0 0 18px", lineHeight: 1.5 }}>
              Are you sure you want to delete <strong>{confirmDelete.name}</strong> ({confirmDelete.code})? This will unlink the company from its employees.
            </p>
            <div style={{ display: "flex", gap: 10 }}>
              <button
                type="button"
                disabled={busyId === confirmDelete._id}
                onClick={() => setConfirmDelete(null)}
                style={{ flex: 1, height: 40, borderRadius: 10, border: "1.5px solid #e2e8f0", background: "#fff", color: "#475569", fontWeight: 700, cursor: "pointer" }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === confirmDelete._id}
                onClick={handleConfirmDelete}
                style={{ flex: 1, height: 40, borderRadius: 10, border: "none", background: "#dc2626", color: "#fff", fontWeight: 700, cursor: "pointer" }}
              >
                {busyId === confirmDelete._id ? "Deleting…" : "Delete"}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

/* ── Sub-components ── */
function Section({ dot, title, subtitle, children }) {
  return (
    <div style={{ padding: "18px 20px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4, paddingBottom: 8, borderBottom: "1.5px solid #f1f5f9" }}>
        <div style={{ width: 8, height: 8, borderRadius: "50%", background: dot, flexShrink: 0 }} />
        <span style={{ fontSize: "0.7rem", fontWeight: 800, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.08em" }}>{title}</span>
      </div>
      {subtitle && <p style={{ fontSize: "0.77rem", color: "#94a3b8", margin: "6px 0 12px" }}>{subtitle}</p>}
      {children}
    </div>
  );
}

function RCField({ label, required, error, children }) {
  return (
    <div>
      <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 700, color: "#475569", marginBottom: 5 }}>
        {label}{required && <span style={{ color: "#ef4444", marginLeft: 2 }}>*</span>}
      </label>
      {children}
      {error && (
        <span style={{ fontSize: "0.72rem", color: "#ef4444", marginTop: 3, display: "flex", alignItems: "center", gap: 3 }}>
          {error}
        </span>
      )}
    </div>
  );
}

const inpStyle = (err) => ({
  width: "100%", height: 40, padding: "0 12px",
  fontSize: "0.88rem", border: `1.5px solid ${err ? "#f87171" : "#e2e8f0"}`,
  borderRadius: 10, background: "#fff", color: "#1e293b",
  fontFamily: "inherit", transition: "border-color 0.15s, box-shadow 0.15s",
  boxSizing: "border-box", display: "block",
});

export default RegisterCompany;
