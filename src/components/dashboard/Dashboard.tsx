import { Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { actOnStep, labelSubjects, type ChainAction } from "@/lib/chain";
import {
  ArrowLeftRight,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  DoorOpen,
  FileText,
  Layers,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { PRIMARY } from "@/components/admin/kit";
import { useCallback, useEffect, useState } from "react";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/dates";

type StatusKey = "draft" | "submitted" | "in_progress" | "on_hold" | "completed" | "rejected" | "cancelled";

const STATUS_MAP: Record<StatusKey, { l: string; bg: string; fg: string; dot: string }> = {
  submitted: { l: "Submitted", bg: "#EEF1FD", fg: "#3A4FC0", dot: "#4F6BED" },
  in_progress: { l: "In Progress", bg: "#EEF1FD", fg: "#3A4FC0", dot: "#4F6BED" },
  on_hold: { l: "On Hold", bg: "#FDF4E3", fg: "#8A5300", dot: "#D99A2B" },
  completed: { l: "Completed", bg: "#EAF6EF", fg: "#1F6B47", dot: "#2F9E6B" },
  cancelled: { l: "Cancelled", bg: "#F0F3F7", fg: "#4A5668", dot: "#8A94A3" },
  // Both are statuses a request can have — a follow-up starts as a draft —
  // and a dashboard that met one used to crash on it.
  draft: { l: "Draft", bg: "#F0F3F7", fg: "#4A5668", dot: "#8A94A3" },
  rejected: { l: "Rejected", bg: "#FCEDEB", fg: "#B4372D", dot: "#D2553F" },
};

function StatusBadge({ status }: { status: StatusKey }) {
  const c = STATUS_MAP[status] ?? STATUS_MAP.in_progress;
  return (
    <span className="inline-flex items-center whitespace-nowrap"
      style={{ gap: 6, height: 22, padding: "0 8px", borderRadius: 6, background: c.bg, color: c.fg, fontSize: 12.5 }}>
      <span style={{ width: 6, height: 6, borderRadius: "50%", background: c.dot }} />
      {c.l}
    </span>
  );
}

// The design's frame for a panel: hairline, rounded, a breath of shadow.
const PANEL: React.CSSProperties = { border: "1px solid #E3E8EF", borderRadius: 14, background: "#FFFFFF", boxShadow: "0 1px 2px rgba(30,45,70,0.04)" };
const HEAD: React.CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "14px 18px", borderBottom: "1px solid #EDF1F5" };
const H2: React.CSSProperties = { margin: 0, fontSize: 14.5, fontWeight: 500, color: "#1B2230" };
const MORE: React.CSSProperties = { display: "flex", alignItems: "center", gap: 4, fontSize: 12.5, color: "#5D6878", textDecoration: "none" };

type LiveStats = { pending: number; active: number; completedMonth: number; availableForms: number; overdue: number; onHold: number };

function useLiveStats(employeeId: string, department: string | null, seesAllForms: boolean) {
  const [stats, setStats] = useState<LiveStats | null>(null);

  useEffect(() => {
    if (!employeeId) return;
    let cancel = false;
    (async () => {
      const now = new Date();

      const [
        { count: pending },
        { count: overdue },
        { data: activeRows },
        { count: completedMonth },
        { data: publishedForms },
      ] = await Promise.all([
        db.from("approval_requests").select("*", { count: "exact", head: true })
          .eq("approver_user_id", employeeId).eq("status", "pending"),
        db.from("approval_requests").select("*", { count: "exact", head: true })
          .eq("approver_user_id", employeeId).eq("status", "pending").lt("deadline_at", now.toISOString()),
        db.from("form_submissions").select("status")
          .eq("submitted_by", employeeId).in("status", ["submitted", "in_progress", "on_hold"]),
        // Decided this month, whenever it was raised (db/009_sow_gaps.sql).
        db.rpc("my_completed_this_month", {}).then((r) => ({ count: (r.data as number | null) ?? 0 })),
        db.from("form_templates").select("audience_departments").eq("status", "published"),
      ]);

      if (cancel) return;
      const onHold = (activeRows ?? []).filter((r) => r.status === "on_hold").length;
      setStats({
        pending: pending ?? 0,
        active: (activeRows ?? []).length,
        completedMonth: completedMonth ?? 0,
        // The forms this person may raise, as Available Forms offers them.
        availableForms: ((publishedForms ?? []) as { audience_departments: string[] | null }[])
          .filter((f) => seesAllForms || !f.audience_departments?.length || f.audience_departments.includes(department ?? "")).length,
        overdue: overdue ?? 0,
        onHold,
      });
    })();
    return () => { cancel = true; };
  }, [employeeId, department, seesAllForms]);

  return stats;
}

type Stat = { label: string; value: number; sub: string; dot?: string; tone?: string; Icon: LucideIcon; trend?: boolean };

function StatCard({ s, loading }: { s: Stat; loading?: boolean }) {
  return (
    <div data-stat={s.label} style={{ ...PANEL, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 10 }}>
      <span className="flex items-start justify-between" style={{ gap: 8, fontSize: 12.5, lineHeight: 1.35, color: "#5D6878" }}>
        {s.label}
        <span style={{ width: 26, height: 26, flexShrink: 0, borderRadius: 7, background: "#F3F6FA", border: "1px solid #E7ECF2", display: "flex", alignItems: "center", justifyContent: "center", color: "#5D6878" }}>
          <s.Icon size={13} strokeWidth={1.6} />
        </span>
      </span>
      <span className="flex flex-col items-start" style={{ gap: 4 }}>
        <span data-stat-value style={{ fontSize: 26, lineHeight: 1.1, fontWeight: 500, letterSpacing: "-0.02em", color: "#1B2230", fontVariantNumeric: "tabular-nums" }}>
          {loading ? <span className="inline-block rounded-md animate-pulse" style={{ width: 36, height: 26, background: "#F0F3F7" }} /> : s.value}
        </span>
        <span className="flex items-center" style={{ gap: s.trend ? 5 : 6, fontSize: 12.5, color: s.tone ?? "#5D6878" }}>
          {s.dot && <span style={{ width: 6, height: 6, borderRadius: "50%", background: s.dot }} />}
          {s.trend && <TrendingUp size={12} strokeWidth={1.8} />}
          {s.sub}
        </span>
      </span>
    </div>
  );
}

type Recent = { id: string; form: string; sub: string | null; date: string; status: StatusKey; next: string };

// The same reference the status screen prints and notifications carry,
// so two claims on one form can be told apart at a glance.
function subjectRef(id: string, ref?: string | null) {
  return ref ?? `AMS-${id.slice(0, 8).toUpperCase()}`;
}

// ---------------------------------------------------------------------
// Both panels below used to be constants: four invented approvals and
// five invented submissions, with names and dates belonging to nobody.
// They sat directly beneath stat cards that were already live, so the
// numbers and the lists under them described different systems.
// ---------------------------------------------------------------------
function useRecentSubmissions(employeeId: string) {
  const [rows, setRows] = useState<Recent[] | null>(null);

  useEffect(() => {
    if (!employeeId) return;
    let cancel = false;
    (async () => {
      const { data: subs } = await db
        .from("form_submissions")
        .select("id, form_template_id, status, submitted_at, ref_number")
        .eq("submitted_by", employeeId)
        .order("submitted_at", { ascending: false })
        .limit(5);
      const list = subs ?? [];

      const templateIds = Array.from(new Set(list.map((r) => r.form_template_id).filter(Boolean)));
      const names: Record<string, string> = {};
      if (templateIds.length) {
        const { data: forms } = await db
          .from("form_templates").select("id, name").in("id", templateIds);
        (forms ?? []).forEach((f) => { names[f.id] = f.name; });
      }

      // "Next action" is whoever the chain is waiting on. Anything
      // finished is waiting on nobody, and says so.
      const nextBy: Record<string, string> = {};
      if (list.length) {
        const { data: steps } = await db
          .from("approval_requests")
          .select("submission_id, approver_user_id, status")
          .in("submission_id", list.map((r) => r.id))
          .in("status", ["pending", "clarification"]);
        const approverIds = Array.from(new Set((steps ?? []).map((x) => x.approver_user_id).filter(Boolean)));
        const who: Record<string, string> = {};
        if (approverIds.length) {
          const { data: emps } = await db
            .from("employees").select("employee_id, name, designation").in("employee_id", approverIds);
          (emps ?? []).forEach((e) => { who[e.employee_id] = e.designation || e.name; });
        }
        (steps ?? []).forEach((x) => {
          if (!x.submission_id) return;
          nextBy[x.submission_id] = x.status === "clarification"
            ? `Clarification asked by ${who[x.approver_user_id] ?? x.approver_user_id}`
            : `Awaiting ${who[x.approver_user_id] ?? x.approver_user_id}`;
        });
      }

      if (cancel) return;
      setRows(list.map((r) => ({
        id: r.id,
        form: r.form_template_id ? (names[r.form_template_id] ?? "Submission") : "Submission",
        sub: subjectRef(r.id, (r as { ref_number?: string | null }).ref_number),
        // Its day in Dhaka, however the driver hands the timestamp over.
        date: r.submitted_at ? new Date(r.submitted_at as string).toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" }) : "—",
        status: (r.status ?? "in_progress") as StatusKey,
        next: nextBy[r.id] ?? "—",
      })));
    })();
    return () => { cancel = true; };
  }, [employeeId]);

  return rows;
}

type PendingItem = {
  id: string; who: string; initials: string; what: string; due: string; overdue: boolean;
  /** A step that needs a signature is signed in the queue, not here. */
  needsSignature: boolean; subjectId: string | null;
};

function usePendingForMe(employeeId: string) {
  const [rows, setRows] = useState<PendingItem[] | null>(null);

  const load = useCallback(async () => {
    if (!employeeId) return;
    {
      const { data: steps } = await db
        .from("approval_requests")
        .select("id, subject_id, subject_type, submission_id, deadline_at, require_signature")
        .eq("approver_user_id", employeeId)
        .eq("status", "pending")
        .order("deadline_at")
        .limit(5);
      const list = steps ?? [];
      const subjects = list.length ? await labelSubjects(list) : {};

      const requesterIds = Array.from(new Set(
        Object.values(subjects).map((v) => v.requester).filter(Boolean) as string[]));
      const people: Record<string, string> = {};
      if (requesterIds.length) {
        const { data: emps } = await db
          .from("employees").select("employee_id, name").in("employee_id", requesterIds);
        (emps ?? []).forEach((e) => { people[e.employee_id] = e.name; });
      }

      const today = new Date().toDateString();
      setRows(list.map((r) => {
        const info = r.subject_id ? subjects[r.subject_id] : undefined;
        const name = info?.requester ? (people[info.requester] ?? info.requester) : "—";
        const when = r.deadline_at ? new Date(r.deadline_at) : null;
        return {
          id: r.id,
          who: name,
          initials: name.split(" ").map((x) => x[0]).slice(0, 2).join("").toUpperCase() || "?",
          what: info?.label ?? "A request",
          due: !when ? "No deadline"
            : when.toDateString() === today ? "Today"
            : fmtDate(when),
          overdue: when ? when.getTime() < Date.now() : false,
          needsSignature: !!(r as { require_signature?: boolean }).require_signature,
          subjectId: r.subject_id ?? null,
        };
      }));
    }
  }, [employeeId]);

  useEffect(() => { void load(); }, [load]);

  return { rows, reload: load };
}

/** "Sun, Nov 29" — the year only when it is not this one. */
function shortDay(iso: string): string {
  if (!iso || iso === "—") return "—";
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
}

function RecentTable({ rows }: { rows: Recent[] | null }) {
  // The whole row opens the request, as it always has; the link is for the keyboard.
  const navigate = useNavigate();
  const th: React.CSSProperties = { textAlign: "left", fontSize: 12.5, fontWeight: 400, color: "#5D6878", padding: "9px 18px", background: "#FBFCFD", borderBottom: "1px solid #EDF1F5" };
  return (
    <section aria-labelledby="recent-h" style={{ ...PANEL, flex: "1.75 1 520px", minWidth: 0, overflow: "hidden", display: "flex", flexDirection: "column" }}>
      <div style={HEAD}>
        <h2 id="recent-h" style={H2}>My Recent Submissions</h2>
        <Link to="/submissions" className="hover:underline" style={MORE}>View all <ChevronRight size={12} strokeWidth={1.6} /></Link>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", minWidth: 560, borderCollapse: "collapse", fontSize: 13.5 }}>
          <thead><tr><th scope="col" style={th}>Form</th><th scope="col" style={th}>Submitted</th><th scope="col" style={th}>Status</th><th scope="col" style={th}>Next action</th></tr></thead>
          <tbody>
            {rows === null && <tr><td colSpan={4} style={{ padding: 18, fontSize: 12.5, color: "#8A94A3" }}>Loading…</td></tr>}
            {rows !== null && rows.length === 0 && (
              <tr><td colSpan={4} style={{ padding: 18, fontSize: 12.5, color: "#8A94A3" }}>Nothing submitted yet. Pick something from Available Forms.</td></tr>
            )}
            {(rows ?? []).map((r, i) => {
              const last = i === (rows ?? []).length - 1;
              const td: React.CSSProperties = { padding: "12px 18px", borderBottom: last ? "none" : "1px solid #F0F3F7" };
              return (
                <tr key={r.id} className="hover:bg-[#FBFCFD] cursor-pointer"
                  onClick={(e) => { if (!(e.target as HTMLElement).closest("a")) void navigate({ to: "/status/$submissionId", params: { submissionId: r.id } }); }}>
                  <td style={td}>
                    <Link to="/status/$submissionId" params={{ submissionId: r.id }} style={{ textDecoration: "none", display: "block" }}>
                      <div style={{ color: "#1B2230", fontWeight: 500 }}>{r.form}</div>
                      {r.sub && <div style={{ fontSize: 12.5, color: "#6B7686", fontVariantNumeric: "tabular-nums" }}>{r.sub}</div>}
                    </Link>
                  </td>
                  <td style={{ ...td, color: "#3B4553", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{shortDay(r.date)}</td>
                  <td style={{ ...td, whiteSpace: "nowrap" }}><StatusBadge status={r.status} /></td>
                  <td style={{ ...td, color: "#5D6878" }}>{r.next === "—" ? <span style={{ color: "#8A94A3" }}>—</span> : r.next}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// Every tile now goes somewhere that exists. Two of the originals did
// not: "Weekend Office Access" is not a form anybody seeded, and "Event
// Venue Booking" belongs to event coordination — a module the plan
// deliberately excludes. Advertising them was the same class of thing as
// the invented names this codebase already swept out once.
type QuickTile =
  | { label: string; Icon: LucideIcon; kind: "form"; formName: string }
  | { label: string; Icon: LucideIcon; kind: "route"; to: "/movement-orders" };

const QUICK: QuickTile[] = [
  { label: "Gate Pass", Icon: DoorOpen, kind: "form", formName: "Gate Pass" },
  { label: "Leave Application", Icon: Calendar, kind: "form", formName: "Leave Application" },
  { label: "Movement Order", Icon: ArrowLeftRight, kind: "route", to: "/movement-orders" },
  {
    label: "Travel & Expense",
    Icon: Building2,
    kind: "form",
    formName: "Travel & Expense Reimbursement",
  },
];

const TILE_CLASS = "flex items-center transition-colors hover:bg-[#FBFCFD] hover:border-[#CFD7E2]";
const TILE_STYLE: React.CSSProperties = { gap: 12, padding: "12px 14px", border: "1px solid #E3E8EF", borderRadius: 11, background: "#FFFFFF", textDecoration: "none" };

function QuickSubmit() {
  // Template ids are remapped when a tenant is cloned, so the id has to
  // be looked up by name rather than written down.
  const [formIds, setFormIds] = useState<Record<string, string>>({});

  useEffect(() => {
    (async () => {
      const { data } = await db
        .from("form_templates")
        .select("id, name")
        .eq("status", "published");
      const map: Record<string, string> = {};
      (data ?? []).forEach((f: { id: string; name: string }) => { map[f.name] = f.id; });
      setFormIds(map);
    })();
  }, []);

  return (
    <section aria-labelledby="quick-h" style={{ ...PANEL, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, padding: "14px 18px", borderBottom: "1px solid #EDF1F5" }}>
        <h2 id="quick-h" style={H2}>Quick Submit</h2>
        <span style={{ fontSize: 12.5, color: "#5D6878" }}>Frequently used forms</span>
      </div>
      <div style={{ padding: "14px 18px 18px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
        {QUICK.map((q) => {
          const face = (sub: string) => (
            <>
              <span style={{ width: 32, height: 32, borderRadius: 9, background: "#F3F6FA", border: "1px solid #E7ECF2", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, color: "#3B4553" }}>
                <q.Icon size={15} strokeWidth={1.5} />
              </span>
              <span className="flex flex-col min-w-0" style={{ flex: 1 }}>
                <span style={{ fontSize: 13.5, color: "#1B2230" }}>{q.label}</span>
                <span style={{ fontSize: 12.5, color: "#5D6878" }}>{sub}</span>
              </span>
              <ChevronRight size={13} strokeWidth={1.6} style={{ color: "#8A94A3" }} />
            </>
          );
          if (q.kind === "route") {
            return <Link key={q.label} to={q.to} className={TILE_CLASS} style={TILE_STYLE}>{face("Open")}</Link>;
          }
          const id = formIds[q.formName];
          if (!id) {
            return <div key={q.label} className="flex items-center" style={{ ...TILE_STYLE, opacity: 0.55 }}>{face("Not published")}</div>;
          }
          return (
            <Link key={q.label} to="/forms/$formId" params={{ formId: id }} className={TILE_CLASS} style={TILE_STYLE}>
              {face("Submit")}
            </Link>
          );
        })}
      </div>
    </section>
  );
}

function PendingRow({ p, onDone }: { p: PendingItem; onDone: () => void }) {
  const { currentUser } = useCurrentUser();
  const [busy, setBusy] = useState(false);
  // Reject and clarify both need a reason, so the row opens an input in
  // place rather than acting blind — the same inline-confirm shape the
  // forms list already uses for delete.
  const [mode, setMode] = useState<null | "reject" | "clarification">(null);
  const [reason, setReason] = useState("");

  async function act(action: ChainAction, comment?: string) {
    setBusy(true);
    const { error } = await actOnStep(p.id, action, currentUser.employee_id, comment);
    setBusy(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(
      action === "approve" ? "Approved" : action === "reject" ? "Rejected" : "Clarification requested",
    );
    setMode(null);
    setReason("");
    onDone();
  }

  const btn: React.CSSProperties = { height: 26, padding: "0 10px", borderRadius: 7, fontSize: 12.5, display: "inline-flex", alignItems: "center" };
  const plain: React.CSSProperties = { ...btn, border: "1px solid #E3E8EF", background: "#FFFFFF" };

  if (mode) {
    return (
      <div className="flex items-center flex-wrap" style={{ gap: 6 }}>
        <input
          autoFocus
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={mode === "reject" ? "Reason for rejection" : "What do you need?"}
          style={{ ...plain, width: 200, color: "#1B2230", outline: "none" }}
        />
        <button
          onClick={() => void act(mode, reason)}
          disabled={busy || !reason.trim()}
          className="cursor-pointer"
          style={{ ...btn, border: 0, fontWeight: 500, color: "#fff", background: mode === "reject" ? "#B4372D" : PRIMARY, opacity: busy || !reason.trim() ? 0.5 : 1 }}
        >
          {busy ? "…" : "Confirm"}
        </button>
        <button onClick={() => { setMode(null); setReason(""); }} className="cursor-pointer" style={{ ...plain, color: "#344050" }}>
          Cancel
        </button>
      </div>
    );
  }

  if (p.needsSignature) {
    return (
      <Link to="/approvals" search={{ focus: p.subjectId ?? undefined }} style={{ ...plain, color: "#3A4FC0", textDecoration: "none" }}>
        Sign in queue
      </Link>
    );
  }

  return (
    <div className="flex flex-wrap" style={{ gap: 6 }}>
      <button onClick={() => void act("approve")} disabled={busy} className="cursor-pointer"
        style={{ ...btn, border: 0, background: PRIMARY, fontWeight: 500, color: "#FFFFFF", opacity: busy ? 0.5 : 1 }}>
        {busy ? "…" : "Approve"}
      </button>
      <button onClick={() => setMode("reject")} disabled={busy} className="cursor-pointer" style={{ ...plain, color: "#B4372D", opacity: busy ? 0.5 : 1 }}>
        Reject
      </button>
      <button onClick={() => setMode("clarification")} disabled={busy} className="cursor-pointer" style={{ ...plain, color: "#344050", opacity: busy ? 0.5 : 1 }}>
        Clarify
      </button>
    </div>
  );
}

function PendingApprovals({
  pendingCount,
  rows,
  onRefresh,
}: {
  pendingCount: number;
  rows: PendingItem[] | null;
  onRefresh: () => void;
}) {
  return (
    <section aria-labelledby="pending-h" style={{ ...PANEL, flex: "1 1 300px", minWidth: 0, overflow: "hidden", display: "flex", flexDirection: "column" }}>
      <div style={HEAD}>
        <div className="flex items-center" style={{ gap: 8 }}>
          <h2 id="pending-h" style={H2}>Pending Your Approval</h2>
          {pendingCount > 0 && (
            <span style={{ fontSize: 12.5, color: "#4A5668", background: "#F6F8FB", borderRadius: 6, padding: "0 7px", lineHeight: "20px" }}>{pendingCount}</span>
          )}
        </div>
        <Link to="/approvals" className="hover:underline" style={MORE}>View queue <ChevronRight size={12} strokeWidth={1.6} /></Link>
      </div>
      {rows === null && <div style={{ padding: 18, fontSize: 12.5, color: "#8A94A3" }}>Loading…</div>}
      {rows !== null && rows.length === 0 && <div style={{ padding: 18, fontSize: 12.5, color: "#8A94A3" }}>Nothing is waiting on you.</div>}
      {(rows ?? []).map((p, i) => {
        const hot = p.overdue || p.due === "Today";
        return (
          <div key={p.id} className="flex flex-col" style={{ gap: 8, padding: "14px 18px", borderBottom: i < (rows ?? []).length - 1 ? "1px solid #F0F3F7" : "none" }}>
            <div className="flex items-center" style={{ gap: 12 }}>
              <span style={{ width: 32, height: 32, borderRadius: "50%", background: "#E2E8F0", fontSize: 11.5, fontWeight: 500, color: "#344050", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{p.initials}</span>
              <span className="flex flex-col min-w-0" style={{ flex: 1 }}>
                <span className="truncate" style={{ color: "#1B2230", fontWeight: 500 }}>{p.who}</span>
                <span className="truncate" style={{ fontSize: 12.5, color: "#5D6878" }}>{p.what}</span>
              </span>
              <span style={{ fontSize: 12.5, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums", color: p.overdue ? "#B4372D" : hot ? "#8A5300" : "#5D6878" }}>
                {p.overdue ? "Overdue " : p.due === "Today" ? "Due " : "Due "}{p.due === "Today" ? "today" : p.due}
              </span>
            </div>
            <div style={{ paddingLeft: 44 }}>
              <PendingRow p={p} onDone={onRefresh} />
            </div>
          </div>
        );
      })}
    </section>
  );
}

export function Dashboard() {
  const { currentUser, can } = useCurrentUser();
  const firstName = currentUser.name.split(" ")[0];
  const liveStats = useLiveStats(currentUser.employee_id, currentUser.department ?? null, can("forms.build"));
  const recents = useRecentSubmissions(currentUser.employee_id);
  const { rows: pendingForMe, reload: reloadPending } = usePendingForMe(currentUser.employee_id);
  const loading = liveStats === null;

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  const stats: Stat[] = [
    { label: "Pending Approvals", value: liveStats?.pending ?? 0, sub: liveStats?.overdue ? `${liveStats.overdue} overdue` : "Up to date",
      dot: liveStats?.overdue ? "#D2553F" : "#D99A2B", tone: liveStats?.overdue ? "#B4372D" : undefined, Icon: Clock },
    { label: "My Active Submissions", value: liveStats?.active ?? 0, sub: liveStats?.onHold ? `${liveStats.onHold} on hold` : "All in progress", dot: "#4F6BED", Icon: FileText },
    { label: "Completed This Month", value: liveStats?.completedMonth ?? 0, sub: "This month", tone: "#23784F", Icon: CheckCircle2, trend: true },
    { label: "Forms I Can Submit", value: liveStats?.availableForms ?? 0, sub: "Published forms", Icon: Layers },
  ];

  return (
    <div className="flex flex-col" style={{ padding: "18px 28px 40px", gap: 16, maxWidth: 1480, margin: "0 auto" }}>
      <div className="flex flex-col" style={{ gap: 3, padding: "4px 2px 6px" }}>
        <h1 style={{ margin: 0, fontSize: 15, fontWeight: 500, color: "#1B2230", letterSpacing: "-0.01em" }}>
          {greeting}, {firstName}
        </h1>
        <p style={{ margin: 0, fontSize: 13.5, color: "#5D6878" }}>
          {loading ? (
            <span className="inline-block rounded animate-pulse" style={{ width: 280, height: 14, background: "#F0F3F7" }} />
          ) : (
            <>
              You have{" "}
              <span style={{ color: "#1B2230" }}>{liveStats.pending} pending approval{liveStats.pending !== 1 ? "s" : ""}</span>{" "}
              and <span style={{ color: "#1B2230" }}>{liveStats.active} active submission{liveStats.active !== 1 ? "s" : ""}</span>.
            </>
          )}
        </p>
      </div>

      <section aria-label="Summary" className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 12 }}>
        {stats.map((st) => <StatCard key={st.label} s={st} loading={loading} />)}
      </section>

      <div className="flex flex-wrap items-stretch" style={{ gap: 16 }}>
        <RecentTable rows={recents} />
        <PendingApprovals
          pendingCount={liveStats?.pending ?? 0}
          rows={pendingForMe}
          onRefresh={reloadPending}
        />
      </div>

      <QuickSubmit />
    </div>
  );
}
