// =====================================================================
// Settings for the whole form, in step 1's configuration panel whenever
// no field is selected.
//
// They used to sit under the Approvers step, where nobody looked for
// them: who may raise the form, what follows its approval, how it is
// classified and found, and whether forwarding stays in the reporting
// line. Each saves as it changes.
// =====================================================================

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { db } from "@/lib/db";

type Settings = {
  audience: string[]; audienceRoles: string[]; followup: string;
  classification: string; keywords: string; withinLine: boolean;
};

const card: React.CSSProperties = { borderTop: "1px solid #F2F4F7", padding: "14px 16px" };
const head: React.CSSProperties = { fontSize: 12.5, fontWeight: 500, color: "#0F0F12" };
const note: React.CSSProperties = { fontSize: 11.5, color: "#6B6B76", margin: "2px 0 8px", lineHeight: 1.45 };
const ctl: React.CSSProperties = { padding: "6px 9px", fontSize: 12.5, border: "1px solid #EAEAEC", borderRadius: 6, background: "#fff", width: "100%" };

export function FormSettingsPanel({ templateId, readOnly, onSaveDraft, saving }: {
  templateId: string | null; readOnly: boolean;
  /** A new form has no record to keep settings in until its draft is saved. */
  onSaveDraft?: () => void; saving?: boolean;
}) {
  const [s, setS] = useState<Settings | null>(null);
  const [departments, setDepartments] = useState<string[]>([]);
  const [roles, setRoles] = useState<{ id: string; name: string }[]>([]);
  const [forms, setForms] = useState<{ id: string; name: string }[]>([]);
  const [saved, setSaved] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (!templateId) return;
    let alive = true;
    void Promise.all([
      db.from("form_templates").select("followup_template_id, audience_departments, audience_roles, classification, keywords, forward_within_line").eq("id", templateId).maybeSingle(),
      db.from("departments").select("name").order("name"),
      db.from("roles").select("id, name").eq("status", "active").order("name"),
      db.from("form_templates").select("id, name, status").order("name"),
    ]).then(([t, d, r, f]) => {
      if (!alive) return;
      const row = (t.data ?? {}) as Record<string, unknown>;
      setS({
        audience: (row.audience_departments as string[] | null) ?? [],
        audienceRoles: (row.audience_roles as string[] | null) ?? [],
        followup: (row.followup_template_id as string | null) ?? "",
        classification: (row.classification as string | null) ?? "",
        keywords: ((row.keywords as string[] | null) ?? []).join(", "),
        withinLine: !!row.forward_within_line,
      });
      setDepartments(((d.data ?? []) as { name: string }[]).map((x) => x.name));
      setRoles((r.data ?? []) as { id: string; name: string }[]);
      // Published forms only: drafts (every unfinished builder visit leaves
      // one) are no form to follow with. One already chosen stays listed.
      const chosen = (row.followup_template_id as string | null) ?? null;
      setForms(((f.data ?? []) as { id: string; name: string; status: string }[])
        .filter((x) => x.id !== templateId && (x.status === "published" || x.id === chosen))
        .map((x) => ({ id: x.id, name: x.status === "published" ? x.name : `${x.name} (draft)` })));
    });
    return () => { alive = false; };
  }, [templateId]);

  const save = async (next: Settings) => {
    if (!templateId || readOnly) return;
    const { error } = await db.from("form_templates").update({
      followup_template_id: next.followup || null,
      audience_departments: next.audience.length ? next.audience : null,
      audience_roles: next.audienceRoles.length ? next.audienceRoles : null,
      classification: next.classification || null,
      keywords: [...new Set(next.keywords.split(",").map((k) => k.trim().toLowerCase()).filter(Boolean))],
      forward_within_line: next.withinLine,
    }).eq("id", templateId);
    if (error) return void toast.error("Form settings were not saved: " + error.message);
    setSaved("Saved");
    window.setTimeout(() => setSaved(null), 1500);
  };
  // Typing settles before it saves; a click saves at once.
  const change = (patch: Partial<Settings>, typing = false) => {
    setS((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void save(next), typing ? 700 : 0);
      return next;
    });
  };

  if (!templateId) {
    // A new form: nothing is saved until its designer saves it (opening the
    // builder must not leave a draft behind), and the settings save into
    // that draft. Say so, and offer the save here.
    return (
      <div data-testid="form-settings-unsaved" style={{ padding: "18px 16px", fontSize: 13, color: "#6B6B76", lineHeight: 1.5 }}>
        <div style={{ fontSize: 13, fontWeight: 500, color: "#0F0F12", marginBottom: 4 }}>Save the draft to set up this form</div>
        Who may raise it, what follows its approval, its classification and keywords are kept with the form, so they open once it is saved as a draft.
        {onSaveDraft && !readOnly && (
          <div style={{ marginTop: 12 }}>
            <button type="button" onClick={onSaveDraft} disabled={saving}
              style={{ height: 32, padding: "0 14px", borderRadius: 8, fontSize: 13, fontWeight: 500, background: "#FFFFFF", color: "#27272A", border: "1px solid #EAEAEC", cursor: saving ? "default" : "pointer", opacity: saving ? 0.6 : 1 }}>
              {saving ? "Saving…" : "Save draft"}
            </button>
          </div>
        )}
      </div>
    );
  }
  if (!s) return <div style={{ padding: 16, fontSize: 13, color: "#9A9AA3" }}>Loading form settings…</div>;

  const label: React.CSSProperties = { fontSize: 12.5, fontWeight: 500, color: "#27272A" };
  const sub: React.CSSProperties = { fontSize: 12, color: "#9A9AA3" };
  const field: React.CSSProperties = { height: 36, boxSizing: "border-box", width: "100%", padding: "0 11px", border: "1px solid #EAEAEC", borderRadius: 9, background: "#FFFFFF", fontSize: 13, color: "#0F0F12" };
  const audienceNote = !s.audience.length && !s.audienceRoles.length
    ? "Everybody may raise it. Pick departments or roles to narrow it."
    : `Offered only to ${[s.audience.length ? `${s.audience.length} department${s.audience.length === 1 ? "" : "s"}` : "", s.audienceRoles.length ? `${s.audienceRoles.length} role${s.audienceRoles.length === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ")}.`;

  return (
    <fieldset disabled={readOnly} className="flex flex-col" style={{ border: 0, margin: 0, padding: 16, gap: 20, minWidth: 0 }} data-testid="form-settings">
      {saved && <span style={{ alignSelf: "flex-end", marginBottom: -12, fontSize: 12, color: "#375340" }}>{saved}</span>}

      <div className="flex flex-col" style={{ gap: 8 }} data-testid="audience">
        <span style={label} title="Leave all unticked for everybody">Who can raise it</span>
        <span style={sub}>Departments</span>
        <div className="flex flex-wrap" style={{ gap: 6 }}>
          {departments.map((d) => {
            const on = s.audience.includes(d);
            return (
              <Chip key={d} on={on} name={`audience-${d}`} label={d}
                onToggle={() => change({ audience: on ? s.audience.filter((x) => x !== d) : [...s.audience, d] })} />
            );
          })}
        </div>
        {roles.length > 0 && (
          <>
            <span style={{ ...sub, marginTop: 4 }}>Roles</span>
            <div className="flex flex-wrap" style={{ gap: 6 }} data-testid="audience-roles">
              {roles.map((r) => {
                const on = s.audienceRoles.includes(r.id);
                return (
                  <Chip key={r.id} on={on} name={`audience-role-${r.name}`} label={r.name}
                    onToggle={() => change({ audienceRoles: on ? s.audienceRoles.filter((x) => x !== r.id) : [...s.audienceRoles, r.id] })} />
                );
              })}
            </div>
          </>
        )}
        <span style={sub}>{audienceNote}</span>
      </div>

      <label className="flex flex-col" style={{ gap: 6 }}>
        <span style={label} title="Starts a follow-up draft for the same requester, with shared answers filled in">After approval</span>
        <select value={s.followup} onChange={(e) => change({ followup: e.target.value })} aria-label="Follow-up form" style={field}>
          <option value="">Nothing follows</option>
          {forms.map((f) => <option key={f.id} value={f.id}>Start: {f.name}</option>)}
        </select>
        <span style={sub}>A follow-up starts as a draft for the same requester, with every answer both forms ask filled in.</span>
      </label>

      <div className="flex flex-col" style={{ gap: 6 }} data-testid="classification">
        <span style={label}>Classification</span>
        <select value={s.classification} onChange={(e) => change({ classification: e.target.value })} aria-label="Classification" style={field}>
          <option value="">Not classified</option>
          <option value="budgetary">Budgetary</option>
          <option value="non_budgetary">Non-budgetary</option>
          <option value="regulatory">Regulatory</option>
          <option value="operational">Operational</option>
        </select>
        <input value={s.keywords} onChange={(e) => change({ keywords: e.target.value }, true)} aria-label="Keywords"
          placeholder="Keywords, separated by commas" style={field} />
      </div>

      <label className="flex items-center justify-between" style={{ gap: 12, padding: "10px 12px", border: "1px solid #EAEAEC", borderRadius: 10, cursor: "pointer" }}>
        <span className="flex flex-col">
          <span style={{ fontSize: 13, color: "#0F0F12" }}>Forward within reporting line only</span>
          <span style={sub}>Approvers pass only up or down</span>
        </span>
        <input type="checkbox" className="fs-switch" checked={s.withinLine} onChange={(e) => change({ withinLine: e.target.checked })}
          aria-label="Forward only within the reporting line" />
      </label>
    </fieldset>
  );
}

/** A department or role to tick: the design's chip, with a real checkbox laid over it. */
function Chip({ on, name, label, onToggle }: { on: boolean; name: string; label: string; onToggle: () => void }) {
  return (
    <label style={{ position: "relative", display: "inline-flex", alignItems: "center", height: 30, padding: "0 11px", borderRadius: 8, fontSize: 12.5, cursor: "pointer",
                    ...(on ? { border: "1px solid #E2136E", background: "#E2136E", color: "#FFFFFF" } : { border: "1px solid #EAEAEC", background: "#FFFFFF", color: "#27272A" }) }}>
      <input type="checkbox" name={name} checked={on} onChange={onToggle} aria-label={label}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", margin: 0, opacity: 0, cursor: "pointer" }} />
      {label}
    </label>
  );
}
