import { createFileRoute } from "@tanstack/react-router";
import { DateInput } from "@/components/DateInput";
import { useCallback, useEffect, useState } from "react";
import { ArrowRight, CalendarDays, CircleCheck, Plus, Trash2, User, UserCog } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
    color: "#0F0F12",
    boxSizing: "border-box",
    fontFamily: "inherit",
  };

  return (
    <div className="flex flex-col" data-page="delegation" style={{ padding: "18px 28px 40px", gap: 16 }}>
      <div className="flex items-start justify-between flex-wrap" style={{ gap: 12, padding: "4px 2px 0" }}>
        <div className="flex flex-col" style={{ gap: 3 }}>
          <h1 style={{ margin: 0 }}>Delegation</h1>
          <p style={{ margin: 0, fontSize: 13.5, color: "#6B6B76" }}>Let a colleague approve for you while you are away.</p>
        </div>
        <div className="flex items-center flex-wrap rd-header-actions" style={{ gap: 8 }}>
          {/* Handing a leaver's work over rewrites the org chart, so it is for
              whoever keeps it (org.manage); the database refuses anybody else. */}
          {can("org.manage") && <DelegLeaverButton actor={currentUser.employee_id} />}
          <button
            onClick={() => setShowForm(true)}
            className="primary-action inline-flex items-center"
            style={{ gap: 7, height: 38, padding: "0 16px", borderRadius: 10, fontSize: 13.5, fontWeight: 500, background: "#4A6FA5", color: "#fff", border: "none", cursor: "pointer" }}
          >
            <Plus size={15} /> New delegation
          </button>
        </div>
      </div>

      {/* Active delegation banner */}
      {delegations.filter(isActive).map((d) => (
        <div
          key={"b" + d.id}
          className="flex items-center"
          style={{ gap: 10, padding: "12px 16px", background: "#EFF3F9", borderRadius: 14, fontSize: 13.5, color: "#34557F" }}
        >
          <CalendarDays size={16} style={{ flexShrink: 0 }} />
          <span>
            <strong style={{ fontWeight: 600 }}>{d.delegateName ?? d.delegate_id}</strong> is approving for you until{" "}
            <strong style={{ fontWeight: 600 }}>{fmtDate(d.end_date)}</strong>
            {d.reason ? ` · ${d.reason}` : ""}
          </span>
        </div>
      ))}

      <DelegSwitch
        canHand={can("org.manage")}
        count={loading ? null : delegations.length}
        mine={
          <section aria-label="Your delegations" style={{ background: "#FFFFFF", borderRadius: 20, boxShadow: "0 1px 2px rgba(16,24,40,.04),0 8px 24px -12px rgba(16,24,40,.08)", overflow: "hidden" }}>
            <div className="flex items-center" style={{ gap: 8, padding: "16px 20px" }}>
              <h2 style={{ margin: 0 }}>Your delegations</h2>
              {!loading && (
                <span style={{ fontSize: 12, padding: "0 8px", lineHeight: "20px", borderRadius: 999, background: "#F1F3F6", color: "#6B6B76" }}>{delegations.length}</span>
              )}
            </div>
            {loading ? (
              <div style={{ padding: "20px", fontSize: 13, color: "#9A9AA3" }}>Loading…</div>
            ) : delegations.length === 0 ? (
              <div className="flex flex-col items-center text-center" style={{ padding: "32px 20px 36px", gap: 6, borderTop: "1px solid #EEF0F4" }}>
                <span style={{ width: 52, height: 52, borderRadius: "50%", background: "#E8EEF7", color: "#4A6FA5", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 8 }}>
                  <User size={22} />
                </span>
                <span style={{ fontSize: 15, fontWeight: 500, color: "#0F0F12" }}>No delegations yet</span>
                {/* Empty, as the design left it; it keeps the card's bottom gap. */}
                <span style={{ fontSize: 13, color: "#7A7F8C" }} />
              </div>
            ) : (
              // Columns come from .deleg-row in redesign.css.
              <div role="table">
                <div role="row" className="deleg-row deleg-head">
                  {["Delegate", "Period", "Forms", "Reason", "Status", ""].map((h, hi) => <span key={hi} role="columnheader">{h}</span>)}
                </div>
                {delegations.map((d) => {
                  const active = isActive(d);
                  const ended = !active && d.end_date < todayInOrg();
                  const name = d.delegateName ?? d.delegate_id;
                  return (
                    <div key={d.id} role="row" className="deleg-row">
                      <span className="flex items-center min-w-0" style={{ gap: 12 }}>
                        <span style={{ width: 34, height: 34, borderRadius: "50%", background: "#E8EEF7", color: "#34557F", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, fontSize: 12, fontWeight: 600 }}>
                          {initials(name)}
                        </span>
                        <span className="flex flex-col min-w-0">
                          <span className="truncate" style={{ fontSize: 14, fontWeight: 500, color: "#0F0F12" }}>{name}</span>
                          {d.delegateDesignation && <span className="truncate" style={{ fontSize: 12.5, color: "#7A7F8C" }}>{d.delegateDesignation}</span>}
                        </span>
                      </span>
                      <span style={{ fontSize: 13, color: "#3F3F46", fontVariantNumeric: "tabular-nums" }}>
                        {fmtDate(d.start_date)} – {fmtDate(d.end_date)}
                      </span>
                      <span className="flex flex-wrap" style={{ gap: 4 }}>
                        {d.formNames && d.formNames.length > 0 ? (
                          d.formNames.map((n) => (
                            <span key={n} style={{ padding: "0 8px", lineHeight: "22px", fontSize: 12, borderRadius: 999, background: "#F2F4F7", color: "#3F3F46" }}>{n}</span>
                          ))
                        ) : (
                          <span style={{ fontSize: 13, color: "#7A7F8C" }}>All forms</span>
                        )}
                      </span>
                      <span className="truncate" style={{ fontSize: 13, color: "#6B6B76" }}>{d.reason || "—"}</span>
                      <span>
                        <span style={{ fontSize: 12, fontWeight: 500, padding: "3px 10px", borderRadius: 999, background: active ? "#E9F5EE" : ended ? "#F2F4F7" : "#E8EEF7", color: active ? "#1F6B47" : ended ? "#6B6B76" : "#34557F" }}>
                          {active ? "Active" : ended ? "Ended" : "Scheduled"}
                        </span>
                      </span>
                      <span style={{ display: "flex", justifyContent: "flex-end" }}>
                        <button
                          onClick={() => handleDelete(d.id)}
                          title="Remove delegation"
                          aria-label="Remove delegation"
                          style={{ width: 34, height: 34, display: "inline-flex", alignItems: "center", justifyContent: "center", borderRadius: 10, background: "#F2F4F7", border: "none", color: "#B4372D", cursor: "pointer" }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        }
      />

      {/* New delegation, in a dialog (inputs restyled by .deleg-modal). */}
      <Dialog open={showForm} onOpenChange={(o) => setShowForm(!!o)}>
        <DialogContent className="deleg-modal" style={{ maxWidth: 520, borderRadius: 20, border: 0 }}>
          <DialogHeader>
            <DialogTitle>New delegation</DialogTitle>
            <DialogDescription>{null}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col" style={{ gap: 14 }}>
            <label className="flex flex-col" style={{ gap: 6 }}>
              <span className="deleg-label">Delegate</span>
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
            </label>

            <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <label className="flex flex-col" style={{ gap: 6 }}>
                <span className="deleg-label">From</span>
                <DateInput style={inputStyle} value={startDate} onChange={(iso) => setStartDate(iso)} />
              </label>
              <label className="flex flex-col" style={{ gap: 6 }}>
                <span className="deleg-label">Until</span>
                <DateInput style={inputStyle} value={endDate} onChange={(iso) => setEndDate(iso)} />
              </label>
            </div>

            <label className="flex flex-col" style={{ gap: 6 }}>
              <span className="deleg-label">Reason (optional)</span>
              <input style={inputStyle} placeholder="e.g. Annual leave" value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>

            {/* None picked means every form. */}
            <div className="flex flex-col" style={{ gap: 6 }}>
              <span className="deleg-label">Only for these forms (optional)</span>
              {availableForms.length === 0 ? (
                <span style={{ fontSize: 12.5, color: "#9A9AA3" }}>No published forms.</span>
              ) : (
                <div className="flex flex-wrap" style={{ gap: 6, maxHeight: 150, overflowY: "auto" }}>
                  {availableForms.map((f) => {
                    const checked = selectedFormIds.includes(f.id);
                    return (
                      <button
                        key={f.id}
                        type="button"
                        aria-pressed={checked}
                        onClick={() => setSelectedFormIds((ids) => checked ? ids.filter((id) => id !== f.id) : [...ids, f.id])}
                        style={{ height: 30, padding: "0 12px", borderRadius: 999, border: 0, cursor: "pointer", fontSize: 12.5, fontWeight: 500, background: checked ? "#4A6FA5" : "#F2F4F7", color: checked ? "#FFFFFF" : "#3F3F46" }}
                      >
                        {f.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          <DialogFooter style={{ gap: 8 }}>
            <button onClick={() => setShowForm(false)} style={{ height: 38, padding: "0 16px", borderRadius: 10, fontSize: 13.5, background: "#F2F4F7", border: "none", color: "#3F3F46", cursor: "pointer" }}>
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="primary-action"
              style={{ height: 38, padding: "0 18px", borderRadius: 10, fontSize: 13.5, fontWeight: 500, background: "#4A6FA5", color: "#fff", border: "none", cursor: saving ? "not-allowed" : "pointer", opacity: saving ? 0.6 : 1 }}
            >
              {saving ? "Saving…" : "Save delegation"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const initials = (n: string) => String(n).split(" ").map((w) => w[0]).slice(0, 2).join("");

// Your delegations, and for whoever keeps the org chart a second tab with
// every leaver hand-over done so far. A finished hand-over (the
// "rd-handover" event) switches to that tab so the new row is in view.
function DelegSwitch({ canHand, count, mine }: { canHand: boolean; count: number | null; mine: React.ReactNode }) {
  const [view, setView] = useState<"mine" | "hand">("mine");
  const [handN, setHandN] = useState<number | null>(null);
  useEffect(() => {
    const f = () => setView("hand");
    window.addEventListener("rd-handover", f);
    return () => window.removeEventListener("rd-handover", f);
  }, []);
  const tab = (id: "mine" | "hand", label: string, c: number | null) => {
    const on = view === id;
    return (
      <button
        type="button"
        onClick={() => setView(id)}
        data-active={on ? "true" : undefined}
        className="approvals-tab"
        style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 34, padding: "0 14px", borderRadius: 10, fontSize: 13.5, fontWeight: 500, border: 0, cursor: "pointer", color: on ? "#FFFFFF" : "#3F3F46", background: on ? "#4A6FA5" : "transparent" }}
      >
        {label}
        {c != null && <span style={{ fontSize: 12, padding: "0 7px", lineHeight: "18px", borderRadius: 999, background: on ? "rgba(255,255,255,.22)" : "#F1F3F6", color: on ? "#FFFFFF" : "#6B6B76" }}>{c}</span>}
      </button>
    );
  };
  return (
    <>
      {canHand && (
        <nav aria-label="Delegation views" className="inline-flex" style={{ gap: 4, padding: 4, borderRadius: 14, background: "#FFFFFF", boxShadow: "0 1px 2px rgba(16,24,40,.04)", alignSelf: "flex-start" }}>
          {tab("mine", "Your delegations", count)}
          {tab("hand", "Hand-overs", handN)}
        </nav>
      )}
      {!canHand || view === "mine" ? mine : <HandOverHistory onCount={setHandN} />}
      {/* Mounted out of sight so the Hand-overs tab has its count. */}
      {canHand && view === "mine" && <span style={{ display: "none" }}><HandOverHistory onCount={setHandN} /></span>}
    </>
  );
}

// Every hand-over so far, read back from the activity log line that
// hand_over writes ("Handed everything of X over to Y").
function HandOverHistory({ onCount }: { onCount?: (n: number) => void }) {
  const [rows, setRows] = useState<{ id: string; from: string; to: string; by: string; at: string | null }[] | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const f = () => setTick((x) => x + 1);
    window.addEventListener("rd-handover", f);
    return () => window.removeEventListener("rd-handover", f);
  }, []);
  useEffect(() => {
    let live = true;
    (async () => {
      const { data } = await db.from("activity_log").select("*").ilike("detail", "Handed everything of %").order("created_at", { ascending: false });
      const list = (data ?? []) as { id: string; actor_id: string | null; detail: string | null; created_at: string | null }[];
      const ids = Array.from(new Set(list.map((q) => q.actor_id).filter(Boolean) as string[]));
      const names: Record<string, string> = {};
      if (ids.length) {
        const { data: em } = await db.from("employees").select("employee_id, name").in("employee_id", ids);
        (em ?? []).forEach((v) => { names[v.employee_id] = v.name; });
      }
      if (!live) return;
      onCount?.(list.length);
      setRows(list.map((q) => {
        const m = /^Handed everything of (.+?) over to (.+?)\.?$/.exec(q.detail ?? "") ?? [];
        return { id: q.id, from: m[1] ?? "—", to: m[2] ?? "—", by: names[q.actor_id ?? ""] ?? q.actor_id ?? "—", at: q.created_at };
      }));
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);

  return (
    <section aria-label="Hand-overs" style={{ background: "#FFFFFF", borderRadius: 20, boxShadow: "0 1px 2px rgba(16,24,40,.04),0 8px 24px -12px rgba(16,24,40,.08)", overflow: "hidden" }}>
      <div className="flex items-center" style={{ gap: 8, padding: "16px 20px" }}>
        <h2 style={{ margin: 0 }}>Hand-overs</h2>
        {rows && <span style={{ fontSize: 12, padding: "0 8px", lineHeight: "20px", borderRadius: 999, background: "#F1F3F6", color: "#6B6B76" }}>{rows.length}</span>}
      </div>
      {rows === null ? (
        <div style={{ padding: 20, fontSize: 13, color: "#9A9AA3" }}>Loading…</div>
      ) : rows.length === 0 ? (
        <div style={{ padding: "28px 20px 32px", borderTop: "1px solid #EEF0F4", fontSize: 13, color: "#7A7F8C", textAlign: "center" }}>No hand-overs yet.</div>
      ) : (
        <div role="table">
          <div role="row" className="deleg-row deleg-head handover-row">
            {["Left", "", "Taken over by", "Done by", "Date", "Status"].map((h, i) => <span key={i} role="columnheader">{h}</span>)}
          </div>
          {rows.map((q) => (
            <div key={q.id} role="row" className="deleg-row handover-row">
              <span className="flex items-center min-w-0" style={{ gap: 12 }}>
                <span style={{ width: 34, height: 34, borderRadius: "50%", background: "#F2F4F7", color: "#6B6B76", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, fontSize: 12, fontWeight: 600 }}>{initials(q.from)}</span>
                <span className="truncate" style={{ fontSize: 14, fontWeight: 500, color: "#0F0F12" }}>{q.from}</span>
              </span>
              <span style={{ color: "#B9B9C0", display: "flex", justifyContent: "center" }}><ArrowRight size={16} /></span>
              <span className="flex items-center min-w-0" style={{ gap: 12 }}>
                <span style={{ width: 34, height: 34, borderRadius: "50%", background: "#E8EEF7", color: "#34557F", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, fontSize: 12, fontWeight: 600 }}>{initials(q.to)}</span>
                <span className="truncate" style={{ fontSize: 14, fontWeight: 500, color: "#0F0F12" }}>{q.to}</span>
              </span>
              <span className="truncate" style={{ fontSize: 13, color: "#6B6B76" }}>{q.by}</span>
              <span style={{ fontSize: 13, color: "#3F3F46", fontVariantNumeric: "tabular-nums" }}>{q.at ? fmtDate(q.at) : "—"}</span>
              <span>
                <span style={{ fontSize: 12, fontWeight: 500, padding: "3px 10px", borderRadius: 999, background: "#E9F5EE", color: "#1F6B47" }}>Completed</span>
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// The leaver hand-over lives in a dialog behind a header button; the
// card's own heading and blurb are hidden there by .leaver-modal.
function DelegLeaverButton({ actor }: { actor: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="rd-btn-secondary inline-flex items-center"
        style={{ gap: 7, height: 38, padding: "0 16px", borderRadius: 10, fontSize: 13.5, fontWeight: 500, cursor: "pointer" }}
      >
        <UserCog size={15} /> Hand over a leaver
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="deleg-modal leaver-modal" style={{ maxWidth: 520, borderRadius: 20, border: 0 }}>
          <DialogHeader>
            <DialogTitle>Hand over a leaver</DialogTitle>
            <DialogDescription>{null}</DialogDescription>
          </DialogHeader>
          <LeaverHandOver actor={actor} />
        </DialogContent>
      </Dialog>
    </>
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
  // What the last hand-over moved, shown in place of the form until
  // "Hand over someone else".
  const [done, setDone] = useState<{ from: string; to: string; n: number } | null>(null);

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
    setDone({ from: who(leaver), to: who(successor), n: (data as number | null) ?? 0 });
    // The Hand-overs tab reloads and comes forward.
    window.dispatchEvent(new Event("rd-handover"));
    setLeaver(""); setSuccessor("");
    void load();
  }

  const active = people.filter((p) => p.active !== false);
  const left = people.filter((p) => p.active === false);
  const sel: React.CSSProperties = { height: 36, padding: "0 10px", fontSize: 13, border: "1px solid #EAEAEC", borderRadius: 9, background: "#fff", color: "#0F0F12", minWidth: 200 };

  if (done) {
    return (
      <div className="leaver-done flex flex-col items-center text-center" style={{ gap: 8, padding: "8px 0 4px" }}>
        <span style={{ width: 56, height: 56, borderRadius: "50%", background: "#E9F5EE", color: "#1F6B47", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 4 }}>
          <CircleCheck size={28} />
        </span>
        <span style={{ fontSize: 17, fontWeight: 600, color: "#0F0F12" }}>Hand-over complete</span>
        <span style={{ fontSize: 13.5, color: "#3F3F46", lineHeight: 1.55, maxWidth: 400 }}>
          <strong>{done.from}</strong> has left. Everything they owned now belongs to <strong>{done.to}</strong>.
        </span>
        <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 8, width: "100%", marginTop: 8 }}>
          <div style={{ background: "#F5F6F9", borderRadius: 12, padding: "12px 14px", textAlign: "left" }}>
            <div style={{ fontSize: 22, fontWeight: 600, color: "#0F0F12" }}>{done.n}</div>
            <div style={{ fontSize: 12.5, color: "#6B6B76" }}>approval steps moved</div>
          </div>
          <div style={{ background: "#F5F6F9", borderRadius: 12, padding: "12px 14px", textAlign: "left" }}>
            <div style={{ fontSize: 13.5, fontWeight: 500, color: "#0F0F12", marginTop: 4 }}>Rules, roles, reports</div>
            <div style={{ fontSize: 12.5, color: "#6B6B76" }}>and direct reports moved</div>
          </div>
        </div>
        <button onClick={() => setDone(null)} style={{ marginTop: 8, height: 38, padding: "0 16px", borderRadius: 10, fontSize: 13.5, fontWeight: 500, background: "#F2F4F7", border: "none", color: "#3F3F46", cursor: "pointer" }}>
          Hand over someone else
        </button>
      </div>
    );
  }

  return (
    <div className="bg-white mt-8" style={{ border: "1px solid #EAEAEC", borderRadius: 16, boxShadow: "0 1px 2px rgba(16,16,24,0.04)", padding: "16px 20px" }}>
      <div style={{ fontSize: 14.5, fontWeight: 500, color: "#0F0F12" }}>Somebody is leaving</div>
      <p style={{ fontSize: 13, color: "#6B6B76", margin: "4px 0 12px" }}>
        Move everything a leaver owns to their successor: approvals, rules, roles and reports.
      </p>
      <div className="flex gap-2 flex-wrap items-center">
        <select value={leaver} onChange={(e) => setLeaver(e.target.value)} aria-label="Who is leaving" style={sel}>
          <option value="">Who is leaving…</option>
          {active.map((p) => <option key={p.employee_id} value={p.employee_id}>{p.name}{p.designation ? ` — ${p.designation}` : ""}</option>)}
        </select>
        <span style={{ fontSize: 13, color: "#6B6B76" }}>hands over to</span>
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
