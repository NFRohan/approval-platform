import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, KeyRound, Plus, ShieldCheck, X } from "lucide-react";
import { db } from "@/lib/db";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { assignRole, createRole, decideRole, proposeRoleChange, assignRoleGroup } from "@/lib/admin-fn";
import { NoPermission, PERMISSION_LABELS } from "@/components/admin/kit";
import { Avatar, CARD16 } from "@/components/campaigns/Bits";
import { Modal, Tag, btn, btnDark, dashed, field } from "@/components/admin/design";

export const Route = createFileRoute("/admin/roles")({
  head: () => ({ meta: [{ title: "Roles · Admin Services Portal" }] }),
  component: RolesPage,
});

type Role = {
  id: string; name: string; description: string | null; permissions: string[]; status: string;
  pending_name: string | null; pending_permissions: string[] | null;
  scope_department: string | null; pending_scope: string | null;
  created_by: string | null; changed_by: string | null; approved_by: string | null;
};
type Employee = { employee_id: string; name: string; designation: string | null; active: boolean };
type Holding = { employee_id: string; role_id: string };
type Act = (label: string, fn: () => Promise<{ ok: boolean; error?: string }>) => Promise<boolean>;

const ALL = Object.keys(PERMISSION_LABELS);

function RolesPage() {
  const { can, currentUser } = useCurrentUser();
  const manage = can("roles.manage");
  const approve = can("roles.approve");
  const assign = can("users.manage");

  const [roles, setRoles] = useState<Role[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [holdings, setHoldings] = useState<Holding[]>([]);
  // Roles given to whole departments, and the departments there are.
  const [groups, setGroups] = useState<{ role_id: string; department: string }[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  // The forms each role sees every request of (db/009_visibility.sql, rule 6).
  const [overseen, setOverseen] = useState<{ role_id: string; form_template_id: string }[]>([]);
  const [forms, setForms] = useState<{ id: string; name: string }[]>([]);

  const load = useCallback(async () => {
    const [r, e, h, g, d, o, f] = await Promise.all([
      // Archived roles are set aside: they grant nothing and are not listed.
      db.from("roles").select("id, name, description, permissions, status, pending_name, pending_permissions, scope_department, pending_scope, created_by, changed_by, approved_by").neq("status", "archived").order("name"),
      db.from("employees").select("employee_id, name, designation, active").order("name"),
      db.from("employee_roles").select("employee_id, role_id"),
      db.from("role_groups").select("role_id, department"),
      db.from("departments").select("name").order("name"),
      db.from("form_overseers").select("role_id, form_template_id"),
      db.from("form_templates").select("id, name").eq("status", "published").order("name"),
    ]);
    setOverseen((o.data ?? []) as { role_id: string; form_template_id: string }[]);
    setForms((f.data ?? []) as { id: string; name: string }[]);
    setGroups((g.data ?? []) as { role_id: string; department: string }[]);
    setDepartments(((d.data ?? []) as { name: string }[]).map((x) => x.name));
    setRoles((r.data ?? []) as Role[]);
    setEmployees((e.data ?? []) as Employee[]);
    setHoldings((h.data ?? []) as Holding[]);
  }, []);

  useEffect(() => { void load(); }, [load, currentUser.employee_id]);

  const nameOf = useMemo(() => new Map(employees.map((e) => [e.employee_id, e.name])), [employees]);

  async function act(label: string, fn: () => Promise<{ ok: boolean; error?: string }>) {
    const r = await fn();
    if (!r.ok) { toast.error(r.error ?? "That did not work."); return false; }
    toast.success(label);
    await load();
    return true;
  }

  const head = (
    <div className="flex flex-wrap items-end justify-between" style={{ gap: 12, padding: "4px 2px 0" }}>
      <div className="flex flex-col" style={{ gap: 4, maxWidth: 680 }}>
        <h1 style={{ margin: 0, fontSize: 15, fontWeight: 500, color: "#0F0F12", letterSpacing: "-0.01em" }}>Roles</h1>
        <p style={{ margin: 0, fontSize: 13.5, color: "#6B6B76" }}>Sets of permissions. Changes apply once a second person approves them.</p>
      </div>
      {manage && <button type="button" style={btnDark} onClick={() => setCreating(true)}><Plus size={15} />New role</button>}
    </div>
  );

  if (!manage && !approve && !assign && !can("audit.view")) {
    return <Frame>{head}<NoPermission need="roles.manage or roles.approve" /></Frame>;
  }

  const waiting = roles.filter((r) => r.status === "pending" || r.pending_permissions);

  return (
    <Frame>
      {head}

      {waiting.length > 0 && (
        <section style={{ ...CARD16, overflow: "hidden" }}>
          <div className="flex items-center" style={{ gap: 8, padding: "14px 20px", borderBottom: "1px solid #EEF0F4" }}>
            <h2 style={{ margin: 0, fontSize: 14.5, fontWeight: 500, color: "#0F0F12" }}>Waiting for approval</h2>
            <Tag tone="blue">{waiting.length}</Tag>
          </div>
          <div data-testid="roles-waiting">
            {waiting.map((r, i) => (
              <div key={r.id} className="flex items-center flex-wrap" style={{ gap: 14, padding: "14px 20px", borderTop: i ? "1px solid #F2F4F7" : undefined }}>
                <span style={iconBox}><KeyRound size={15} /></span>
                <span className="flex flex-col min-w-0" style={{ flex: 1, gap: 5 }}>
                  <span style={{ fontSize: 13.5, color: "#0F0F12" }}>
                    {r.status === "pending" ? (
                      <><span style={{ fontWeight: 500 }}>New role</span> {r.name} <span style={{ color: "#6B6B76" }}>· asked for by {nameOf.get(r.created_by ?? "") ?? r.created_by ?? "—"}</span></>
                    ) : (
                      <><span style={{ fontWeight: 500 }}>Change to</span> {r.name}{r.pending_name && r.pending_name !== r.name && <> (renamed {r.pending_name})</>} <span style={{ color: "#6B6B76" }}>· proposed by {nameOf.get(r.changed_by ?? "") ?? r.changed_by ?? "—"}</span></>
                    )}
                  </span>
                  <span className="flex flex-wrap" style={{ gap: 5 }}>
                    {(r.status === "pending" ? r.permissions : r.pending_permissions ?? []).map((p) => {
                      const added = r.status !== "pending" && !r.permissions.includes(p);
                      return <Tag key={p} tone={added ? "green" : "zinc"}>{added ? "+ " : ""}{PERMISSION_LABELS[p] ?? p}</Tag>;
                    })}
                    {r.status !== "pending" && r.permissions.filter((p) => !(r.pending_permissions ?? []).includes(p)).map((p) => (
                      <Tag key={p} tone="red">− {PERMISSION_LABELS[p] ?? p}</Tag>
                    ))}
                  </span>
                </span>
                {approve ? (
                  <span className="flex" style={{ gap: 8 }}>
                    <button type="button" style={{ ...btn, height: 32, color: "#A3352C" }} onClick={() => void act("Rejected", () => decideRole({ data: { roleId: r.id, approve: false } }))}>Reject</button>
                    <button type="button" name={`approve-role-${r.name}`} style={{ ...btnDark, height: 32 }} onClick={() => void act("Approved", () => decideRole({ data: { roleId: r.id, approve: true } }))}>Approve</button>
                  </span>
                ) : <Tag tone="blue" title="Someone with roles.approve must approve this">Needs an approver (roles.approve)</Tag>}
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="flex flex-col" style={{ gap: 18 }} data-testid="roles">
      {roles.filter((r) => r.status !== "rejected").map((r) => (
        <RoleCard
          key={r.id}
          role={r}
          manage={manage}
          assign={assign}
          me={currentUser.employee_id}
          holders={holdings.filter((h) => h.role_id === r.id).map((h) => h.employee_id)}
          employees={employees}
          nameOf={nameOf}
          act={act}
          groups={groups.filter((x) => x.role_id === r.id).map((x) => x.department)}
          departments={departments}
          myDepartment={currentUser.department ?? null}
          oversees={overseen.filter((x) => x.role_id === r.id).map((x) => x.form_template_id)}
          forms={forms}
        />
      ))}
      </div>

      {manage && (
        <RoleEditor
          open={creating}
          title="New role"
          departments={departments}
          onCancel={() => setCreating(false)}
          onSave={async (name, description, permissions, scope) => {
            if (await act("Role created — it waits for approval", () => createRole({ data: { name, description, permissions, scope } }))) setCreating(false);
          }}
        />
      )}
    </Frame>
  );
}

const iconBox: React.CSSProperties = { width: 32, height: 32, borderRadius: 9, background: "#F3F5F8", border: "1px solid #ECEEF2", color: "#3F3F46", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 };

function Frame({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto flex flex-col" style={{ maxWidth: 1080, padding: "18px 28px 48px", gap: 18 }}>{children}</div>;
}

function RoleEditor({ open, title, initial, departments, onSave, onCancel }: {
  open: boolean;
  title: string;
  initial?: { name: string; description: string | null; permissions: string[]; scope_department?: string | null };
  departments: string[];
  onSave: (name: string, description: string, permissions: string[], scope: string | null) => Promise<void>;
  onCancel: () => void;
}) {
  // Limited to one division, or the whole organisation (a central admin).
  const [scope, setScope] = useState(initial?.scope_department ?? "");
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [permissions, setPermissions] = useState<string[]>(initial?.permissions ?? []);
  const [busy, setBusy] = useState(false);
  const off = busy || !name.trim();

  return (
    <Modal open={open} onClose={onCancel} width={620} title={title} sub="Takes effect once someone else approves it"
      foot={<>
        <button type="button" style={btn} onClick={onCancel}>Cancel</button>
        <button type="button" disabled={off} style={{ ...btnDark, opacity: off ? 0.55 : 1 }} onClick={async () => {
          setBusy(true);
          await onSave(name, description, permissions, scope || null);
          setBusy(false);
        }}>{initial ? "Propose change" : "Create role"}</button>
      </>}>
      <label className="flex flex-col" style={{ gap: 6 }}>
        <span style={{ fontSize: 13, fontWeight: 500, color: "#0F0F12" }}>Name</span>
        <input name="role-name" placeholder="e.g. Vendor risk reviewer" style={field} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      {!initial && (
        <label className="flex flex-col" style={{ gap: 6 }}>
          <span style={{ fontSize: 13, fontWeight: 500, color: "#0F0F12" }}>What it is for</span>
          <input placeholder="One line about the role" style={field} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
      )}
      <label className="flex flex-col" style={{ gap: 6 }}>
        <span style={{ fontSize: 13, fontWeight: 500, color: "#0F0F12" }}>Limited to division</span>
        <select aria-label="Limited to division" style={field} value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="">The whole organisation (central)</option>
          {departments.map((d) => <option key={d} value={d}>{d} only</option>)}
        </select>
      </label>
      <div className="flex flex-col" style={{ gap: 8 }}>
        <span style={{ fontSize: 13, fontWeight: 500, color: "#0F0F12" }}>
          Permissions <span style={{ fontWeight: 400, color: "#9A9AA3" }}>· {permissions.length ? `${permissions.length} selected` : "none selected"}</span>
        </span>
        <div className="grid" style={{ gap: 6, gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))" }}>
          {ALL.map((p) => {
            const on = permissions.includes(p);
            return (
              <label key={p} title={p} className="flex items-center" style={{ gap: 9, height: 36, padding: "0 11px", borderRadius: 9, fontSize: 13, cursor: "pointer",
                border: on ? "1px solid #CFDFF1" : "1px solid #EAEAEC", background: on ? "#F5F9FD" : "#FFFFFF", color: on ? "#0F0F12" : "#27272A" }}>
                <input type="checkbox" name={`perm-${p}`} checked={on} style={{ accentColor: "#E2136E", margin: 0 }}
                       onChange={() => setPermissions((ps) => ps.includes(p) ? ps.filter((x) => x !== p) : [...ps, p])} />
                {PERMISSION_LABELS[p]}
              </label>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}

/** One line of a role's card: what it is about, then its chips. */
function Line({ label, children, ...rest }: { label: string; children: React.ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className="grid items-center" style={{ gridTemplateColumns: "minmax(120px, 160px) 1fr", gap: "8px 16px", padding: "12px 20px", borderTop: "1px solid #F2F4F7" }}>
      <span style={{ fontSize: 12.5, color: "#6B6B76" }}>{label}</span>
      <span className="flex flex-wrap items-center" style={{ gap: 6 }} {...rest}>{children}</span>
    </div>
  );
}

const chip: React.CSSProperties = { display: "inline-flex", alignItems: "center", gap: 4, height: 26, padding: "0 9px", border: "1px solid #EAEAEC", borderRadius: 7, fontSize: 12.5, color: "#27272A", background: "#FFFFFF" };
const remove: React.CSSProperties = { border: 0, background: "transparent", padding: 0, marginLeft: 2, color: "inherit", opacity: 0.6, display: "inline-flex", cursor: "pointer" };
const none: React.CSSProperties = { fontSize: 12.5, color: "#9A9AA3" };

/** A dashed "+ Person" chip that is the picker; Give appears once something is picked. */
function Adder({ name, label, aria, value, onChange, options, button, onGive }: {
  name: string; label: string; aria?: string; value: string; onChange: (v: string) => void;
  options: { value: string; label: string }[]; button: string; onGive: () => void;
}) {
  if (!options.length) return null;
  return (
    <span className="inline-flex items-center" style={{ gap: 6 }}>
      <select name={name} aria-label={aria ?? label} value={value} onChange={(e) => onChange(e.target.value)}
              style={{ ...dashed, height: 26, padding: "0 9px", appearance: value ? "auto" : "none", width: value ? undefined : `${label.length + 5}ch`, maxWidth: 240, color: value ? "#0F0F12" : "#6B6B76" }}>
        <option value="">+ {label}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {value && <button type="button" style={{ ...btnDark, height: 26, padding: "0 10px", fontSize: 12.5, borderRadius: 7 }} onClick={onGive}>{button}</button>}
    </span>
  );
}

function RoleCard({ role: r, manage, assign, me, holders, employees, nameOf, act, groups, departments, myDepartment, oversees, forms }: {
  role: Role; manage: boolean; assign: boolean; me: string; holders: string[]; employees: Employee[];
  groups: string[]; departments: string[]; myDepartment: string | null;
  oversees: string[]; forms: { id: string; name: string }[];
  nameOf: Map<string, string>; act: Act;
}) {
  const [editing, setEditing] = useState(false);
  // Cards start folded to a one-line summary (design); the chevron opens the details.
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState("");
  const [addingGroup, setAddingGroup] = useState("");
  const [addingForm, setAddingForm] = useState("");
  const formName = (id: string) => forms.find((f) => f.id === id)?.name ?? "A form";
  const oversee = (formId: string, on: boolean) => async () => {
    const { error } = await db.rpc("set_form_oversight", { p_role: r.id, p_form: formId, p_on: on });
    return error ? { ok: false, error: error.message } : { ok: true };
  };
  const live = r.status === "active";

  return (
    <section className="role-card" data-open={open ? "true" : undefined} style={{ ...CARD16, overflow: "hidden" }}>
      <div className="flex items-start justify-between role-head" style={{ gap: 12, padding: "16px 20px" }}>
        <span className="flex items-start min-w-0" style={{ gap: 12 }}>
          <span style={{ ...iconBox, width: 34, height: 34, borderRadius: 10 }}><ShieldCheck size={16} /></span>
          <span className="flex flex-col" style={{ gap: 3 }}>
            <span className="flex flex-wrap items-center" style={{ gap: 8 }}>
              <span style={{ fontSize: 14.5, fontWeight: 500, color: "#0F0F12" }}>{r.name}</span>
              {r.status === "pending" && <Tag tone="blue">Awaiting approval</Tag>}
              {r.pending_permissions && <Tag tone="blue">Change waiting</Tag>}
            </span>
            {r.description && <span style={{ fontSize: 12.5, color: "#6B6B76" }}>{r.description}</span>}
          </span>
        </span>
        <span className="role-sum">
          <span className="role-pill">{r.scope_department ? `${r.scope_department} only` : "Whole organisation"}</span>
          <span className="role-pill">{`${r.permissions.length} permission${r.permissions.length === 1 ? "" : "s"}`}</span>
          <span className="role-holders">
            {holders.slice(0, 3).map((id) => <Avatar key={id} name={nameOf.get(id) ?? id} size={24} />)}
            <span className="role-holders-text">{holders.length === 0 ? "Nobody" : holders.length === 1 ? nameOf.get(holders[0]) ?? holders[0] : `${holders.length} people`}</span>
          </span>
        </span>
        <span className="role-actions">
          {manage && live && !r.pending_permissions && <button type="button" style={btn} onClick={() => setEditing(true)}>Change</button>}
          <button type="button" className="role-toggle" data-role-toggle={r.name} aria-expanded={open} aria-label={open ? "Hide details" : "Show details"} onClick={() => setOpen(!open)}>
            <ChevronDown size={16} />
          </button>
        </span>
      </div>

      {open && <>
      <Line label="Scope & permissions">
        <span style={chip}>{r.scope_department ? `${r.scope_department} only` : "Whole organisation"}</span>
        {r.permissions.map((p) => <span key={p} style={{ ...chip, background: "#EEF4FB", borderColor: "#E3EDF8", color: "#3F3F46" }}>{PERMISSION_LABELS[p] ?? p}</span>)}
        {r.permissions.length === 0 && <span style={none}>No permissions</span>}
      </Line>

      <Line label="Held by" data-role={r.name}>
        {holders.map((id) => (
          <span key={id} style={{ ...chip, gap: 6, padding: "0 9px 0 3px" }}>
            <Avatar name={nameOf.get(id) ?? id} size={20} />{nameOf.get(id) ?? id}
            {assign && id !== me && (
              <button type="button" title="Take this role away" aria-label={`Take ${r.name} from ${nameOf.get(id) ?? id}`} style={remove}
                      onClick={() => void act(`${r.name} taken from ${nameOf.get(id) ?? id}`, () => assignRole({ data: { employeeId: id, roleId: r.id, assign: false } }))}>
                <X size={12} />
              </button>
            )}
          </span>
        ))}
        {holders.length === 0 && <span style={none}>Nobody</span>}
        {assign && live && (
          <Adder name={`give-${r.name}`} label="Person" aria={`Give ${r.name} to`} value={adding} onChange={setAdding} button="Give"
                 options={employees.filter((e) => e.active && !holders.includes(e.employee_id) && e.employee_id !== me).map((e) => ({ value: e.employee_id, label: `${e.name} (${e.employee_id})` }))}
                 onGive={async () => { if (await act(`${r.name} given to ${nameOf.get(adding) ?? adding}`, () => assignRole({ data: { employeeId: adding, roleId: r.id, assign: true } }))) setAdding(""); }} />
        )}
      </Line>

      <Line label="Departments" data-role-groups={r.name}>
        {groups.map((d) => (
          <span key={d} style={chip}>
            {d}
            {assign && d !== myDepartment && (
              <button type="button" title="Take this role from the department" aria-label={`Remove ${d}`} style={remove}
                      onClick={() => void act(`${r.name} taken from everyone in ${d}`, () => assignRoleGroup({ data: { department: d, roleId: r.id, assign: false } }))}>
                <X size={12} />
              </button>
            )}
          </span>
        ))}
        {groups.length === 0 && <span style={none}>No department</span>}
        {assign && live && (
          <Adder name={`give-group-${r.name}`} label="Department" aria={`Give ${r.name} to everyone in`} value={addingGroup} onChange={setAddingGroup} button="Give"
                 options={departments.filter((d) => !groups.includes(d) && d !== myDepartment).map((d) => ({ value: d, label: d }))}
                 onGive={async () => { if (await act(`${r.name} given to everyone in ${addingGroup}`, () => assignRoleGroup({ data: { department: addingGroup, roleId: r.id, assign: true } }))) setAddingGroup(""); }} />
        )}
      </Line>

      {(oversees.length > 0 || manage) && (
        <Line label="Sees requests of" data-role-oversees={r.name}
              title="Whoever holds this role sees every request of these forms, and no others they have no part in">
          {oversees.map((id) => (
            <span key={id} style={chip}>
              {formName(id)}
              {manage && (
                <button type="button" title="Stop this role seeing every request of the form" aria-label={`Stop overseeing ${formName(id)}`} style={remove}
                        onClick={() => void act(`${r.name} no longer sees every ${formName(id)}`, oversee(id, false))}>
                  <X size={12} />
                </button>
              )}
            </span>
          ))}
          {oversees.length === 0 && <span style={none}>Only requests they have a part in</span>}
          {manage && live && (
            <Adder name={`oversee-${r.name}`} label="Form" aria={`${r.name}: see every request of`} value={addingForm} onChange={setAddingForm} button="Add"
                   options={forms.filter((f) => !oversees.includes(f.id)).map((f) => ({ value: f.id, label: f.name }))}
                   onGive={async () => { if (await act(`${r.name} now sees every ${formName(addingForm)}`, oversee(addingForm, true))) setAddingForm(""); }} />
          )}
        </Line>
      )}

      {live && (r.approved_by || r.created_by) && (
        <div style={{ padding: "11px 20px", borderTop: "1px solid #F2F4F7", background: "#F7F8FA", fontSize: 12.5, color: "#6B6B76" }}>
          Approved by <span style={{ color: "#0F0F12" }}>{nameOf.get(r.approved_by ?? "") ?? r.approved_by ?? "—"}</span>
          {" · "}created by <span style={{ color: "#0F0F12" }}>{nameOf.get(r.created_by ?? "") ?? r.created_by ?? "—"}</span>
        </div>
      )}
      </>}

      {editing && (
        <RoleEditor
          open
          title={`Change ${r.name}`}
          initial={r}
          departments={departments}
          onCancel={() => setEditing(false)}
          onSave={async (name, _d, permissions, scope) => {
            if (await act("Change proposed — it waits for approval", () =>
              proposeRoleChange({ data: { roleId: r.id, name: name !== r.name ? name : null, permissions, scope } }))) setEditing(false);
          }}
        />
      )}
    </section>
  );
}
