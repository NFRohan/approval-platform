// =====================================================================
// The approvals a form adds by hand, as stages.
//
// Stages run one after another. Everybody in a stage is asked at the same
// time; people given the same track inside a stage go in order along it.
// A stage with several tracks clears when all of them do, or when any N
// do. That is the whole of what the engine needs to lay out the scope of
// work's shapes: a sequence (one person per stage), clearance from five
// departments at once, the division's own LM → HoD → HRBP → CXO running
// alongside them on one track, and "any two of three accessors".
//
// An approver is a person or an organisational role, resolved when the
// request is raised, and may apply only when an answer says so.
// app.rule_role / app.resolve_role in db/005_chain.sql are the roles.
// =====================================================================

import { useState } from "react";
import { Plus, Trash2, GitBranch, Filter, AlarmClock } from "lucide-react";
import { CONDITION_OPS, ROLE_OPTIONS, SLA_DEFAULTS, newApprover, newId, trackCount, type Stage, type StageApprover } from "./stages";

type EmployeeOption = { employee_id: string; name: string; designation: string | null };

const input: React.CSSProperties = {
  padding: "6px 8px",
  fontSize: 12.5,
  border: "1px solid #E3E8EF",
  borderRadius: 6,
  background: "#fff",
  color: "#1B2230",
};

export function StageEditor({
  stages,
  onChange,
  employees,
  fieldLabels,
  lock = "none",
}: {
  stages: Stage[];
  onChange: (next: Stage[]) => void;
  employees: EmployeeOption[];
  fieldLabels: string[];
  /**
   * What this person may not change. "structure": who approves and the
   * shape of the route are fixed, only task settings (deadline, reminder,
   * SLA, signature) can change. "all": nothing can. The database refuses
   * the rest anyway; this keeps the screen from pretending otherwise.
   */
  lock?: "none" | "structure" | "all";
}) {
  const fixed = lock !== "none";
  const setStage = (id: string, patch: Partial<Stage>) =>
    onChange(stages.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const setApprover = (stageId: string, apId: string, patch: Partial<StageApprover>) =>
    onChange(
      stages.map((s) =>
        s.id === stageId
          ? { ...s, approvers: s.approvers.map((a) => (a.id === apId ? { ...a, ...patch } : a)) }
          : s,
      ),
    );
  // The SLA row of each approver: open when asked for, or when the step
  // already has timing of its own.
  const [slaOpen, setSlaOpen] = useState<Record<string, boolean>>({});
  const hasSla = (a: StageApprover) => a.warnHours != null || a.escalateDays != null || a.escalateLevels != null;
  const num = (v: string, lo: number, hi: number) => (v === "" ? null : Math.min(hi, Math.max(lo, Math.round(Number(v) || 0))));

  return (
    <section className="bg-white" style={{ border: "1px solid #E3E8EF", borderRadius: 16, boxShadow: "0 1px 2px rgba(30,45,70,0.04)", overflow: "hidden" }}>
      <fieldset disabled={lock === "all"} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
      <div style={{ padding: "12px 16px", background: "#FBFCFD", borderBottom: "1px solid #E3E8EF" }}>
        <div style={{ fontSize: 13, fontWeight: 500, color: "#1B2230" }}>Further approval stages</div>
        <div style={{ fontSize: 12, color: "#5D6878", marginTop: 2 }}>
          Stages run one after another, after the ones above. Everybody in a stage is asked at the
          same time; give people the same track to have them go in order along it.
        </div>
      </div>

      {stages.length === 0 && (
        <div style={{ padding: "16px", fontSize: 12.5, color: "#8A94A3" }}>No further stages.</div>
      )}

      {stages.map((stage, si) => {
        const tracks = trackCount(stage);
        return (
          <div key={stage.id} data-stage={si} style={{ borderTop: si === 0 ? "none" : "1px solid #F0F3F7", padding: "14px 16px" }}>
            <div className="flex items-center gap-2 mb-3">
              <span
                className="inline-flex items-center justify-center rounded-full"
                style={{ width: 22, height: 22, fontSize: 11, fontWeight: 500, background: "#EEF1FD", color: "#3A4FC0" }}
              >
                {si + 1}
              </span>
              <input
                value={stage.label}
                onChange={(e) => setStage(stage.id, { label: e.target.value })}
                placeholder="Stage name (optional) — e.g. Departmental clearance"
                aria-label={`Stage ${si + 1} name`}
                disabled={fixed}
                style={{ ...input, flex: 1 }}
              />
              <button
                onClick={() => onChange(stages.filter((s) => s.id !== stage.id))}
                aria-label={`Remove stage ${si + 1}`}
                disabled={fixed}
                style={{ padding: 6, background: "none", border: "none", color: "#B91C1C", cursor: "pointer" }}
              >
                <Trash2 size={14} />
              </button>
            </div>

            <div className="flex flex-col gap-2">
              {stage.approvers.map((a) => (
                <div key={a.id} className="rounded-lg" style={{ border: "1px solid #F0F3F7", padding: "8px 10px", background: "#FBFCFD" }}>
                  <div className="flex items-center gap-2 flex-wrap">
                    <select
                      value={a.who}
                      onChange={(e) => setApprover(stage.id, a.id, { who: e.target.value })}
                      aria-label="Approver"
                      disabled={fixed}
                      style={{ ...input, flex: "1 1 220px" }}
                    >
                      <option value="">Choose a person or a role…</option>
                      <optgroup label="Roles — resolved for each requester">
                        {ROLE_OPTIONS.map((r) => (
                          <option key={r.value} value={`role:${r.value}`}>{r.label}</option>
                        ))}
                      </optgroup>
                      <optgroup label="People">
                        {employees.map((e) => (
                          <option key={e.employee_id} value={e.employee_id}>
                            {e.name}{e.designation ? ` — ${e.designation}` : ""}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                    {stage.approvers.length > 1 && (
                      <label className="inline-flex items-center gap-1" style={{ fontSize: 11.5, color: "#5D6878" }}>
                        <GitBranch size={12} />
                        <input
                          value={a.track}
                          onChange={(e) => setApprover(stage.id, a.id, { track: e.target.value })}
                          placeholder="own track"
                          aria-label="Track"
                          disabled={fixed}
                          style={{ ...input, width: 120 }}
                        />
                      </label>
                    )}
                    <label className="inline-flex items-center gap-1" style={{ fontSize: 11.5, color: "#5D6878" }}>
                      <input
                        type="number"
                        min={1}
                        value={a.deadlineDays}
                        onChange={(e) => setApprover(stage.id, a.id, { deadlineDays: Math.max(1, Number(e.target.value) || 1) })}
                        aria-label="Working days to respond"
                        style={{ ...input, width: 56 }}
                      />
                      working days
                    </label>
                    <label className="inline-flex items-center gap-1" style={{ fontSize: 11.5, color: "#5D6878" }}
                      title="Remind whoever holds the step at this interval until it is decided, e.g. every 12 hours">
                      remind every
                      <input
                        type="number"
                        min={1}
                        max={168}
                        value={a.remindHours ?? ""}
                        placeholder="—"
                        onChange={(e) => {
                          const n = Number(e.target.value);
                          setApprover(stage.id, a.id, { remindHours: e.target.value === "" || !n ? null : Math.min(168, Math.max(1, Math.round(n))) });
                        }}
                        aria-label="Remind every so many hours"
                        style={{ ...input, width: 52 }}
                      />
                      h
                    </label>
                    <button
                      onClick={() =>
                        setApprover(stage.id, a.id, {
                          condition: a.condition ? null : { field: fieldLabels[0] ?? "", op: "eq", value: "" },
                        })
                      }
                      title={a.condition ? "Always ask them" : "Only ask them when an answer says so"}
                      disabled={fixed}
                      className="inline-flex items-center gap-1 rounded-md"
                      style={{
                        padding: "5px 8px", fontSize: 11.5, cursor: "pointer",
                        border: `1px solid ${a.condition ? "#D3DAF7" : "#E3E8EF"}`,
                        background: a.condition ? "#EEF1FD" : "#fff",
                        color: a.condition ? "#3A4FC0" : "#5D6878",
                      }}
                    >
                      <Filter size={11} /> {a.condition ? "Only when…" : "Always"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSlaOpen((o) => ({ ...o, [a.id]: !(o[a.id] ?? hasSla(a)) }))}
                      title="When to warn before the deadline and whom to escalate to after it"
                      aria-label="SLA timing"
                      aria-expanded={slaOpen[a.id] ?? hasSla(a)}
                      className="inline-flex items-center gap-1 rounded-md"
                      style={{
                        padding: "5px 8px", fontSize: 11.5, cursor: "pointer",
                        border: `1px solid ${hasSla(a) ? "#D3DAF7" : "#E3E8EF"}`,
                        background: hasSla(a) ? "#EEF1FD" : "#fff",
                        color: hasSla(a) ? "#3A4FC0" : "#5D6878",
                      }}
                    >
                      <AlarmClock size={11} /> SLA
                    </button>
                    <label className="inline-flex items-center gap-1" style={{ fontSize: 11.5, color: "#4A5668" }}>
                      <input
                        type="checkbox"
                        checked={!!a.requireSignature}
                        onChange={(e) => setApprover(stage.id, a.id, { requireSignature: e.target.checked })}
                        aria-label="Signature required"
                      />
                      Signature
                    </label>
                    <input
                      value={a.flag ?? ""}
                      onChange={(e) => setApprover(stage.id, a.id, { flag: e.target.value || null })}
                      placeholder="flag"
                      title="Mark the request with this when this step is on its route, e.g. Exceptional"
                      aria-label="Flag"
                      disabled={fixed}
                      style={{ ...input, width: 90 }}
                    />
                    <button
                      onClick={() => setStage(stage.id, { approvers: stage.approvers.filter((x) => x.id !== a.id) })}
                      aria-label="Remove approver"
                      disabled={fixed}
                      style={{ padding: 6, background: "none", border: "none", color: "#B91C1C", cursor: "pointer" }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                  {(slaOpen[a.id] ?? hasSla(a)) && (
                    <div className="flex items-center gap-2 flex-wrap mt-2" style={{ fontSize: 12, color: "#4A5668" }} data-sla="">
                      <span>Before the deadline: warn</span>
                      <input
                        type="number" min={0} max={168}
                        value={a.warnHours ?? ""}
                        placeholder={String(SLA_DEFAULTS.warnHours)}
                        onChange={(e) => setApprover(stage.id, a.id, { warnHours: num(e.target.value, 0, 168) })}
                        aria-label="Warn this many hours before the deadline"
                        style={{ ...input, width: 56 }}
                      />
                      <span>hours ahead (0 for no warning).</span>
                      <span>After it: escalate</span>
                      <input
                        type="number" min={0} max={30}
                        value={a.escalateDays ?? ""}
                        placeholder={String(SLA_DEFAULTS.escalateDays)}
                        onChange={(e) => setApprover(stage.id, a.id, { escalateDays: num(e.target.value, 0, 30) })}
                        aria-label="Escalate this many working days after the deadline"
                        style={{ ...input, width: 52 }}
                      />
                      <span>working days late, up</span>
                      <select
                        value={a.escalateLevels ?? ""}
                        onChange={(e) => setApprover(stage.id, a.id, { escalateLevels: e.target.value === "" ? null : Number(e.target.value) })}
                        aria-label="Escalation levels"
                        style={input}
                      >
                        <option value="">1 level (the usual)</option>
                        <option value="0">no levels: never escalate</option>
                        <option value="1">1 level: their manager</option>
                        <option value="2">2 levels: and the manager above</option>
                        <option value="3">3 levels</option>
                      </select>
                      <span>of the approver's reporting line.</span>
                    </div>
                  )}
                  {a.condition && (
                    <div className="flex items-center gap-2 flex-wrap mt-2" style={{ fontSize: 12, color: "#4A5668" }}>
                      <span>Only when</span>
                      <select
                        value={a.condition.field}
                        onChange={(e) => setApprover(stage.id, a.id, { condition: { ...a.condition!, field: e.target.value } })}
                        aria-label="Condition question"
                        disabled={fixed}
                        style={input}
                      >
                        {fieldLabels.length === 0 && <option value="">(this form has no questions)</option>}
                        {fieldLabels.map((f) => <option key={f} value={f}>{f}</option>)}
                      </select>
                      <select
                        value={a.condition.op}
                        onChange={(e) => setApprover(stage.id, a.id, { condition: { ...a.condition!, op: e.target.value } })}
                        aria-label="Condition operator"
                        disabled={fixed}
                        style={input}
                      >
                        {CONDITION_OPS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                      {!["empty", "not_empty"].includes(a.condition.op) && (
                        <input
                          value={a.condition.value}
                          onChange={(e) => setApprover(stage.id, a.id, { condition: { ...a.condition!, value: e.target.value } })}
                          placeholder="value"
                          aria-label="Condition value"
                        disabled={fixed}
                          style={{ ...input, width: 160 }}
                        />
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between gap-3 flex-wrap mt-3">
              <button
                onClick={() => setStage(stage.id, { approvers: [...stage.approvers, newApprover()] })}
                disabled={fixed}
                className="inline-flex items-center gap-1 rounded-md"
                style={{ padding: "5px 10px", fontSize: 12, border: "1px solid #E3E8EF", background: "#fff", color: "#344050", cursor: "pointer" }}
              >
                <Plus size={12} /> Add someone to this stage
              </button>
              {tracks > 1 && (
                <label className="inline-flex items-center gap-2" style={{ fontSize: 12, color: "#4A5668" }}>
                  Clears when
                  <select
                    value={stage.quorum ?? ""}
                    onChange={(e) => setStage(stage.id, { quorum: e.target.value ? Number(e.target.value) : null })}
                    aria-label="Clears when"
                    disabled={fixed}
                    style={input}
                  >
                    <option value="">all {tracks} tracks have</option>
                    {Array.from({ length: tracks - 1 }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>any {n} of {tracks}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          </div>
        );
      })}

      <div style={{ padding: "12px 16px", borderTop: "1px solid #F0F3F7", background: "#FBFCFD" }}>
        <button
          disabled={fixed}
          onClick={() => onChange([...stages, { id: newId("st"), label: "", quorum: null, approvers: [newApprover()] }])}
          className="inline-flex items-center gap-1 rounded-md"
          style={{ padding: "6px 12px", fontSize: 12.5, fontWeight: 500, border: "1px solid #D3DAF7", background: "#EEF1FD", color: "#3A4FC0", cursor: "pointer" }}
        >
          <Plus size={13} /> Add a stage
        </button>
      </div>
      </fieldset>
    </section>
  );
}
