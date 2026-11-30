import { LoadingRows } from "@/components/Loading";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { NoFormChosen } from "@/components/builder/NoFormChosen";
import { db } from "@/lib/db";
import { BuilderChrome, PrimaryButton, SecondaryButton } from "@/components/builder/BuilderChrome";
import { PeopleStep, type AutoEntry, type ManualEntry } from "@/components/builder/PeopleStep";
import { toast } from "sonner";
import { useBuilderAccess } from "@/components/builder/access";
import { ruleRole } from "@/lib/routing";
import { CONDITION_OPS, ROLE_OPTIONS } from "@/components/builder/stages";

// "Define the criteria for sending notifications": each person added by
// hand is told on the events ticked, and, with a condition, only when
// the request's answers meet it (db/009_sow_gaps.sql).
type When = { events: string[]; condition: { field: string; op: string; value: string } | null };
const EVENTS: { key: string; label: string }[] = [
  { key: "raised", label: "Raised" },
  { key: "approved", label: "Approved" },
  { key: "rejected", label: "Rejected" },
  { key: "document_added", label: "Document added" },
  { key: "document_revised", label: "Document revised" },
];
const DEFAULT_WHEN: When = { events: ["raised"], condition: null };

// Roles a watcher may be instead of a named person. The approver's line
// manager is SOW 2.1's "approvers supervisor": told of a request raised
// (the manager of whoever it waits on), approved or rejected (of whoever
// decided). See app.watchers_for in db/009_sow_gaps.sql.
const WATCHER_ROLES: { value: string; label: string }[] = [
  { value: "approver_manager", label: "The approver's line manager" },
  ...ROLE_OPTIONS,
];
// A team instead of a person (SOW §3.3 1.3): everybody in a department,
// everybody holding a role, or an outside or distribution address — kept
// as "team:dept:<name>", "team:role:<name>", "team:email:<address>".
const teamLabel = (v: string): string | undefined => {
  const m = /^(?:role:)?team:(dept|role|email):(.*)$/.exec(v);
  if (!m) return undefined;
  return m[1] === "dept" ? `Everyone in ${m[2]}` : m[1] === "role" ? `Everyone holding the ${m[2]} role` : m[2] ? `Email ${m[2]}` : "An email address…";
};
const roleLabel = (v: string) => WATCHER_ROLES.find((r) => `role:${r.value}` === v)?.label ?? teamLabel(v);

// Optional: opened with no form (a bookmark, a reload), it says so rather than failing.
// The builder takes one search parameter, the form; a plain check rather
// than a schema library, which was 50 KB of every page's first download.
const search = (s: Record<string, unknown>): { templateId?: string } =>
  typeof s.templateId === "string" && s.templateId ? { templateId: s.templateId } : {};

export const Route = createFileRoute("/builder/notifications")({
  validateSearch: search,
  head: () => ({
    meta: [{ title: "Notifications · Form Builder" }],
  }),
  component: Page,
});

function Page() {
  const { templateId } = Route.useSearch();
  return templateId ? <NotificationsStep templateId={templateId} /> : <NoFormChosen step="notifications" />;
}

type AutoEntryWithRequires = AutoEntry & { _requires?: string; label?: string };

// Who hears about a submission without being added by hand.
//
// Three of these are roles, resolved by the engine when a request is
// raised: the form's creator, the requester's own line manager, and the
// requester. They were four fixed employees, named here as people the
// org chart no longer had, so the "line manager" told was one person for
// every requester and the "submitter" told was always the same analyst.
// `label` is what the engine reads; see app.rule_role.
const BASE_AUTO_NOTIFY: AutoEntryWithRequires[] = [
  {
    id: "auto-creator",
    user_id: null,
    label: "creator",
    name: "Form creator",
    designation: "Whoever built this form",
    reason: "Added: Form creator",
  },
  {
    id: "auto-line-mgr",
    user_id: null,
    label: "line_manager",
    name: "Requester's line manager",
    designation: "From the org chart, when submitted",
    reason: "Added: Employee field",
    _requires: "employee",
  },
  {
    id: "auto-admin",
    user_id: "EMP-0445",
    label: "admin",
    name: "Admin Officer",
    designation: "Admin",
    reason: "Added: Default",
  },
  {
    id: "auto-submitter",
    user_id: null,
    label: "submitter",
    name: "The requester",
    designation: "Whoever submits it",
    reason: "Added: Submitter",
  },
];

// Thresholds are cumulative, so a slab has a floor and no ceiling — the
// upper bound the column once held was never read by either engine.
function formatSlabRange(min: number): string {
  const fmt = (n: number) => n.toLocaleString("en-IN");
  return min === 0 ? "Band: any amount" : `Band: ${fmt(min)} and above`;
}

function NotificationsStep({ templateId }: { templateId: string }) {
  const navigate = useNavigate();
  const access = useBuilderAccess(templateId);
  const [formName, setFormName] = useState("");
  const [manual, setManual] = useState<ManualEntry[]>([]);
  const [savedAgo, setSavedAgo] = useState("just now");
  const [publishing, setPublishing] = useState(false);
  const [fieldTypes, setFieldTypes] = useState<Set<string>>(new Set());
  const [slabNotify, setSlabNotify] = useState<AutoEntryWithRequires[]>([]);
  const [names, setNames] = useState<Record<string, { name: string; designation: string | null }>>({});
  // The automatic watchers this form was saved with, or null when it has
  // none saved — see autoNotify.
  const [savedAuto, setSavedAuto] = useState<{ label: string; user_id: string | null }[] | null>(null);
  const [teams, setTeams] = useState<{ departments: string[]; roles: string[] }>({ departments: [], roles: [] });
  useEffect(() => {
    void Promise.all([
      db.from("departments").select("name").order("name"),
      db.from("roles").select("name").eq("status", "active").order("name"),
    ]).then(([d, r]) => setTeams({
      departments: ((d.data ?? []) as { name: string }[]).map((x) => x.name),
      roles: ((r.data ?? []) as { name: string }[]).map((x) => x.name),
    }));
  }, []);
  const [loading, setLoading] = useState(true);
  const [when, setWhen] = useState<Record<string, When>>({});
  const [fieldLabels, setFieldLabels] = useState<string[]>([]);

  useEffect(() => {
    (async () => {
      const [{ data: tpl }, { data: fields }, { data: slabRows }, { data: emps }, { data: rules }] = await Promise.all([
        db.from("form_templates").select("name").eq("id", templateId).maybeSingle(),
        db.from("form_fields").select("field_type, field_name").eq("form_template_id", templateId).order("order_index"),
        db.from("approval_slabs").select("*").eq("form_template_id", templateId).order("order_index"),
        db.from("employees").select("employee_id, name, designation"),
        db.from("notification_rules")
          .select("notifyee_user_id, is_auto_added, label, events, condition")
          .eq("form_template_id", templateId),
      ]);
      if (tpl?.name) setFormName(tpl.name);
      setFieldTypes(new Set((fields ?? []).map((f) => f.field_type ?? "").filter(Boolean)));
      setFieldLabels((fields ?? [])
        .filter((f) => f.field_name && !["section_header", "file", "signature"].includes(f.field_type ?? ""))
        .map((f) => f.field_name as string));
      // A watcher added by hand is a person, or a role kept as "role:<role>".
      const who = (r: { notifyee_user_id: string | null; label: string | null }) =>
        r.notifyee_user_id ?? (r.label && (WATCHER_ROLES.some((x) => x.value === r.label) || r.label.startsWith("team:")) ? `role:${r.label}` : null);
      setWhen(Object.fromEntries((rules ?? [])
        .filter((r) => !r.is_auto_added && who(r))
        .map((r) => {
          const c = (r as { condition?: { field?: string; op?: string; value?: string } | null }).condition;
          return [who(r) as string, {
            events: ((r as { events?: string[] | null }).events ?? ["raised"]),
            condition: c?.field ? { field: c.field, op: c.op ?? "eq", value: c.value ?? "" } : null,
          }];
        })));
      setLoading(false);
      const empMap: Record<string, { name: string; designation: string | null }> = {};
      (emps ?? []).forEach((e) => { empMap[e.employee_id] = { name: e.name, designation: e.designation }; });
      setNames(empMap);
      // Watchers added by hand last time, so publishing again keeps them
      // instead of replacing every rule with only the automatic ones.
      setManual(
        (rules ?? [])
          .filter((r) => !r.is_auto_added && who(r))
          .map((r, i) => {
            const id = who(r) as string;
            const role = roleLabel(id);
            return {
              id: `saved-${i}`,
              user_id: id,
              name: role ?? empMap[id]?.name ?? id,
              designation: role ? "A role, found when it happens" : empMap[id]?.designation ?? "",
              deadlineDays: 0,
            };
          }),
      );
      // Finance band watchers are regenerated from the slabs each time,
      // so only the other automatic rules are carried over.
      setSavedAuto(
        rules && rules.length > 0
          ? rules
              .filter((r) => r.is_auto_added && !(r.label ?? "").startsWith("Band:"))
              .map((r) => ({ label: r.label ?? "", user_id: r.notifyee_user_id }))
          : null,
      );
      setSlabNotify(
        (slabRows ?? []).map((s, i) => ({
          id: `auto-finance-${i}`,
          user_id: s.approver_user_id,
          name: empMap[s.approver_user_id]?.name ?? s.approver_user_id,
          designation: empMap[s.approver_user_id]?.designation ?? "",
          reason: formatSlabRange(s.min_amount),
          _requires: "money",
        })),
      );
    })();
  }, [templateId]);

  const named = (a: AutoEntryWithRequires): AutoEntryWithRequires =>
    a.user_id && names[a.user_id]
      ? { ...a, name: names[a.user_id].name, designation: names[a.user_id].designation ?? a.designation }
      : a;

  // A new form gets the default watchers; a form that already has some
  // keeps them. Recomputing the defaults on every visit meant publishing
  // a seeded form again dropped the watcher it was seeded with and added
  // three it had never had.
  const autoNotify: AutoEntryWithRequires[] = (() => {
    const slabs = fieldTypes.has("money") ? slabNotify : [];
    if (savedAuto === null) {
      return [...BASE_AUTO_NOTIFY.filter((a) => !a._requires || fieldTypes.has(a._requires)).map(named), ...slabs];
    }
    const kept: AutoEntryWithRequires[] = savedAuto.map((r, i) => {
      const role = ruleRole(r.label);
      const def = BASE_AUTO_NOTIFY.find((a) => a.label === role && a.user_id === null);
      if (def) return def;
      return named({
        id: `saved-watch-${i}`,
        user_id: r.user_id,
        label: r.label,
        name: r.user_id ?? "Unassigned",
        designation: "",
        reason: r.label,
      });
    });
    const roles = new Set(kept.map((k) => ruleRole(k.label ?? null)));
    const added = BASE_AUTO_NOTIFY.filter((d) => d._requires && fieldTypes.has(d._requires) && !roles.has(d.label ?? null));
    const people = new Set(kept.map((k) => k.user_id).filter(Boolean));
    return [...kept, ...added, ...slabs.filter((sl) => !people.has(sl.user_id))];
  })();

  async function handlePublish() {
    if (access !== "full") {
      navigate({ to: "/forms" });
      return;
    }
    setPublishing(true);
    try {
      await db.from("notification_rules").delete().eq("form_template_id", templateId);

      const rows = [
        ...autoNotify.map((a) => ({
          form_template_id: templateId,
          notifyee_user_id: a.user_id,
          is_auto_added: true,
          // The role for the engine to resolve, or the band text for a
          // finance watcher, which is a fixed person.
          label: a.label ?? a.reason,
        })),
        ...manual.map((m) => {
          const w = when[m.user_id] ?? DEFAULT_WHEN;
          const role = m.user_id.startsWith("role:") ? m.user_id.slice(5) : null;
          return {
            form_template_id: templateId,
            notifyee_user_id: role ? null : m.user_id,
            is_auto_added: false,
            label: role ?? "Manually added",
            events: w.events.length ? w.events : ["raised"],
            condition: w.condition && w.condition.field ? w.condition : null,
          };
        }),
      ];
      const { error: nrErr } = await db.from("notification_rules").insert(rows);
      if (nrErr) {
        toast.error("Failed to save notifications: " + nrErr.message);
        return;
      }

      const { error: pubErr } = await db
        .from("form_templates")
        .update({ status: "published" })
        .eq("id", templateId);
      if (pubErr) {
        toast.error("Failed to publish form: " + pubErr.message);
        return;
      }

      setSavedAgo("just now");
      toast.success("Form published. Employees can now submit.");
      navigate({ to: "/forms" });
    } finally {
      setPublishing(false);
    }
  }

  function handleBack() {
    navigate({ to: "/builder/approvers", search: { templateId } });
  }

  return (
    <BuilderChrome formId={templateId}
      step={3}
      formName={formName}
      savedAgo={savedAgo}
      rightActions={
        <>
          <SecondaryButton onClick={handleBack}>← Back</SecondaryButton>
          <PrimaryButton onClick={handlePublish} disabled={publishing}>
            {publishing ? "Publishing…" : access === "full" ? "Publish Form" : "Done"}
          </PrimaryButton>
        </>
      }
    >
      {loading ? (
        <div style={{ padding: "4px 0 8px" }}>
          <LoadingRows rows={3} height={72} />
        </div>
      ) : (
      <PeopleStep
        formTemplateId={templateId}
        title="Who should be notified?"
        subtitle="These people receive a notification each time the form is submitted or progresses."
        autoEntries={autoNotify}
        showDeadline={false}
        manual={manual}
        onManualChange={setManual}
        footer={manual.length > 0 ? (<>
        <section className="bg-white mt-4" style={{ border: "1px solid #E3E8EF", borderRadius: 16, boxShadow: "0 1px 2px rgba(30,45,70,0.04)", padding: "16px 18px" }} data-testid="notify-when">
          <div style={{ fontSize: 13, fontWeight: 500, color: "#1B2230" }}>When each is told</div>
          <div style={{ fontSize: 12, color: "#5D6878", margin: "2px 0 10px" }}>
            Tick when each person hears about a request, and narrow it to requests whose answers meet a condition — e.g. only above an amount.
          </div>
          <div className="flex flex-col gap-2.5">
            {manual.map((m) => {
              const w = when[m.user_id] ?? DEFAULT_WHEN;
              const put = (patch: Partial<When>) => setWhen((all) => ({ ...all, [m.user_id]: { ...w, ...patch } }));
              const ctl = { padding: "5px 8px", fontSize: 12.5, border: "1px solid #E3E8EF", borderRadius: 6, background: "#fff" } as const;
              return (
                <div key={m.user_id} className="flex items-center gap-3 flex-wrap" data-watcher={m.user_id}>
                  <span style={{ fontSize: 13, color: "#1B2230", minWidth: 160 }}>{m.name}</span>
                  {EVENTS.map((ev) => (
                    <label key={ev.key} className="inline-flex items-center gap-1" style={{ fontSize: 12.5, color: "#344050" }}>
                      <input type="checkbox" aria-label={`${m.name}: ${ev.label}`} checked={w.events.includes(ev.key)}
                        onChange={(e) => put({ events: e.target.checked ? [...w.events, ev.key] : w.events.filter((x) => x !== ev.key) })} />
                      {ev.label}
                    </label>
                  ))}
                  <button type="button" onClick={() => put({ condition: w.condition ? null : { field: fieldLabels[0] ?? "", op: "gt", value: "" } })}
                    style={{ ...ctl, cursor: "pointer", color: w.condition ? "#3A4FC0" : "#5D6878", background: w.condition ? "#EEF1FD" : "#fff" }}>
                    {w.condition ? "Only when…" : "Always"}
                  </button>
                  {w.condition && (
                    <>
                      <select aria-label={`${m.name}: condition field`} style={ctl} value={w.condition.field}
                        onChange={(e) => put({ condition: { ...w.condition!, field: e.target.value } })}>
                        {fieldLabels.map((f) => <option key={f}>{f}</option>)}
                      </select>
                      <select aria-label={`${m.name}: condition`} style={ctl} value={w.condition.op}
                        onChange={(e) => put({ condition: { ...w.condition!, op: e.target.value } })}>
                        {CONDITION_OPS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                      {!["empty", "not_empty"].includes(w.condition.op) && (
                        <input aria-label={`${m.name}: condition value`} style={{ ...ctl, width: 140 }} value={w.condition.value}
                          onChange={(e) => put({ condition: { ...w.condition!, value: e.target.value } })} />
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </>) : null}
        manualRoles={[
          ...WATCHER_ROLES,
          ...teams.departments.map((d) => ({ value: `team:dept:${d}`, label: `Everyone in ${d}` })),
          ...teams.roles.map((r) => ({ value: `team:role:${r}`, label: `Everyone holding the ${r} role` })),
          ...manual.filter((m) => m.user_id.startsWith("role:team:email:") && m.user_id.length > 16)
            .map((m) => ({ value: m.user_id.slice(5), label: `Email ${m.user_id.slice(16)}` })),
          { value: "team:email:", label: "An email address…" },
        ]}
      />
      )}
      {!loading && (
        <NotifySummary
          auto={autoNotify.map((x) => x.name)}
          manual={manual.map((m) => ({ name: m.name, events: (when[m.user_id] ?? DEFAULT_WHEN).events }))}
        />
      )}
    </BuilderChrome>
  );
}

/**
 * Who hears about what, at a glance (the design's summary column): the
 * auto-added hear about every step; the others on the moments ticked.
 */
function NotifySummary({ auto, manual }: { auto: string[]; manual: { name: string; events: string[] }[] }) {
  const ini = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
  const total = auto.length + manual.length;
  return (
    <aside aria-label="Notification summary" data-testid="notify-summary" className="hidden lg:flex flex-col self-start"
           style={{ flex: "0 0 280px", width: 280, border: "1px solid #E3E8EF", borderRadius: 16, background: "#FFFFFF", boxShadow: "0 1px 2px rgba(30,45,70,0.04)", overflow: "hidden" }}>
      <div className="flex items-baseline justify-between" style={{ gap: 8, padding: "14px 16px", borderBottom: "1px solid #EDF1F5" }}>
        <span style={{ fontSize: 14, fontWeight: 500, color: "#1B2230" }}>Summary</span>
        <span style={{ fontSize: 12.5, color: "#8A94A3" }}>{total} {total === 1 ? "person" : "people"}</span>
      </div>
      <div className="flex flex-col" style={{ padding: "6px 16px" }}>
        {EVENTS.map((ev) => {
          const who = [...auto, ...manual.filter((m) => m.events.includes(ev.key)).map((m) => m.name)];
          return (
            <div key={ev.key} className="flex items-center" style={{ gap: 10, padding: "10px 0", borderBottom: "1px solid #F2F4F7" }}>
              <span style={{ flex: 1, fontSize: 13, color: "#344050" }}>{ev.label}</span>
              <span className="flex">
                {who.slice(0, 4).map((n, i) => (
                  <span key={i} title={n} style={{ width: 22, height: 22, borderRadius: "50%", background: "#EEF2F6", color: "#344050", fontSize: 9.5, fontWeight: 500,
                                                   display: "inline-flex", alignItems: "center", justifyContent: "center", border: "2px solid #FFFFFF", marginLeft: i ? -6 : 0 }}>{ini(n)}</span>
                ))}
              </span>
              <span style={{ width: 22, textAlign: "right", fontSize: 12.5, color: "#5D6878", fontVariantNumeric: "tabular-nums" }}>{who.length}</span>
            </div>
          );
        })}
      </div>
      <div style={{ padding: "10px 16px 14px", fontSize: 12, color: "#8A94A3" }}>Auto-added people hear about every step.</div>
    </aside>
  );
}
