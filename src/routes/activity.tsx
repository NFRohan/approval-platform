import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { actionWords, entityWord, plainDetail } from "@/lib/activity-words";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Download, Search, X } from "lucide-react";
import { db } from "@/lib/db";
import { fmtDateTime } from "@/lib/dates";
import { todayInOrg } from "@/lib/workdays";
import { downloadSheet } from "@/lib/sheet-fn";
import { DateInput } from "@/components/DateInput";
import { PRIMARY } from "@/components/admin/kit";

export const Route = createFileRoute("/activity")({
  // Global search sends a person here — it is the only page that can
  // answer "what has this person been doing".
  validateSearch: (search: Record<string, unknown>): { actor?: string } => ({
    actor: typeof search.actor === "string" ? search.actor : undefined,
  }),
  head: () => ({ meta: [{ title: "Activity Log · Admin Services Portal" }] }),
  component: ActivityPage,
});

type LogRow = {
  id: string; actor_id: string | null; action: string; entity_type: string; entity_id: string; detail: string | null; created_at: string;
  actorName?: string; actorDept?: string | null;
  /** What the entry is about, by its own name: a request's reference and form, a form, a notice. */
  subject?: { label: string; sub?: string; to?: string };
};

// Plain names for the filter; "Configuration" is every change to a form,
// its fields, approvers, slabs and notification rules.
const ENTITY_TYPES = ["form_submission", "movement_order", "notice", "form_template"];
const ENTITY_LABELS: Record<string, string> = { form_submission: "Requests", movement_order: "Movement orders", notice: "Notices", form_template: "Configuration" };

/** An action's tag colours: decisions by outcome, configuration apart. */
function tone(action: string): [string, string] {
  if (/approved|completed|published|resolved|cleared|enabled|active/.test(action)) return ["#EAF6EF", "#1F6B47"];
  if (/reject|cancel|deactivat|disabled|deleted|removed|failed/.test(action)) return ["#FDEEEC", "#A3352C"];
  if (/clarification|on_hold|returned|escalat|overdue|reminder/.test(action)) return ["#FFF5E5", "#8A5300"];
  if (/slab|configuration|role|permission|setting/.test(action)) return ["#F2F0FF", "#5B4FD6"];
  return ["#EEF2F6", "#4A5668"];
}

const LIMIT = 200;

function ActivityPage() {
  const { actor } = Route.useSearch();
  const navigate = useNavigate();
  const [rows, setRows] = useState<LogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [entityFilter, setEntityFilter] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [action, setAction] = useState("");
  const [dept, setDept] = useState("");
  const [q, setQ] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      // Filtered by the person and the days in the database, not among the
      // latest 200 of everybody's — that showed a fraction of what they did.
      let query = db.from("activity_log").select("*").order("created_at", { ascending: false });
      if (actor) query = query.eq("actor_id", actor);
      if (from) query = query.gte("created_at", `${from}T00:00:00+06:00`);
      if (to) query = query.lte("created_at", `${to}T23:59:59.999+06:00`);
      const { data } = await query.limit(LIMIT);
      const list = (data ?? []) as LogRow[];
      const actorIds = Array.from(new Set(list.map((r) => r.actor_id).filter(Boolean) as string[]));
      if (actorIds.length) {
        const { data: emps } = await db.from("employees").select("employee_id, name, department").in("employee_id", actorIds);
        const map = new Map(((emps ?? []) as { employee_id: string; name: string; department: string | null }[]).map((e) => [e.employee_id, e]));
        list.forEach((r) => { const e = r.actor_id ? map.get(r.actor_id) : undefined; if (e) { r.actorName = e.name; r.actorDept = e.department; } });
      }
      // What each entry is about, named: the request (reference and form),
      // the form, the notice, the movement order.
      const ids = (t: string) => Array.from(new Set(list.filter((r) => r.entity_type === t).map((r) => r.entity_id)));
      const [subs, forms, notices, moves] = await Promise.all([
        ids("form_submission").length ? db.from("form_submissions").select("id, ref_number, form_template_id").in("id", ids("form_submission")) : Promise.resolve({ data: [] }),
        ids("form_template").length ? db.from("form_templates").select("id, name").in("id", ids("form_template")) : Promise.resolve({ data: [] }),
        ids("notice").length ? db.from("notices").select("id, title").in("id", ids("notice")) : Promise.resolve({ data: [] }),
        ids("movement_order").length ? db.from("movement_orders").select("id, ref_number, item_name").in("id", ids("movement_order")) : Promise.resolve({ data: [] }),
      ]);
      const subRows = (subs.data ?? []) as { id: string; ref_number: string | null; form_template_id: string }[];
      const formIds = Array.from(new Set(subRows.map((x) => x.form_template_id)));
      const { data: subForms } = formIds.length ? await db.from("form_templates").select("id, name").in("id", formIds) : { data: [] };
      const formName = new Map([...((subForms ?? []) as { id: string; name: string }[]), ...((forms.data ?? []) as { id: string; name: string }[])].map((f) => [f.id, f.name]));
      const subById = new Map(subRows.map((x) => [x.id, x]));
      const noticeById = new Map(((notices.data ?? []) as { id: string; title: string }[]).map((n) => [n.id, n.title]));
      const moveById = new Map(((moves.data ?? []) as { id: string; ref_number: string | null; item_name: string | null }[]).map((m) => [m.id, m]));
      for (const r of list) {
        if (r.entity_type === "form_submission") {
          const x = subById.get(r.entity_id);
          if (x) r.subject = { label: x.ref_number ?? "A request", sub: formName.get(x.form_template_id), to: `/status/${x.id}` };
        } else if (r.entity_type === "form_template" && formName.get(r.entity_id)) {
          r.subject = { label: formName.get(r.entity_id)! };
        } else if (r.entity_type === "notice" && noticeById.get(r.entity_id)) {
          r.subject = { label: noticeById.get(r.entity_id)!, to: `/notices/${r.entity_id}` };
        } else if (r.entity_type === "movement_order" && moveById.get(r.entity_id)) {
          const m = moveById.get(r.entity_id)!;
          r.subject = { label: m.ref_number ?? "A movement order", sub: m.item_name ?? undefined };
        }
      }
      if (active) { setRows(list); setLoading(false); }
    })();
    return () => { active = false; };
  }, [actor, from, to]);

  const actions = useMemo(() => Array.from(new Set(rows.map((r) => r.action))).sort((a, b) => actionWords(a).localeCompare(actionWords(b))), [rows]);
  const depts = useMemo(() => Array.from(new Set(rows.map((r) => r.actorDept).filter(Boolean) as string[])).sort(), [rows]);

  const visible = rows.filter((r) => {
    if (entityFilter !== "all" && r.entity_type !== entityFilter) return false;
    if (actor && r.actor_id !== actor) return false;
    if (action && r.action !== action) return false;
    if (dept && r.actorDept !== dept) return false;
    const s = q.trim().toLowerCase();
    if (s && !`${r.actorName ?? ""} ${r.actor_id ?? ""} ${actionWords(r.action)} ${r.detail ?? ""} ${entityWord(r.entity_type)} ${r.subject?.label ?? ""} ${r.subject?.sub ?? ""}`.toLowerCase().includes(s)) return false;
    return true;
  });
  const actorName = rows.find((r) => r.actor_id === actor)?.actorName ?? actor;

  async function exportIt() {
    try {
      await downloadSheet(`activity-${todayInOrg()}.xlsx`, "Activity log", [
        { key: "when", label: "When" }, { key: "who", label: "Who" }, { key: "department", label: "Department" },
        { key: "action", label: "Action" }, { key: "what", label: "What changed" }, { key: "kind", label: "Kind" },
      ], visible.map((r) => ({
        when: fmtDateTime(r.created_at), who: r.actorName ?? r.actor_id, department: r.actorDept ?? null,
        action: actionWords(r.action), what: [r.subject ? `${r.subject.label}${r.subject.sub ? ` · ${r.subject.sub}` : ""}` : "", plainDetail(r.action, r.detail) ?? ""].filter(Boolean).join(" — "), kind: entityWord(r.entity_type),
      })));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The workbook could not be made");
    }
  }

  const ctl: React.CSSProperties = { height: 36, boxSizing: "border-box", border: "1px solid #E3E8EF", borderRadius: 9, background: "#FFFFFF", fontSize: 13, color: "#1B2230", padding: "0 10px" };
  const th: React.CSSProperties = { textAlign: "left", fontSize: 12.5, fontWeight: 400, color: "#5D6878", padding: "11px 18px", background: "#FBFCFD", borderBottom: "1px solid #EDF1F5", whiteSpace: "nowrap" };
  const td = (last: boolean): React.CSSProperties => ({ padding: "13px 18px", borderBottom: last ? 0 : "1px solid #F0F3F7", verticalAlign: "top" });
  const filtered = !!(from || to || action || dept || q || entityFilter !== "all");

  return (
    <div className="mx-auto flex flex-col" style={{ maxWidth: 1480, padding: "18px 28px 48px", gap: 16 }}>
      <div className="flex flex-wrap items-end justify-between" style={{ gap: 12, padding: "4px 2px 0" }}>
        <div className="flex flex-col" style={{ gap: 4 }}>
          <h1 style={{ margin: 0, fontSize: 15, fontWeight: 500, color: "#1B2230", letterSpacing: "-0.01em" }}>Activity Log</h1>
          <p style={{ margin: 0, fontSize: 13.5, color: "#5D6878" }}>
            Every approval, rejection and change across the portal · {loading ? "loading…" : `${visible.length} of the latest ${rows.length} events${rows.length === LIMIT ? "" : ""}`}
          </p>
        </div>
        <button type="button" onClick={() => void exportIt()} disabled={!visible.length}
                style={{ ...ctl, display: "inline-flex", alignItems: "center", gap: 7, padding: "0 14px", color: "#344050", cursor: visible.length ? "pointer" : "default" }}>
          <Download size={14} />Export to Excel
        </button>
      </div>

      {actor && (
        <div className="flex items-center" style={{ gap: 12, padding: "10px 14px", background: "#EEF1FD", border: "1px solid #D3DAF7", borderRadius: 12 }}>
          <span style={{ fontSize: 13, color: "#33449F" }}>Showing only what <span style={{ fontWeight: 500 }}>{actorName}</span> did.</span>
          <button type="button" onClick={() => navigate({ to: "/activity", search: (prev) => ({ ...prev, actor: undefined }) })}
                  style={{ marginLeft: "auto", height: 30, padding: "0 12px", fontSize: 12.5, color: "#33449F", border: "1px solid #D3DAF7", background: "#FFFFFF", borderRadius: 8, cursor: "pointer" }}>
            Show everyone
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center" style={{ gap: 8 }}>
        <div className="inline-flex" role="group" aria-label="Kind" style={{ gap: 2, padding: 4, background: "#FFFFFF", border: "1px solid #E3E8EF", borderRadius: 12, boxShadow: "0 1px 2px rgba(30,45,70,0.04)", overflowX: "auto", maxWidth: "100%" }}>
          {["all", ...ENTITY_TYPES].map((t) => {
            const on = entityFilter === t;
            return (
              <button key={t} type="button" onClick={() => setEntityFilter(t)} aria-pressed={on}
                      style={{ height: 32, padding: "0 13px", fontSize: 13.5, borderRadius: 9, border: "none", cursor: "pointer", whiteSpace: "nowrap",
                               background: on ? PRIMARY : "transparent", color: on ? "#FFFFFF" : "#344050", fontWeight: on ? 500 : 400 }}>
                {t === "all" ? "All" : ENTITY_LABELS[t]}
              </button>
            );
          })}
        </div>
        <DateInput aria-label="From date" value={from} onChange={(iso) => setFrom(iso)} style={{ ...ctl, width: 140 }} />
        <span style={{ fontSize: 12.5, color: "#8A94A3" }}>to</span>
        <DateInput aria-label="To date" value={to} onChange={(iso) => setTo(iso)} style={{ ...ctl, width: 140 }} />
        <select aria-label="Action" value={action} onChange={(e) => setAction(e.target.value)} style={{ ...ctl, maxWidth: 220 }}>
          <option value="">All actions</option>
          {actions.map((a) => <option key={a} value={a}>{actionWords(a)}</option>)}
        </select>
        <select aria-label="Department" value={dept} onChange={(e) => setDept(e.target.value)} style={{ ...ctl, maxWidth: 200 }}>
          <option value="">All departments</option>
          {depts.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <label style={{ flex: "1 1 220px", minWidth: 200, position: "relative", display: "block" }}>
          <span className="sr-only">Search by what changed or person</span>
          <Search size={14} style={{ position: "absolute", left: 10, top: 11, color: "#8A94A3" }} />
          <input type="search" placeholder="Search by what changed or person" value={q} onChange={(e) => setQ(e.target.value)}
                 style={{ ...ctl, width: "100%", padding: "0 10px 0 31px" }} />
        </label>
        {filtered && (
          <button type="button" onClick={() => { setFrom(""); setTo(""); setAction(""); setDept(""); setQ(""); setEntityFilter("all"); }}
                  style={{ ...ctl, display: "inline-flex", alignItems: "center", gap: 5, color: "#5D6878", cursor: "pointer" }}>
            <X size={13} />Clear
          </button>
        )}
      </div>

      {loading ? (
        <div style={{ border: "1px solid #E3E8EF", borderRadius: 16, background: "#FFFFFF", padding: "40px 20px", textAlign: "center", fontSize: 13.5, color: "#8A94A3" }}>Loading…</div>
      ) : visible.length === 0 ? (
        <div style={{ border: "1px dashed #E3E8EF", borderRadius: 16, padding: "56px 24px", textAlign: "center", color: "#8A94A3", fontSize: 13.5 }}>
          {rows.length ? "Nothing matches those filters." : "No activity recorded yet."}
        </div>
      ) : (
        <section aria-label="Activity" style={{ border: "1px solid #E3E8EF", borderRadius: 16, background: "#FFFFFF", boxShadow: "0 1px 2px rgba(30,45,70,0.04)", overflow: "hidden" }}>
          <div style={{ overflowX: "auto", position: "relative" }}>
            <table style={{ width: "100%", minWidth: 960, borderCollapse: "collapse", fontSize: 13.5, color: "#1B2230" }} data-testid="activity-rows">
              <thead>
                <tr><th style={th}>When</th><th style={th}>Who</th><th style={th}>Action</th><th style={th}>What changed</th><th style={th}>Kind</th></tr>
              </thead>
              <tbody>
                {visible.map((r, i) => {
                  const last = i === visible.length - 1;
                  const [bg, fg] = tone(r.action);
                  const detail = plainDetail(r.action, r.detail);
                  return (
                    <tr key={r.id} className="row">
                      <td style={{ ...td(last), whiteSpace: "nowrap", color: "#4A5668", fontVariantNumeric: "tabular-nums" }}>{fmtDateTime(r.created_at)}</td>
                      <td style={{ ...td(last), whiteSpace: "nowrap" }}>
                        <span style={{ display: "block", color: "#1B2230" }}>{r.actorName ?? r.actor_id ?? "The system"}</span>
                        {r.actorDept && <span style={{ display: "block", fontSize: 12.5, color: "#8A94A3", marginTop: 1 }}>{r.actorDept}</span>}
                      </td>
                      <td style={{ ...td(last), whiteSpace: "nowrap" }}>
                        <span style={{ display: "inline-flex", alignItems: "center", height: 24, padding: "0 8px", borderRadius: 6, fontSize: 12.5, background: bg, color: fg }}>{actionWords(r.action)}</span>
                      </td>
                      <td style={{ ...td(last), minWidth: 320 }}>
                        <span style={{ display: "block", color: "#1B2230", lineHeight: 1.45 }}>
                          {r.subject ? (
                            <>
                              {r.subject.to
                                ? <Link to={r.subject.to as never} style={{ color: "#3A4FC0", textDecoration: "none", fontVariantNumeric: "tabular-nums" }}>{r.subject.label}</Link>
                                : <span style={{ fontWeight: 500 }}>{r.subject.label}</span>}
                              {r.subject.sub && <span style={{ color: "#4A5668" }}> · {r.subject.sub}</span>}
                              <span style={{ color: "#4A5668" }}> {actionWords(r.action)}</span>
                            </>
                          ) : (detail ?? actionWords(r.action))}
                        </span>
                        {r.subject && detail && detail.toLowerCase() !== actionWords(r.action).toLowerCase() && (
                          <span style={{ display: "block", fontSize: 12.5, color: "#8A94A3", marginTop: 3, lineHeight: 1.45 }}>{detail}</span>
                        )}
                      </td>
                      <td style={{ ...td(last), whiteSpace: "nowrap", color: "#5D6878" }}>{entityWord(r.entity_type)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {rows.length === LIMIT && (
            <div style={{ padding: "11px 18px", borderTop: "1px solid #EDF1F5", background: "#FBFCFD", fontSize: 12.5, color: "#8A94A3" }}>
              The latest {LIMIT} events{from || to ? " in those dates" : ""}. Narrow the dates to reach further back; the audit centre holds the full trail.
            </div>
          )}
        </section>
      )}
    </div>
  );
}
