import { createFileRoute } from "@tanstack/react-router";
import { DateInput } from "@/components/DateInput";
import { useCallback, useEffect, useState } from "react";
import { ArrowRight, CalendarDays, Plus, Trash2, User } from "lucide-react";
import { toast } from "sonner";
import { db } from "@/lib/db";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { todayInOrg } from "@/lib/workdays";
import { fmtDate as fmtDateLib } from "@/lib/dates";
import { handOver } from "@/lib/chain";

export const Route = createFileRoute("/approvals/delegate")({
  head: () => ({
    meta: [{ title: "Delegation · Admin Services Portal" }],
  }),
  component: DelegationPage,
});

type DelegationRow = {
  id: string;
  delegator_id: string;
  delegate_id: string;
  start_date: string;
  end_date: string;
  reason: string | null;
  created_at: string | null;
  form_template_ids: string[] | null;
  delegateName?: string;
  delegateDesignation?: string | null;
  formNames?: string[];
};

type EmployeeRow = {
  employee_id: string;
  name: string;
  designation: string | null;
  department: string | null;
};

function fmtDate(iso: string) {
  return fmtDateLib(iso);
}

function isActive(row: DelegationRow) {
  // Dhaka's date, not UTC's — from 18:00 local UTC is already tomorrow.
  const today = todayInOrg();
  return row.start_date <= today && row.end_date >= today;
}

type FormTemplate = { id: string; name: string };

function DelegationPage() {
  const { currentUser, can } = useCurrentUser();
  const [delegations, setDelegations] = useState<DelegationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);

  const [delegateId, setDelegateId] = useState("");
  const [delegateEmp, setDelegateEmp] = useState<EmployeeRow | null>(null);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const [availableForms, setAvailableForms] = useState<FormTemplate[]>([]);
  const [selectedFormIds, setSelectedFormIds] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data }, { data: forms }] = await Promise.all([
      db
        .from("delegation_rules")
        .select("*")
        .eq("delegator_id", currentUser.employee_id)
        .order("start_date", { ascending: false }),
      db
        .from("form_templates")
        .select("id, name")
        .eq("status", "published")
        .order("name"),
    ]);

    setAvailableForms((forms ?? []) as FormTemplate[]);

    const rows = (data ?? []) as DelegationRow[];
    const formMap: Record<string, string> = {};
    (forms ?? []).forEach((f) => { formMap[f.id] = f.name; });

    if (rows.length > 0) {
      const ids = rows.map((r) => r.delegate_id);
      const { data: emps } = await db
        .from("employees")
        .select("employee_id, name, designation")
        .in("employee_id", ids);
      const empMap: Record<string, EmployeeRow> = {};
      (emps ?? []).forEach((e) => { empMap[e.employee_id] = e as EmployeeRow; });
      rows.forEach((r) => {
        const e = empMap[r.delegate_id];
        r.delegateName = e?.name;
        r.delegateDesignation = e?.designation;
        r.formNames = r.form_template_ids ? r.form_template_ids.map((id) => formMap[id] ?? id) : null as unknown as string[];
      });
    }
    setDelegations(rows);
    setLoading(false);
  }, [currentUser.employee_id]);

  useEffect(() => { void load(); }, [load]);

  // Colleagues to choose from, by name: the delegate used to be typed in
  // as an employee id, which nobody knows by heart.
  const [colleagues, setColleagues] = useState<EmployeeRow[]>([]);
  useEffect(() => {
    void db.from("employees").select("employee_id, name, designation, department").eq("active", true).order("name")
      .then(({ data }) => setColleagues(((data ?? []) as EmployeeRow[]).filter((e) => e.employee_id !== currentUser.employee_id)));
  }, [currentUser.employee_id]);


  async function handleSave() {
    if (!delegateEmp) { toast.error("Select a valid delegate"); return; }
    if (!startDate || !endDate) { toast.error("Set both start and end dates"); return; }
    if (endDate < startDate) { toast.error("End date must be after start date"); return; }
    if (delegateEmp.employee_id === currentUser.employee_id) { toast.error("Cannot delegate to yourself"); return; }

    setSaving(true);
    const { error } = await db.from("delegation_rules").insert({
      delegator_id: currentUser.employee_id,
      delegate_id: delegateEmp.employee_id,
      start_date: startDate,
      end_date: endDate,
      reason: reason.trim() || null,
      form_template_ids: selectedFormIds.length > 0 ? selectedFormIds : null,
    });
    setSaving(false);
    if (error) { toast.error("Failed to save: " + error.message); return; }

    toast.success("Delegation saved");
    setShowForm(false);
    setDelegateId("");
    setDelegateEmp(null);
    setStartDate("");
    setEndDate("");
    setReason("");
    setSelectedFormIds([]);
    void load();
  }

  async function handleDelete(id: string) {
    const { error } = await db.from("delegation_rules").delete().eq("id", id);
    if (error) { toast.error("Failed to remove delegation"); return; }
    setDelegations((prev) => prev.filter((d) => d.id !== id));
    toast.success("Delegation removed");
  }

  const inputStyle: React.CSSProperties = {
    width: "100%",
    height: 36,
    padding: "0 11px",
    fontSize: 13,
    border: "1px solid #EAEAEC",
    borderRadius: 9,
    background: "#fff",
    color: "#1B2230",
    boxSizing: "border-box",
    fontFamily: "inherit",
  };

  return (
    <div className="max-w-3xl mx-auto" style={{ padding: "18px 28px 48px" }}>
      <div className="mb-5" style={{ padding: "4px 2px 0" }}>
        <h1 style={{ fontSize: 15, fontWeight: 500, letterSpacing: "-0.01em", color: "#1B2230", margin: 0 }}>
          Delegation
        </h1>
        <p style={{ marginTop: 4, fontSize: 13.5, color: "#5D6878" }}>
          Delegate your approval authority to a colleague while you're on leave or unavailable.
        </p>
      </div>

      {/* Active delegation banner */}
      {delegations.filter(isActive).map((d) => (
        <div
          key={d.id}
          className="flex items-start gap-3 mb-4"
          style={{ padding: "12px 16px", background: "#F2F7FE", border: "1px solid #D3E3F8", borderRadius: 12 }}
        >
          <CalendarDays size={16} style={{ color: "#2C4F7C", flexShrink: 0, marginTop: 1 }} />
          <div style={{ flex: 1, fontSize: 13.5, color: "#33557F" }}>
            <strong>Active delegation:</strong> Your approvals are being handled by{" "}
            <strong>{d.delegateName ?? d.delegate_id}</strong>
            {d.delegateDesignation && <span style={{ color: "#5D6878" }}> ({d.delegateDesignation})</span>}
            {" "}until <strong>{fmtDate(d.end_date)}</strong>.
            {d.reason && <span style={{ color: "#5D6878" }}> Reason: {d.reason}</span>}
          </div>
        </div>
      ))}

      {/* New delegation form */}
      {showForm ? (
        <div className="bg-white mb-6" style={{ border: "1px solid #E3E8EF", borderRadius: 16, boxShadow: "0 1px 2px rgba(30,45,70,0.04)", padding: 20 }}>
          <h2 style={{ fontSize: 14.5, fontWeight: 500, color: "#1B2230", marginBottom: 16 }}>New Delegation</h2>
          <div className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span style={{ fontSize: 13, fontWeight: 500, color: "#1B2230" }}>Delegate</span>
              <select
                aria-label="Delegate"
                style={inputStyle}
                value={delegateEmp?.employee_id ?? ""}
                onChange={(e) => {
                  setDelegateId(e.target.value);
                  setDelegateEmp(colleagues.find((c) => c.employee_id === e.target.value) ?? null);
                }}
              >
                <option value="">Choose who stands in for you…</option>
                {colleagues.map((c) => (
                  <option key={c.employee_id} value={c.employee_id}>
                    {c.name}{c.designation ? ` — ${c.designation}` : ""}{c.department ? ` · ${c.department}` : ""}
                  </option>
                ))}
              </select>
              {delegateEmp && (
                <div className="flex items-center gap-2.5" style={{ padding: "10px 12px", background: "#EAF6EF", border: "1px solid #CDEBD9", borderRadius: 10 }}>
                  <User size={13} style={{ color: "#2F9E6B" }} />
                  <div>
                    <span style={{ fontWeight: 500, color: "#1F6B47", fontSize: 13 }}>{delegateEmp.name}</span>
                    <span style={{ color: "#5D6878", fontSize: 12, marginLeft: 6 }}>{delegateEmp.designation} · {delegateEmp.department}</span>
                  </div>
                </div>
              )}
            </label>

            <div className="flex gap-4">
              <label className="flex flex-col gap-1.5 flex-1">
                <span style={{ fontSize: 13, fontWeight: 500, color: "#1B2230" }}>Start date</span>
                <DateInput style={inputStyle} value={startDate} onChange={(iso) => setStartDate(iso)} />
              </label>
              <div style={{ display: "flex", alignItems: "flex-end", paddingBottom: 8 }}>
                <ArrowRight size={14} style={{ color: "#8A94A3" }} />
              </div>
              <label className="flex flex-col gap-1.5 flex-1">
                <span style={{ fontSize: 13, fontWeight: 500, color: "#1B2230" }}>End date</span>
                <DateInput style={inputStyle} value={endDate} onChange={(iso) => setEndDate(iso)} />
              </label>
            </div>

            <label className="flex flex-col gap-1.5">
              <span style={{ fontSize: 13, fontWeight: 500, color: "#1B2230" }}>Reason (optional)</span>
              <input style={inputStyle} placeholder="e.g. Annual leave" value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>

            <div className="flex flex-col gap-1.5">
              <span style={{ fontSize: 13, fontWeight: 500, color: "#1B2230" }}>Delegate for specific forms (optional)</span>
              <p style={{ fontSize: 12, color: "#8A94A3", margin: 0 }}>Leave all unchecked to delegate authority for all forms.</p>
              {availableForms.length === 0 ? (
                <p style={{ fontSize: 12, color: "#8A94A3" }}>No published forms available.</p>
              ) : (
                <div className="flex flex-col gap-1.5" style={{ maxHeight: 160, overflowY: "auto", padding: "4px 0" }}>
                  {availableForms.map((f) => {
                    const checked = selectedFormIds.includes(f.id);
                    return (
                      <label key={f.id} className="flex items-center gap-2.5 cursor-pointer" style={{ padding: "8px 11px", borderRadius: 9, border: `1px solid ${checked ? "#C9D2F7" : "#E3E8EF"}`, background: checked ? "#F5F7FF" : "#fff" }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => setSelectedFormIds((ids) => checked ? ids.filter((id) => id !== f.id) : [...ids, f.id])}
                          style={{ accentColor: "#344462" }}
                        />
                        <span style={{ fontSize: 13, color: checked ? "#1B2230" : "#344050" }}>{f.name}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex gap-2 justify-end" style={{ paddingTop: 4 }}>
              <button onClick={() => setShowForm(false)} style={{ height: 36, padding: "0 14px", borderRadius: 9, fontSize: 13.5, background: "#fff", border: "1px solid #E3E8EF", color: "#344050", cursor: "pointer" }}>
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={saving}
                style={{ height: 36, padding: "0 16px", borderRadius: 9, fontSize: 13.5, fontWeight: 500, background: "linear-gradient(180deg, #45577A 0%, #344462 100%)", color: "#fff", border: "none", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.12)", cursor: saving ? "not-allowed" : "pointer", opacity: saving ? 0.6 : 1 }}
              >
                {saving ? "Saving…" : "Save Delegation"}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <button
          onClick={() => setShowForm(true)}
          className="inline-flex items-center gap-1.5 mb-6"
          style={{ height: 36, padding: "0 16px", borderRadius: 9, fontSize: 13.5, fontWeight: 500, background: "linear-gradient(180deg, #45577A 0%, #344462 100%)", color: "#fff", border: "none", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.12)", cursor: "pointer" }}
        >
          <Plus size={14} /> New Delegation
        </button>
      )}

      {/* Delegation list */}
      <h2 style={{ fontSize: 14.5, fontWeight: 500, color: "#1B2230", marginBottom: 12 }}>Your Delegations</h2>
      {loading ? (
        <div style={{ fontSize: 13, color: "#8A94A3" }}>Loading…</div>
      ) : delegations.length === 0 ? (
        <div className="text-center" style={{ padding: "48px 24px", border: "1px dashed #E3E8EF", borderRadius: 16, color: "#8A94A3", fontSize: 13.5 }}>
          No delegations set up. Create one when you're going on leave.
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {delegations.map((d) => {
            const active = isActive(d);
            return (
              <div
                key={d.id}
                className="bg-white flex items-center gap-4"
                style={{ border: `1px solid ${active ? "#D3E3F8" : "#E3E8EF"}`, borderRadius: 14, boxShadow: "0 1px 2px rgba(30,45,70,0.04)", padding: "14px 16px" }}
              >
                <div
                  className="rounded-full inline-flex items-center justify-center shrink-0"
                  style={{ width: 36, height: 36, background: active ? "#EEF3FF" : "#F3F6FA", color: active ? "#3A4FC0" : "#5D6878" }}
                >
                  <User size={16} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span style={{ fontWeight: 500, fontSize: 14, color: "#1B2230" }}>{d.delegateName ?? d.delegate_id}</span>
                    {d.delegateDesignation && (
                      <span style={{ fontSize: 12, color: "#5D6878" }}>{d.delegateDesignation}</span>
                    )}
                    {active && (
                      <span className="inline-flex items-center" style={{ gap: 6, height: 22, padding: "0 8px", borderRadius: 6, fontSize: 12, background: "#EAF6EF", color: "#1F6B47" }}>
                        <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#2F9E6B" }} />
                        Active
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 12, color: "#5D6878", marginTop: 3 }}>
                    {fmtDate(d.start_date)} – {fmtDate(d.end_date)}
                    {d.reason && <span style={{ marginLeft: 8 }}>· {d.reason}</span>}
                  </div>
                  {d.formNames && d.formNames.length > 0 ? (
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {d.formNames.map((name) => (
                        <span key={name} style={{ padding: "0 8px", lineHeight: "22px", fontSize: 12, borderRadius: 6, background: "#EEF1FD", color: "#3A4FC0" }}>{name}</span>
                      ))}
                    </div>
                  ) : (
                    <div style={{ fontSize: 12, color: "#8A94A3", marginTop: 2 }}>All forms</div>
                  )}
                </div>
                <button
                  onClick={() => handleDelete(d.id)}
                  style={{ width: 32, height: 32, display: "inline-flex", alignItems: "center", justifyContent: "center", borderRadius: 8, background: "#FFFFFF", border: "1px solid #EAEAEC", color: "#B4372D", cursor: "pointer" }}
                  title="Remove delegation"
                  aria-label="Remove delegation"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Handing a leaver's work over rewrites the org chart, so it is for
          whoever keeps it (org.manage); the database refuses anybody else. */}
      {can("org.manage") && <LeaverHandOver actor={currentUser.employee_id} />}
    </div>
  );
}

// ---------------------------------------------------------------------
// Somebody is leaving.
//
// "Leavers' delegation." Delegation above covers a period; a leaver
// needs everything handed over for good — every step waiting on them,
// every rule, slab and department role that names them, and their
// reports. hand_over does it in one transaction and keeps their row,
// marked as left, because the trail still names them.
// ---------------------------------------------------------------------
function LeaverHandOver({ actor }: { actor: string }) {
  const [people, setPeople] = useState<{ employee_id: string; name: string; designation: string | null; active: boolean }[]>([]);
  const [leaver, setLeaver] = useState("");
  const [successor, setSuccessor] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data } = await db.from("employees").select("employee_id, name, designation, active").order("name");
    setPeople((data ?? []) as typeof people);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function go() {
    if (!leaver || !successor) return;
    setBusy(true);
    const { data, error } = await handOver(leaver, successor, actor);
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    const who = (id: string) => people.find((p) => p.employee_id === id)?.name ?? id;
    toast.success(`${who(leaver)}'s work is now ${who(successor)}'s — ${data ?? 0} open or upcoming steps moved`);
    setLeaver(""); setSuccessor("");
    void load();
  }

  const active = people.filter((p) => p.active !== false);
  const left = people.filter((p) => p.active === false);
  const sel: React.CSSProperties = { height: 36, padding: "0 10px", fontSize: 13, border: "1px solid #E3E8EF", borderRadius: 9, background: "#fff", color: "#0F0F12", minWidth: 200 };

  return (
    <div className="bg-white mt-8" style={{ border: "1px solid #E3E8EF", borderRadius: 16, boxShadow: "0 1px 2px rgba(16,16,24,0.04)", padding: "16px 20px" }}>
      <div style={{ fontSize: 14.5, fontWeight: 500, color: "#0F0F12" }}>Somebody is leaving</div>
      <p style={{ fontSize: 13, color: "#6B6B76", margin: "4px 0 12px" }}>
        Hand everything of theirs to a successor for good: the approvals waiting on them now and later,
        every rule and department role that names them, and the people who report to them.
      </p>
      <div className="flex gap-2 flex-wrap items-center">
        <select value={leaver} onChange={(e) => setLeaver(e.target.value)} aria-label="Who is leaving" style={sel}>
          <option value="">Who is leaving…</option>
          {active.map((p) => <option key={p.employee_id} value={p.employee_id}>{p.name}{p.designation ? ` — ${p.designation}` : ""}</option>)}
        </select>
        <span style={{ fontSize: 13, color: "#5D6878" }}>hands over to</span>
        <select value={successor} onChange={(e) => setSuccessor(e.target.value)} aria-label="Who takes over" style={sel}>
          <option value="">Who takes over…</option>
          {active.filter((p) => p.employee_id !== leaver).map((p) => <option key={p.employee_id} value={p.employee_id}>{p.name}{p.designation ? ` — ${p.designation}` : ""}</option>)}
        </select>
        <button
          onClick={go}
          disabled={!leaver || !successor || busy}
          style={{ height: 36, padding: "0 16px", fontSize: 13.5, fontWeight: 500, borderRadius: 9, border: "none", background: !leaver || !successor || busy ? "#F2F4F7" : "#B4372D", color: !leaver || !successor || busy ? "#9A9AA3" : "#fff", cursor: !leaver || !successor || busy ? "default" : "pointer" }}
        >
          Hand over
        </button>
      </div>
      {left.length > 0 && (
        <div style={{ fontSize: 12, color: "#9A9AA3", marginTop: 10 }}>
          Left: {left.map((p) => p.name).join(", ")}
        </div>
      )}
    </div>
  );
}
