import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Lock, MoreHorizontal, Search, ShieldCheck, UserCheck, UserPlus, X } from "lucide-react";
import { db } from "@/lib/db";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import {
  assignRole, decideAccount, decideProfile, directoryStatus, listAccounts, proposeProfile,
  registerAccount, resetAccountPassword, setAccountStatus, unlockAccount, type Account,
  getMfaPolicy, setMfaPolicy, type MfaPolicy,
} from "@/lib/admin-fn";
import { NoPermission, Notice, OneTimeSecret, fmtWhen } from "@/components/admin/kit";
import { Avatar, CARD16, useOutsideClose } from "@/components/campaigns/Bits";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Modal, TabBar, Tag, btn, btnDark, dashed, field } from "@/components/admin/design";

export const Route = createFileRoute("/admin/users")({
  head: () => ({ meta: [{ title: "Users · Admin Services Portal" }] }),
  component: UsersPage,
});

type Employee = { employee_id: string; name: string; designation: string | null; department: string | null; active: boolean };
type Role = { id: string; name: string; status: string };
type Holding = { employee_id: string; role_id: string };
type Act = (label: string, fn: () => Promise<{ ok: boolean; error?: string }>) => Promise<boolean>;

function suggestUsername(name: string): string {
  return name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]/g, "").trim().split(/\s+/).join(".").slice(0, 40);
}

function UsersPage() {
  const { can, currentUser } = useCurrentUser();
  const manage = can("users.manage");
  const approve = can("users.approve");

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState<{ label: string; value: string } | null>(null);
  const [directory, setDirectory] = useState(false);
  const [filter, setFilter] = useState("");
  const [tab, setTab] = useState<"all" | "active" | "pending" | "inactive">("all");
  const [registering, setRegistering] = useState(false);

  const load = useCallback(async () => {
    const [a, e, r, h] = await Promise.all([
      listAccounts(),
      db.from("employees").select("employee_id, name, designation, department, active").order("name"),
      db.from("roles").select("id, name, status").order("name"),
      db.from("employee_roles").select("employee_id, role_id"),
    ]);
    if (a.ok) { setAccounts(a.accounts); setError(null); } else setError(a.error);
    setEmployees((e.data ?? []) as Employee[]);
    setRoles((r.data ?? []) as Role[]);
    setHoldings((h.data ?? []) as Holding[]);
  }, []);

  useEffect(() => {
    if (manage || approve) void load();
    void directoryStatus().then((d) => setDirectory(d.configured)).catch(() => {});
  }, [load, manage, approve, currentUser.employee_id]);

  const nameOf = useMemo(() => new Map(employees.map((e) => [e.employee_id, e.name])), [employees]);
  const waiting = accounts.filter((a) => a.approval_state === "pending" || a.pending_profile);
  const group = (a: Account) => a.approval_state === "pending" ? "pending" : a.status === "active" && a.approval_state === "approved" ? "active" : "inactive";
  const matched = accounts.filter((a) => {
    const q = filter.trim().toLowerCase();
    return !q || [a.username, a.employee_name, a.department, a.employee_id].some((v) => v?.toLowerCase().includes(q));
  });
  const shown = matched.filter((a) => tab === "all" || group(a) === tab);
  const inactive = accounts.filter((a) => group(a) === "inactive").length;

  if (!manage && !approve) {
    return <Shell><NoPermission need="users.manage or users.approve" /></Shell>;
  }

  async function act(label: string, fn: () => Promise<{ ok: boolean; error?: string }>) {
    const r = await fn();
    if (!r.ok) { toast.error(r.error ?? "That did not work."); return false; }
    toast.success(label);
    await load();
    return true;
  }

  return (
    <Shell action={manage ? (
      // The two-step sign-in policy moved off the page into a dialog beside the register button (design).
      <div className="flex items-center" style={{ gap: 8 }}>
        <MfaLauncher />
        <button type="button" style={btnDark} onClick={() => setRegistering(true)}><UserPlus size={15} />Register an account</button>
      </div>
    ) : undefined}>
      {error && <Notice tone="red">{error}</Notice>}
      {secret && <OneTimeSecret label={secret.label} value={secret.value} onDone={() => setSecret(null)} />}

      {waiting.length > 0 && (
        <section aria-labelledby="wait-h" style={{ ...CARD16, overflow: "hidden" }}>
          <div className="flex items-center" style={{ gap: 8, padding: "14px 20px", borderBottom: "1px solid #EEF0F4" }}>
            <h2 id="wait-h" style={{ margin: 0, fontSize: 14.5, fontWeight: 500, color: "#0F0F12" }}>Waiting for approval</h2>
            <Tag tone="blue">{waiting.length}</Tag>
          </div>
          <div data-testid="waiting">
            {waiting.map((a, i) => {
              const decide = (yes: boolean) => () => a.approval_state === "pending"
                ? decideAccount({ data: { userId: a.id, approve: yes } })
                : decideProfile({ data: { userId: a.id, approve: yes } });
              return (
                <div key={a.id} className="flex items-center flex-wrap" style={{ gap: 14, padding: "14px 20px", borderTop: i ? "1px solid #F2F4F7" : undefined }}>
                  <span style={{ width: 32, height: 32, borderRadius: 9, background: "#F3F5F8", border: "1px solid #ECEEF2", color: "#3F3F46", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    {a.approval_state === "pending" ? <UserPlus size={15} /> : <UserCheck size={15} />}
                  </span>
                  <span className="flex flex-col min-w-0" style={{ flex: 1, gap: 3 }}>
                    <span style={{ fontSize: 13.5, color: "#0F0F12" }}>
                      <span style={{ fontWeight: 500 }}>{a.approval_state === "pending" ? "New account" : "Profile change"}</span> · {a.username}
                    </span>
                    {a.approval_state === "pending" ? (
                      <span style={{ fontSize: 12.5, color: "#6B6B76" }}>
                        {a.employee_name ?? a.employee_id}{a.auth_source === "ldap" ? " · directory sign-in" : ""} · asked for by {nameOf.get(a.created_by_employee ?? "") ?? a.created_by_employee ?? "—"}
                      </span>
                    ) : (
                      <span className="flex flex-wrap" style={{ gap: 6, fontSize: 12.5, color: "#6B6B76" }}>
                        {a.pending_profile?.full_name && <span style={{ background: "#F2F4F7", borderRadius: 6, padding: "0 7px", lineHeight: "22px" }}>Name → <span style={{ color: "#0F0F12" }}>{a.pending_profile.full_name}</span></span>}
                        {a.pending_profile?.email && <span style={{ background: "#F2F4F7", borderRadius: 6, padding: "0 7px", lineHeight: "22px" }}>Email → <span style={{ color: "#0F0F12" }}>{a.pending_profile.email}</span></span>}
                        <span style={{ lineHeight: "22px" }}>by {nameOf.get(a.pending_profile?.by ?? "") ?? a.pending_profile?.by ?? "—"}</span>
                      </span>
                    )}
                  </span>
                  {approve ? (
                    <span className="flex" style={{ gap: 8 }}>
                      <button type="button" style={{ ...btn, height: 32, color: "#A3352C" }} onClick={() => void act("Rejected", decide(false))}>Reject</button>
                      <button type="button" name={`approve-${a.username}`} style={{ ...btnDark, height: 32 }} onClick={() => void act("Approved", decide(true))}>Approve</button>
                    </span>
                  ) : <Tag tone="blue" title="Someone with users.approve must approve this">Needs an approver (users.approve)</Tag>}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="flex flex-col" style={{ gap: 12 }}>
        <div className="flex flex-wrap items-center justify-between" style={{ gap: 10 }}>
          <TabBar label="View" value={tab} onChange={setTab} tabs={[
            { id: "all", label: "All", count: matched.length },
            { id: "active", label: "Active", count: matched.filter((a) => group(a) === "active").length },
            { id: "pending", label: "Awaiting approval", count: matched.filter((a) => group(a) === "pending").length },
            ...(inactive ? [{ id: "inactive" as const, label: "Disabled or deactivated", count: matched.filter((a) => group(a) === "inactive").length }] : []),
          ]} />
          <label style={{ flex: "0 1 320px", minWidth: 200, position: "relative", display: "block" }}>
            <span className="sr-only">Filter by name, username or department</span>
            <Search size={14} style={{ position: "absolute", left: 10, top: 11, color: "#9A9AA3" }} />
            <input type="search" placeholder="Filter by name, username or department" value={filter} onChange={(e) => setFilter(e.target.value)}
                   style={{ ...field, height: 36, padding: "0 10px 0 31px", fontSize: 13 }} />
          </label>
        </div>

        <section aria-label="Accounts" style={{ ...CARD16, overflow: "visible" }}>
          <div style={{ overflowX: "auto", borderRadius: "16px 16px 0 0" }}>
            <div style={{ minWidth: 900 }} data-testid="accounts">
              <div className="grid" style={{ gridTemplateColumns: COLS, gap: 16, padding: "10px 16px", background: "#F7F8FA", borderBottom: "1px solid #EEF0F4", fontSize: 12.5, color: "#6B6B76", borderRadius: "16px 16px 0 0" }}>
                <span>Account</span><span>Status</span><span>Roles</span><span>Last sign-in</span><span />
              </div>
              {shown.map((a) => (
                <AccountRow
                  key={a.id}
                  account={a}
                  self={a.employee_id === currentUser.employee_id}
                  manage={manage}
                  roles={roles}
                  held={holdings.filter((h) => h.employee_id === a.employee_id).map((h) => h.role_id)}
                  act={act}
                  // A reset changes the account (it must change the password), so
                  // the list reloads to say so straight away.
                  showSecret={(label, value) => { setSecret({ label, value }); void load(); }}
                />
              ))}
              {shown.length === 0 && <div style={{ fontSize: 13, color: "#9A9AA3", padding: "18px 16px" }}>No accounts match.</div>}
            </div>
          </div>
          <div style={{ padding: "11px 16px", fontSize: 12.5, color: "#9A9AA3" }}>Showing {shown.length} of {accounts.length} accounts</div>
        </section>
      </div>

      {manage && (
        <Register
          open={registering}
          onClose={() => setRegistering(false)}
          employees={employees.filter((e) => e.active && !accounts.some((a) => a.employee_id === e.employee_id))}
          directory={directory}
          onDone={async (username, password) => {
            setRegistering(false);
            if (password) setSecret({ label: `Temporary password for ${username}. Give it to them in person or through a channel only they read.`, value: password });
            await load();
          }}
        />
      )}
    </Shell>
  );
}

const COLS = "minmax(240px, 1.6fr) minmax(170px, 1fr) minmax(200px, 1.2fr) 150px 48px";

function Shell({ action, children }: { action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mx-auto flex flex-col" style={{ maxWidth: 1280, padding: "18px 28px 48px", gap: 18 }}>
      <div className="flex flex-wrap items-end justify-between" style={{ gap: 12, padding: "4px 2px 0" }}>
        <div className="flex flex-col" style={{ gap: 4, maxWidth: 680 }}>
          <h1 style={{ margin: 0, fontSize: 15, fontWeight: 500, color: "#0F0F12", letterSpacing: "-0.01em" }}>Users</h1>
          <p style={{ margin: 0, fontSize: 13.5, color: "#6B6B76" }}>Accounts for people in the org chart. Every new account or change needs someone else to approve it.</p>
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

/** The button that opens the two-step sign-in policy in a dialog; the dialog's
 *  CSS (.mfa-modal) hides the card's own heading and frame. */
function MfaLauncher() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="rd-btn-secondary inline-flex items-center"
              style={{ gap: 7, height: 38, padding: "0 16px", borderRadius: 10, fontSize: 13.5, fontWeight: 500, cursor: "pointer" }}>
        <ShieldCheck size={15} /> Two-step sign-in
      </button>
      <Dialog open={open} onOpenChange={(v) => setOpen(!!v)}>
        <DialogContent className="deleg-modal mfa-modal" style={{ maxWidth: 560, borderRadius: 20, border: 0, maxHeight: "calc(100vh - 48px)", overflowY: "auto" }}>
          <DialogHeader>
            <DialogTitle>Two-step sign-in</DialogTitle>
            <DialogDescription>{null}</DialogDescription>
          </DialogHeader>
          <MfaPolicyCard />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Two-step sign-in: optional, required to administer, or required of everybody (SOW §2.1 r10). */
function MfaPolicyCard() {
  const [policy, setPolicy] = useState<MfaPolicy | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void getMfaPolicy().then((r) => { if (r.ok) setPolicy(r.policy); }); }, []);
  if (!policy) return null;
  const choices: [MfaPolicy, string, string][] = [
    ["optional", "Optional", "Anybody may turn it on for themselves."],
    ["admins", "Required to administer", "Accounts, roles, the org chart, forms and routes, integrations, records and notification settings work only after the second step."],
    ["everyone", "Required of everybody", "Nobody can do anything until they have signed in with the second step; anybody without it is asked to set it up."],
  ];
  return (
    <section style={{ ...CARD16, overflow: "hidden" }}>
      <div style={{ padding: "14px 20px", borderBottom: "1px solid #EEF0F4" }}>
        <h2 style={{ margin: 0, fontSize: 14.5, fontWeight: 500, color: "#0F0F12" }}>Two-step sign-in</h2>
      </div>
      <div className="grid" role="radiogroup" aria-label="Two-step sign-in" data-testid="mfa-policy"
           style={{ gap: 8, padding: "16px 20px", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
        {choices.map(([v, label, note]) => (
          <label key={v} className="flex items-start" style={{ gap: 10, padding: 12, borderRadius: 10, cursor: "pointer",
            border: policy === v ? "1.5px solid #7A9AC8" : "1px solid #EAEAEC", background: policy === v ? "#F4F7FB" : "#FFFFFF" }}>
            <input type="radio" name="mfa-policy" value={v} checked={policy === v} disabled={busy} style={{ margin: "2px 0 0", accentColor: "#4A6FA5" }}
              onChange={async () => {
                if (v === "everyone" && !window.confirm("Require two-step sign-in of everybody? Anybody who has not set it up will be asked to before they can do anything.")) return;
                setBusy(true);
                const r = await setMfaPolicy({ data: { policy: v } });
                setBusy(false);
                if (!r.ok) return void toast.error(r.error);
                setPolicy(v);
                toast.success(`Two-step sign-in: ${label.toLowerCase()}. It applies from each person's next sign-in.`);
              }} />
            <span className="flex flex-col">
              <span style={{ fontSize: 13.5, color: "#0F0F12" }}>{label}</span>
              <span style={{ fontSize: 12, color: "#6B6B76", marginTop: 2, lineHeight: 1.45 }}>{note}</span>
            </span>
          </label>
        ))}
      </div>
    </section>
  );
}

function Register({ open, onClose, employees, directory, onDone }: {
  open: boolean; onClose: () => void; employees: Employee[]; directory: boolean; onDone: (username: string, password: string | null) => Promise<void>;
}) {
  const [employeeId, setEmployeeId] = useState("");
  const [username, setUsername] = useState("");
  const [useDirectory, setUseDirectory] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setError(null);
    setBusy(true);
    const r = await registerAccount({ data: { employeeId, username, directory: useDirectory } });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    toast.success("Account registered — it waits for approval");
    setEmployeeId(""); setUsername("");
    await onDone(username, r.password);
  }

  const choice = (on: boolean, disabled = false): React.CSSProperties => ({
    display: "flex", alignItems: "flex-start", gap: 10, padding: 12, borderRadius: 10, cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.55 : 1,
    border: on ? "1.5px solid #7A9AC8" : "1px solid #EAEAEC", background: on ? "#F4F7FB" : "#FFFFFF",
  });

  return (
    <Modal open={open} onClose={onClose} title="Register an account" sub="Someone else approves it before it works"
      foot={<>
        <button type="button" style={btn} onClick={onClose}>Cancel</button>
        <button type="button" style={{ ...btnDark, opacity: !employeeId || !username || busy ? 0.55 : 1 }} disabled={!employeeId || !username || busy} onClick={() => void submit()}>
          {busy ? "Registering…" : "Register"}
        </button>
      </>}>
      <label className="flex flex-col" style={{ gap: 6 }}>
        <span style={{ fontSize: 13, fontWeight: 500, color: "#0F0F12" }}>Person</span>
        <select name="employee" style={{ ...field, color: employeeId ? "#0F0F12" : "#6B6B76" }} value={employeeId}
          onChange={(e) => {
            setEmployeeId(e.target.value);
            const emp = employees.find((x) => x.employee_id === e.target.value);
            if (emp) setUsername(suggestUsername(emp.name));
          }}>
          <option value="">Choose somebody…</option>
          {employees.map((e) => (
            <option key={e.employee_id} value={e.employee_id}>{e.name} — {e.designation ?? "—"}, {e.department ?? "—"} ({e.employee_id})</option>
          ))}
        </select>
        <span style={{ fontSize: 12, color: "#9A9AA3" }}>From the HR file or directory. One account each.</span>
      </label>
      <label className="flex flex-col" style={{ gap: 6 }}>
        <span style={{ fontSize: 13, fontWeight: 500, color: "#0F0F12" }}>Username</span>
        <input name="username" placeholder="e.g. firstname.lastname" style={field} value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} />
        <span style={{ fontSize: 12, color: "#9A9AA3" }}>3–40 lower-case letters, digits, dots, dashes or underscores.</span>
      </label>
      <div role="radiogroup" aria-label="Signs in with" className="flex flex-col" style={{ gap: 8 }}>
        <span style={{ fontSize: 13, fontWeight: 500, color: "#0F0F12" }}>Signs in with</span>
        <label style={choice(!useDirectory)}>
          <input type="radio" name="signin" checked={!useDirectory} onChange={() => setUseDirectory(false)} style={{ margin: "2px 0 0", accentColor: "#4A6FA5" }} />
          <span className="flex flex-col"><span style={{ fontSize: 13.5, color: "#0F0F12" }}>Password from here</span><span style={{ fontSize: 12, color: "#6B6B76" }}>Generated now, changed at first sign-in</span></span>
        </label>
        <label style={choice(useDirectory, !directory)}>
          <input type="radio" name="signin" disabled={!directory} checked={useDirectory} onChange={() => setUseDirectory(true)} style={{ margin: "2px 0 0", accentColor: "#4A6FA5" }} />
          <span className="flex flex-col"><span style={{ fontSize: 13.5, color: "#0F0F12" }}>Directory (LDAP) password</span>
            <span style={{ fontSize: 12, color: "#6B6B76" }}>{directory ? "Signs in with their directory password" : "No directory is connected here"}</span></span>
        </label>
      </div>
      {error && <Notice tone="red">{error}</Notice>}
    </Modal>
  );
}

function AccountRow({ account: a, self, manage, roles, held, act, showSecret }: {
  account: Account; self: boolean; manage: boolean; roles: Role[]; held: string[]; act: Act;
  showSecret: (label: string, value: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuRef = useOutsideClose(menu, () => setMenu(false));
  const [name, setName] = useState(a.full_name ?? "");
  const [email, setEmail] = useState(a.email ?? "");
  const active = roles.filter((r) => r.status === "active");
  const mine = active.filter((r) => held.includes(r.id));
  const canRoles = manage && !self && !!a.employee_id;

  const items: { label: string; danger?: boolean; run: () => void }[] = [];
  if (manage && a.status !== "deactivated") {
    if (a.auth_source === "local" && a.approval_state === "approved") items.push({ label: "Reset password", run: async () => {
      const r = await resetAccountPassword({ data: { userId: a.id } });
      if (!r.ok) return void toast.error(r.error);
      showSecret(`New temporary password for ${a.username}.`, r.password);
    } });
    if (a.employee_id) items.push({ label: "Change profile", run: () => setEditing((v) => !v) });
    if (!self && a.status === "active" && a.approval_state === "approved") items.push({ label: "Disable", run: () => void act("Disabled", () => setAccountStatus({ data: { userId: a.id, status: "disabled" } })) });
    if (!self && a.status === "disabled") items.push({ label: "Enable", run: () => void act("Enabled", () => setAccountStatus({ data: { userId: a.id, status: "active" } })) });
    if (!self) items.push({ label: "Deactivate", danger: true, run: () => {
      if (window.confirm(`Deactivate ${a.username} permanently? This cannot be undone.`)) {
        void act("Deactivated", () => setAccountStatus({ data: { userId: a.id, status: "deactivated" } }));
      }
    } });
  }

  return (
    <div className="row" style={{ borderBottom: "1px solid #F2F4F7", position: "relative" }} data-username={a.username}>
      <div className="grid items-center" style={{ gridTemplateColumns: COLS, gap: 16, padding: "13px 16px" }}>
        <span className="flex items-center min-w-0" style={{ gap: 12 }}>
          <Avatar name={a.employee_name ?? a.full_name ?? a.username} size={32} />
          <span className="flex flex-col min-w-0">
            <span style={{ fontSize: 13.5, fontWeight: 500, color: "#0F0F12" }}>{a.username}{self && <span style={{ fontWeight: 400, color: "#6B6B76" }}> (you)</span>}</span>
            <span className="truncate" style={{ fontSize: 12.5, color: "#6B6B76" }}>
              {a.employee_name ?? "Evaluation login"} · {a.department ?? (a.employee_id ? "—" : "Acts as any persona")}
            </span>
          </span>
        </span>
        <span className="flex flex-wrap" style={{ gap: 5 }}>
          {a.approval_state === "pending" && <Tag tone="blue">Awaiting approval</Tag>}
          {a.approval_state === "rejected" && <Tag tone="red">Rejected</Tag>}
          {a.approval_state === "approved" && a.status === "active" && <Tag tone="green">Active</Tag>}
          {a.status === "disabled" && <Tag tone="amber">Disabled</Tag>}
          {a.status === "deactivated" && <Tag tone="red">Deactivated</Tag>}
          {a.locked && (manage && a.status !== "deactivated" ? (
            <button type="button" title={`${a.failed_attempts} failed attempts. Unlock it.`} onClick={() => void act("Unlocked", () => unlockAccount({ data: { userId: a.id } }))}
                    style={{ ...dashed, borderStyle: "solid", borderColor: "#F3C9C4", background: "#FDEEEC", color: "#A3352C", display: "inline-flex", alignItems: "center", gap: 4 }}>
              <Lock size={11} />Locked · Unlock
            </button>
          ) : <Tag tone="red" title={`${a.failed_attempts} failed attempts`}>Locked</Tag>)}
          {a.mfa_enabled && <Tag tone="indigo">Two-step</Tag>}
          {a.auth_source === "ldap" && <Tag>Directory</Tag>}
          {a.must_change_pw && a.auth_source === "local" && <Tag>Must change password</Tag>}
        </span>
        <span className="flex flex-wrap items-center" style={{ gap: 5 }}>
          {mine.map((r) => (
            <span key={r.id} className="inline-flex items-center" style={{ gap: 3, fontSize: 12, color: "#3F6399", background: "#EFF3F9", borderRadius: 6, padding: canRoles ? "0 4px 0 8px" : "0 8px", lineHeight: "24px" }}>
              {r.name}
              {canRoles && (
                <button type="button" title="Take this role away" aria-label={`Take ${r.name} away`}
                        onClick={() => void act(`${r.name} taken away`, () => assignRole({ data: { employeeId: a.employee_id!, roleId: r.id, assign: false } }))}
                        style={{ border: 0, background: "transparent", padding: 2, color: "inherit", opacity: 0.6, display: "inline-flex", cursor: "pointer" }}><X size={11} /></button>
              )}
            </span>
          ))}
          {mine.length === 0 && !canRoles && <span style={{ fontSize: 12.5, color: "#9A9AA3" }}>{self && manage ? "Nobody changes their own roles" : "None"}</span>}
          {canRoles && active.some((r) => !held.includes(r.id)) && (
            <select aria-label={`Give ${a.username} a role`} value="" title="Add a role"
                    onChange={(e) => { const r = active.find((x) => x.id === e.target.value); if (r) void act(`${r.name} given`, () => assignRole({ data: { employeeId: a.employee_id!, roleId: r.id, assign: true } })); }}
                    style={{ ...dashed, width: 74, appearance: "none", textAlign: "center" }}>
              <option value="">+ Role</option>
              {active.filter((r) => !held.includes(r.id)).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          )}
        </span>
        <span style={{ fontSize: 13, color: "#3F3F46", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{a.last_login_at ? fmtWhen(a.last_login_at) : "—"}</span>
        <span style={{ textAlign: "right" }} ref={menuRef as React.RefObject<HTMLSpanElement>}>
          {items.length > 0 && (
            <button type="button" aria-haspopup="menu" aria-expanded={menu} aria-label={`Actions for ${a.username}`} onClick={() => setMenu(!menu)}
                    style={{ width: 32, height: 32, border: "1px solid #EAEAEC", background: "#FFFFFF", borderRadius: 8, color: "#3F3F46", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
              <MoreHorizontal size={16} />
            </button>
          )}
          {menu && (
            <div role="menu" style={{ position: "absolute", right: 16, top: 50, minWidth: 180, padding: 5, background: "#FFFFFF", border: "1px solid #EAEAEC", borderRadius: 11, boxShadow: "0 12px 32px -8px rgba(16,16,24,0.18)", display: "flex", flexDirection: "column", gap: 1, zIndex: 10, textAlign: "left" }}>
              {items.map((it) => (
                <button key={it.label} type="button" role="menuitem" className="hover:bg-zinc-50" onClick={() => { setMenu(false); it.run(); }}
                        style={{ display: "flex", alignItems: "center", width: "100%", height: 34, padding: "0 12px", border: 0, background: "transparent", borderRadius: 7, fontSize: 13, textAlign: "left", cursor: "pointer", color: it.danger ? "#B4372D" : "#27272A" }}>
                  {it.label}
                </button>
              ))}
            </div>
          )}
        </span>
      </div>

      {editing && (
        <div className="flex items-end flex-wrap" style={{ gap: 10, padding: "0 16px 14px 60px", maxWidth: 760 }}>
          <label className="flex flex-col" style={{ gap: 5, flex: 1, minWidth: 180 }}>
            <span style={{ fontSize: 12.5, color: "#6B6B76" }}>Name</span>
            <input style={{ ...field, height: 36 }} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="flex flex-col" style={{ gap: 5, flex: 1, minWidth: 180 }}>
            <span style={{ fontSize: 12.5, color: "#6B6B76" }}>Work email</span>
            <input style={{ ...field, height: 36 }} value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <button type="button" style={btn} onClick={() => setEditing(false)}>Cancel</button>
          <button type="button" style={btnDark} onClick={async () => {
            if (await act("Change proposed — it waits for approval", () => proposeProfile({ data: { userId: a.id, fullName: name, email } }))) setEditing(false);
          }}>Propose</button>
        </div>
      )}
    </div>
  );
}

