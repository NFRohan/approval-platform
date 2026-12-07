import { approvalSteps } from "@/lib/steps";
import { Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { actOnStep, labelSubjects, type ChainAction } from "@/lib/chain";
import { ChevronRight } from "lucide-react";
import { PRIMARY } from "@/components/admin/kit";
import { CuStatus, openTask } from "@/components/cu";
import { useCallback, useEffect, useState } from "react";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/dates";

type StatusKey = "draft" | "submitted" | "in_progress" | "on_hold" | "completed" | "rejected" | "cancelled";

// The design's frame for a panel: hairline, rounded, a breath of shadow.
const PANEL: React.CSSProperties = { border: "1px solid #EAEAEC", borderRadius: 14, background: "#FFFFFF", boxShadow: "0 1px 2px rgba(16,16,24,0.04)" };
const HEAD: React.CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "14px 18px", borderBottom: "1px solid #EEF0F4" };
const H2: React.CSSProperties = { margin: 0, fontSize: 14.5, fontWeight: 500, color: "#0F0F12" };
const MORE: React.CSSProperties = { display: "flex", alignItems: "center", gap: 4, fontSize: 12.5, color: "#6B6B76", textDecoration: "none" };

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
        approvalSteps().select("*", { count: "exact", head: true })
          .eq("approver_user_id", employeeId).eq("status", "pending"),
        approvalSteps().select("*", { count: "exact", head: true })
          .eq("approver_user_id", employeeId).eq("status", "pending").lt("deadline_at", now.toISOString()),
        // Archived requests are out of My Submissions' list, so out of the count too.
        db.from("form_submissions").select("status")
          .eq("submitted_by", employeeId).in("status", ["submitted", "in_progress", "on_hold"]).is("archived_at", null),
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

// One of the four figures across the top: a label, the number, and what
// it counts. Each opens the list it counts.
//
// The card is the same panel as before, inside a plain link: the design's
// rules restyle a bordered white link as a secondary button (and a bordered
// panel as its borderless card), so the link carries no border or fill of
// its own and the panel inside gets the panels' look.
function DashMini({ label, value, sub, loading, link }: {
  label: string; value: number; sub: string; loading?: boolean;
  /** The list behind the figure: given the link's props, returns it as a router link. */
  link: (props: { className: string; style: React.CSSProperties; "aria-label": string; "data-mini": string; children: React.ReactNode }) => React.ReactNode;
}) {
  return link({
    className: "dash-mini group",
    "data-mini": label,
    "aria-label": `${label}: ${loading ? "loading" : value}, ${sub}. Open the list`,
    // No radius here: the design greys a bordered box inside a 20px-rounded one.
    style: { display: "flex", minWidth: 0, textDecoration: "none", color: "inherit" },
    children: (
      <div style={{ ...PANEL, flex: 1, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 12, minWidth: 0, transition: "box-shadow .15s, transform .15s" }}>
        <span className="flex items-center justify-between" style={{ gap: 8 }}>
          <span style={{ fontSize: 13, color: "#6B6B76" }}>{label}</span>
          <ChevronRight size={14} strokeWidth={1.6} className="opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity" style={{ color: "#9A9AA3" }} aria-hidden />
        </span>
        <span className="flex items-end justify-between" style={{ gap: 10 }}>
          <span data-mini-value style={{ fontSize: 32, lineHeight: 1, fontWeight: 500, letterSpacing: "-0.035em", color: "#0F0F12", fontVariantNumeric: "tabular-nums" }}>
            {loading ? "–" : value}
          </span>
        </span>
        <span style={{ fontSize: 12, color: "#9A9AA3" }}>{sub}</span>
      </div>
    ),
  });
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
  /** The request behind the step, opened in the request panel. */
  sid: string | null;
};

function usePendingForMe(employeeId: string) {
  const [rows, setRows] = useState<PendingItem[] | null>(null);

  const load = useCallback(async () => {
    if (!employeeId) return;
    {
      const { data: steps } = await approvalSteps()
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
          sid: r.submission_id ?? null,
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
  const th: React.CSSProperties = { textAlign: "left", fontSize: 12.5, fontWeight: 400, color: "#6B6B76", padding: "9px 18px", background: "#F7F8FA", borderBottom: "1px solid #EEF0F4" };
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
            {rows === null && <tr><td colSpan={4} style={{ padding: 18, fontSize: 12.5, color: "#9A9AA3" }}>Loading…</td></tr>}
            {rows !== null && rows.length === 0 && (
              <tr><td colSpan={4} style={{ padding: 18, fontSize: 12.5, color: "#9A9AA3" }}>Nothing submitted yet. Pick something from Available Forms.</td></tr>
            )}
            {(rows ?? []).map((r, i) => {
              const last = i === (rows ?? []).length - 1;
              const td: React.CSSProperties = { padding: "12px 18px", borderBottom: last ? "none" : "1px solid #F2F4F7" };
              return (
                <tr key={r.id} className="hover:bg-[#F7F8FA] cursor-pointer"
                  onClick={(e) => { if (!(e.target as HTMLElement).closest("a")) void navigate({ to: "/status/$submissionId", params: { submissionId: r.id } }); }}>
                  <td style={td}>
                    <Link to="/status/$submissionId" params={{ submissionId: r.id }} style={{ textDecoration: "none", display: "block" }}>
                      <div style={{ color: "#0F0F12", fontWeight: 500 }}>{r.form}</div>
                      {r.sub && <div style={{ fontSize: 12.5, color: "#71717A", fontVariantNumeric: "tabular-nums" }}>{r.sub}</div>}
                    </Link>
                  </td>
                  <td style={{ ...td, color: "#3F3F46", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{shortDay(r.date)}</td>
                  <td style={{ ...td, whiteSpace: "nowrap" }}><CuStatus status={r.status} /></td>
                  <td style={{ ...td, color: "#6B6B76" }}>{r.next === "—" ? <span style={{ color: "#9A9AA3" }}>—</span> : r.next}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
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

  const btn: React.CSSProperties = { height: 32, padding: "0 14px", borderRadius: 10, fontSize: 13, display: "inline-flex", alignItems: "center" };
  const plain: React.CSSProperties = { ...btn, border: "1px solid transparent", background: "#F2F4F7" };

  if (mode) {
    return (
      <div className="flex items-center flex-wrap" style={{ gap: 6 }}>
        <input
          autoFocus
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={mode === "reject" ? "Reason for rejection" : "What do you need?"}
          style={{ ...plain, width: 200, color: "#0F0F12", outline: "none" }}
        />
        <button
          onClick={() => void act(mode, reason)}
          disabled={busy || !reason.trim()}
          className="cursor-pointer"
          style={{ ...btn, border: 0, fontWeight: 500, color: "#fff", background: mode === "reject" ? "#B4372D" : PRIMARY, opacity: busy || !reason.trim() ? 0.5 : 1 }}
        >
          {busy ? "…" : "Confirm"}
        </button>
        <button onClick={() => { setMode(null); setReason(""); }} className="cursor-pointer" style={{ ...plain, color: "#27272A" }}>
          Cancel
        </button>
      </div>
    );
  }

  if (p.needsSignature) {
    return (
      <Link to="/approvals" search={{ focus: p.subjectId ?? undefined }} style={{ ...plain, color: "#3F3F46", textDecoration: "none" }}>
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
      <button onClick={() => setMode("clarification")} disabled={busy} className="cursor-pointer" style={{ ...plain, color: "#27272A", opacity: busy ? 0.5 : 1 }}>
        Clarify
      </button>
    </div>
  );
}

function PendingApprovals({
  pendingCount,
  rows,
  onRefresh,
  ins,
}: {
  pendingCount: number;
  rows: PendingItem[] | null;
  onRefresh: () => void;
  ins: DashInsights | null;
}) {
  return (
    <section aria-labelledby="pending-h" style={{ ...PANEL, flex: "2 1 540px", minWidth: 0, overflow: "hidden", display: "flex", flexDirection: "column" }}>
      <div style={HEAD}>
        <div className="flex items-center" style={{ gap: 8 }}>
          <h2 id="pending-h" style={H2}>Your queue</h2>
          {/* Once the queue summary below has loaded it carries the count. */}
          {!ins && pendingCount > 0 && (
            <span style={{ fontSize: 12.5, color: "#3F3F46", background: "#F2F4F7", borderRadius: 6, padding: "0 7px", lineHeight: "20px" }}>{pendingCount}</span>
          )}
        </div>
        <Link to="/approvals" className="hover:underline" style={MORE}>Open all <ChevronRight size={12} strokeWidth={1.6} /></Link>
      </div>
      <DashQueue q={ins} />
      {rows === null && <div style={{ padding: 18, fontSize: 12.5, color: "#9A9AA3" }}>Loading…</div>}
      {rows !== null && rows.length === 0 && <div style={{ padding: 18, fontSize: 12.5, color: "#9A9AA3" }}>Nothing is waiting on you.</div>}
      {/* The first few only, so the card keeps one size beside On time; the rest are a click away. */}
      {(rows ?? []).slice(0, QUEUE_SHOWN).map((p) => {
        const hot = p.overdue || p.due === "Today";
        return (
          <div key={p.id} className="flex items-center flex-wrap" style={{ gap: "10px 16px", padding: "14px 20px", borderTop: "1px solid #EEF0F4" }}>
            {/* The person and the request open it in the panel; the buttons stay apart. */}
            <div className={p.sid ? "flex items-center cu-click" : "flex items-center"}
              role={p.sid ? "link" : undefined} tabIndex={p.sid ? 0 : undefined}
              aria-label={p.sid ? `Open ${p.what}` : undefined}
              onClick={() => { if (p.sid) openTask(p.sid); }}
              onKeyDown={(e) => { if (e.key === "Enter" && p.sid) openTask(p.sid); }}
              style={{ gap: 12, flex: "1 1 260px", minWidth: 0 }}>
              <span style={{ width: 36, height: 36, borderRadius: "50%", background: "#E7F0F9", fontSize: 11.5, fontWeight: 500, color: "#27272A", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{p.initials}</span>
              <span className="flex flex-col min-w-0" style={{ flex: 1 }}>
                <span className="truncate" style={{ color: "#0F0F12", fontWeight: 500 }}>{p.who}</span>
                <span className="truncate" style={{ fontSize: 12.5, color: "#6B6B76" }}>{p.what}</span>
              </span>
              <span style={{ fontSize: 12, fontWeight: 500, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums", padding: "4px 10px", borderRadius: 999,
                background: p.overdue ? "#FCEDEB" : hot ? "#E7F0F9" : "#F2F4F7", color: p.overdue ? "#B4372D" : hot ? "#27272A" : "#6B6B76" }}>
                {p.overdue ? "Late · " : "Due "}{p.due === "Today" ? "today" : p.due}
              </span>
            </div>
            <div style={{ marginLeft: "auto" }}>
              <PendingRow p={p} onDone={onRefresh} />
            </div>
          </div>
        );
      })}
      {rows !== null && rows.length > QUEUE_SHOWN && (
        <Link to="/approvals" data-testid="queue-see-all"
          className="flex items-center justify-center hover:bg-[#F7F8FA]"
          style={{ gap: 6, marginTop: "auto", padding: "13px 20px", borderTop: "1px solid #EEF0F4", fontSize: 13.5, fontWeight: 500, color: "#0F0F12", textDecoration: "none" }}>
          See all {rows.length} waiting on you <ChevronRight size={14} strokeWidth={1.8} />
        </Link>
      )}
    </section>
  );
}

/** How many queue rows the dashboard shows before "See all". */
const QUEUE_SHOWN = 4;

// ---------------------------------------------------------------------
// The redesign's figures: what is coming, how the queue splits by
// deadline, and how promptly this person answers. Read live, like the
// rest of the dashboard.
// ---------------------------------------------------------------------
type DashInsights = {
  upNext: { id: string; sid: string | null; what: string; who: string | null }[];
  total: number;
  buckets: { late: number; today: number; week: number; later: number };
  nextDl: number | null;
  esc: number;
  onTime: number | null;
  decided: number;
  mine: number | null;
  team: number | null;
  coming: { value: number; pts: number[] };
  progress: { value: number; pts: number[] };
  missed: { value: number; pts: number[] };
  approved: { value: number; pts: number[] };
};

type StepRow = {
  id?: string; status?: string; deadline_at?: string | null; created_at?: string | null; acted_at?: string | null;
  escalate_days?: number | null; subject_id: string | null; subject_type: string | null; submission_id: string | null;
};

function useDashInsights(employeeId: string) {
  const [ins, setIns] = useState<DashInsights | null>(null);

  useEffect(() => {
    if (!employeeId) return;
    let cancel = false;
    (async () => {
      const now = Date.now(), D = 864e5, W = 7 * D, since = now - 90 * D;
      const [a, b, c, d, f] = await Promise.all([
        // On me now.
        approvalSteps().select("id, deadline_at, created_at, escalate_days")
          .eq("approver_user_id", employeeId).in("status", ["pending", "clarification"]),
        // Coming my way: a later step of mine, behind earlier approvers.
        approvalSteps().select("id, created_at, subject_id, subject_type, submission_id, deadline_at")
          .eq("approver_user_id", employeeId).eq("status", "waiting").order("created_at", { ascending: false }),
        // What I have decided.
        approvalSteps().select("status, acted_at, deadline_at, created_at")
          .eq("approver_user_id", employeeId).in("status", ["approved", "rejected", "clarification"]),
        // Everyone's decisions, for the team average.
        db.from("approval_requests").select("approver_user_id, acted_at, created_at").in("status", ["approved", "rejected"]),
        db.from("form_submissions").select("status, submitted_at").eq("submitted_by", employeeId).is("archived_at", null),
      ]);
      if (cancel) return;
      const pend = (a.data ?? []) as StepRow[], wait = (b.data ?? []) as StepRow[], mine = (c.data ?? []) as StepRow[],
        team = (d.data ?? []) as StepRow[], subs = (f.data ?? []) as { status?: string; submitted_at?: string | null }[];
      const ts = (v?: string | null) => (v ? new Date(v).getTime() : NaN);
      // Counts per week for the last eight weeks, oldest first.
      const weeks = <T,>(rows: T[], at: (q: T) => string | null | undefined, pred?: (q: T) => boolean) => {
        const o = [0, 0, 0, 0, 0, 0, 0, 0];
        rows.forEach((q) => {
          const t0 = ts(at(q));
          if (isNaN(t0) || (pred && !pred(q))) return;
          const i = Math.floor((now - t0) / W);
          if (i >= 0 && i < 8) o[7 - i]++;
        });
        return o;
      };
      const today = new Date().toDateString();
      const buckets = { late: 0, today: 0, week: 0, later: 0 };
      let nextDl: number | null = null, esc = 0;
      pend.forEach((p) => {
        const dl = ts(p.deadline_at);
        if (isNaN(dl)) { buckets.later++; return; }
        if (dl < now) {
          buckets.late++;
          if (now > dl + (p.escalate_days ?? 2) * D) esc++;
        } else if (new Date(dl).toDateString() === today) buckets.today++;
        else if (dl < now + W) buckets.week++;
        else buckets.later++;
        if (dl > now && (nextDl === null || dl < nextDl)) nextDl = dl;
      });
      const dec = mine.filter((q) => q.status !== "clarification" && ts(q.acted_at) >= since);
      const late = (q: StepRow) => !isNaN(ts(q.deadline_at)) && ts(q.acted_at) > ts(q.deadline_at);
      const withDl = dec.filter((q) => !isNaN(ts(q.deadline_at)));
      const onTime = withDl.length ? Math.round((100 * withDl.filter((q) => !late(q)).length) / withDl.length) : null;
      const avg = (rows: StepRow[]) => {
        const v = rows.map((q) => ts(q.acted_at) - ts(q.created_at)).filter((n) => !isNaN(n) && n >= 0);
        return v.length ? v.reduce((s, n) => s + n, 0) / v.length / D : null;
      };
      const teamDec = team.filter((q) => ts(q.acted_at) >= since);

      // The next three coming my way, named the way the queue names them.
      let upNext: DashInsights["upNext"] = [];
      try {
        const top = wait.slice(0, 3);
        const lab = top.length ? await labelSubjects(top) : {};
        const ids = Array.from(new Set(Object.values(lab).map((v) => v.requester).filter(Boolean) as string[]));
        const nm: Record<string, string> = {};
        if (ids.length) {
          const { data: em } = await db.from("employees").select("employee_id, name").in("employee_id", ids);
          (em ?? []).forEach((v) => { nm[v.employee_id] = v.name; });
        }
        upNext = top.map((q) => {
          const v = q.subject_id ? lab[q.subject_id] : undefined;
          return { id: q.id ?? "", sid: q.submission_id ?? null, what: v?.label ?? "A request", who: v?.requester ? (nm[v.requester] ?? v.requester) : null };
        });
      } catch { /* the list is a nicety; the figures stand without it */ }
      if (cancel) return;

      const open = subs.filter((q) => ["submitted", "in_progress", "on_hold"].includes(q.status ?? ""));
      setIns({
        upNext, total: pend.length, buckets, nextDl, esc, onTime, decided: withDl.length,
        mine: avg(dec), team: avg(teamDec),
        coming: { value: wait.length, pts: weeks(wait, (q) => q.created_at) },
        progress: { value: open.length, pts: weeks(subs, (q) => q.submitted_at) },
        missed: { value: dec.filter(late).length + buckets.late, pts: weeks(dec, (q) => q.acted_at, late) },
        approved: { value: dec.filter((q) => q.status === "approved").length, pts: weeks(dec, (q) => q.acted_at, (q) => q.status === "approved") },
      });
    })();
    return () => { cancel = true; };
  }, [employeeId]);

  return ins;
}

function dashDays(d: number | null | undefined): string {
  if (d == null) return "—";
  if (d < 1) { const h = Math.max(1, Math.round(d * 24)); return `${h} hour${h !== 1 ? "s" : ""}`; }
  return `${d.toFixed(1)} days`;
}

function dashUntil(t: number | null): string {
  if (t == null) return "None due";
  const h = Math.round((t - Date.now()) / 36e5);
  if (h < 1) return "Within the hour";
  if (h < 24) return `In ${h} hour${h !== 1 ? "s" : ""}`;
  const d = Math.round(h / 24);
  return `In ${d} day${d !== 1 ? "s" : ""}`;
}

/** How often this person answers before the deadline, with the facts around it. */
function DashOnTime({ q, grow = false }: { q: DashInsights | null; grow?: boolean }) {
  const p = q?.onTime ?? null;
  const R = 36, C = 2 * Math.PI * R;
  const fact = (k: string, v: string, tone?: string) => (
    <div className="flex flex-col" style={{ gap: 4, minWidth: 0 }}>
      <span style={{ fontSize: 12.5, color: "#7A7F8C" }}>{k}</span>
      <span style={{ fontSize: 15.5, fontWeight: 500, color: tone ?? "#0F0F12", letterSpacing: "-0.01em" }}>{v}</span>
    </div>
  );
  return (
    <section aria-labelledby="ontime-h" style={{ ...PANEL, display: "flex", flexDirection: "column", minWidth: 0, flex: grow ? 1 : undefined }}>
      <div style={HEAD}>
        <h2 id="ontime-h" style={H2}>On time</h2>
      </div>
      <div className="flex items-center flex-wrap" style={{ gap: 24, padding: "18px 20px 20px" }}>
        <div style={{ position: "relative", width: 92, height: 92, flexShrink: 0 }}>
          <svg width={92} height={92} viewBox="0 0 92 92" aria-hidden="true">
            <circle cx={46} cy={46} r={R} fill="none" stroke="#ECECEF" strokeWidth={8} />
            {p !== null && (
              <circle cx={46} cy={46} r={R} fill="none" stroke={p >= 80 ? "#1F1F22" : p >= 60 ? "#E08427" : "#C2554A"} strokeWidth={8} strokeLinecap="round"
                strokeDasharray={`${(C * p) / 100} ${C}`} transform="rotate(-90 46 46)" style={{ transition: "stroke-dasharray .6s ease" }} />
            )}
          </svg>
          <span className="flex flex-col items-center justify-center" style={{ position: "absolute", inset: 0 }}>
            {/* The % smaller and hung off the number, so the digits sit on the ring's centre rather than the digits-plus-% block. */}
            <span style={{ position: "relative", fontSize: 21, lineHeight: 1, fontWeight: 600, letterSpacing: "-0.03em", color: "#0F0F12", fontVariantNumeric: "tabular-nums", marginTop: 2 }}>
              {p === null ? "—" : p}
              {p !== null && <span style={{ position: "absolute", left: "100%", top: 1, fontSize: 12, fontWeight: 500, marginLeft: 1, color: "#3F3F46" }}>%</span>}
            </span>
            <span style={{ fontSize: 10.5, lineHeight: 1, color: "#9A9AA3", marginTop: 5 }}>on time</span>
          </span>
        </div>
        <div className="grid" style={{ flex: "1 1 220px", gridTemplateColumns: "1fr 1fr", gap: "16px 20px", minWidth: 0 }}>
          {fact("You reply in", dashDays(q?.mine))}
          {fact("Team average", dashDays(q?.team))}
          {fact("Next deadline", dashUntil(q?.nextDl ?? null))}
          {fact("Escalations", q ? (q.esc ? `${q.esc} item${q.esc !== 1 ? "s" : ""}` : "None") : "—", q?.esc ? "#B4372D" : undefined)}
        </div>
      </div>
    </section>
  );
}

/** The queue in one line: how many, and how they fall by deadline. */
function DashQueue({ q }: { q: DashInsights | null }) {
  if (!q) return null;
  const b = q.buckets;
  const chips = ([
    [b.late, "late", "#FCEDEB", "#B4372D"],
    [b.today, "due today", "#E7F0F9", "#0F0F12"],
    [b.week, "this week", "#F2F4F7", "#3F3F46"],
    [b.later, "later", "#F2F4F7", "#6B6B76"],
  ] as const).filter((c) => c[0] > 0);
  return (
    <div className="flex items-center justify-between flex-wrap" style={{ gap: 12, padding: "4px 20px 16px" }}>
      <span className="flex items-baseline" style={{ gap: 8 }}>
        <span data-queue-total style={{ fontSize: 28, lineHeight: 1, fontWeight: 500, letterSpacing: "-0.035em", color: "#0F0F12", fontVariantNumeric: "tabular-nums" }}>{q.total}</span>
        <span style={{ fontSize: 13.5, color: "#6B6B76" }}>{q.total ? "waiting on you" : "Nothing waiting on you"}</span>
      </span>
      <span className="flex items-center flex-wrap" style={{ gap: 6 }}>
        {chips.map((c) => (
          <span key={c[1]} style={{ fontSize: 12.5, fontWeight: 500, padding: "4px 10px", borderRadius: 999, background: c[2], color: c[3], fontVariantNumeric: "tabular-nums" }}>
            {c[0]} {c[1]}
          </span>
        ))}
      </span>
    </div>
  );
}

/**
 * What reaches me once the approvers before me have acted: its own card
 * under On time. An item opens its request in the panel; one with no
 * request behind it opens the Coming list.
 */
function DashUpNext({ q }: { q: DashInsights | null }) {
  const navigate = useNavigate();
  if (!q || !q.coming.value) return null;
  const go = (u: DashInsights["upNext"][number]) => {
    if (u.sid) openTask(u.sid);
    else void navigate({ to: "/approvals", search: { view: "coming" }, hash: "coming-your-way" });
  };
  return (
    <section aria-label="Up next" className="dash-upnext"
      style={{ flex: 1, padding: "16px 20px 10px", background: "#FFFFFF", borderRadius: 20, boxShadow: "0 1px 2px rgba(12,12,13,.04),0 8px 24px -12px rgba(12,12,13,.08)" }}>
      <div className="flex items-center justify-between" style={{ marginBottom: 4 }}>
        <span style={{ fontSize: 12.5, color: "#7A7F8C" }}>Up next · {q.coming.value} after earlier approvers</span>
        <Link to="/approvals" search={{ view: "coming" }} hash="coming-your-way" className="hover:underline" style={MORE}>See all <ChevronRight size={12} strokeWidth={1.6} /></Link>
      </div>
      {q.upNext.map((u) => (
        <div key={u.id} className="flex items-center cu-click" role="link" tabIndex={0}
          onClick={() => go(u)} onKeyDown={(e) => { if (e.key === "Enter") go(u); }}
          style={{ gap: 10, padding: "9px 8px", margin: "0 -8px", borderRadius: 8 }}>
          <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#B9D0EA", flexShrink: 0 }} />
          <span className="truncate" style={{ fontSize: 13.5, color: "#0F0F12", flex: "0 1 auto" }}>{u.what}</span>
          {u.who && <span className="truncate" style={{ fontSize: 12.5, color: "#9A9AA3" }}>· {u.who}</span>}
        </div>
      ))}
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
  const ins = useDashInsights(currentUser.employee_id);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  return (
    <div className="flex flex-col" style={{ padding: "18px 28px 40px", gap: 16, maxWidth: 1480, margin: "0 auto" }}>
      <div className="flex flex-col" style={{ gap: 3, padding: "4px 2px 6px" }}>
        <h1 style={{ margin: 0, fontSize: 15, fontWeight: 500, color: "#0F0F12", letterSpacing: "-0.01em" }}>
          {greeting}, {firstName}
        </h1>
        <p style={{ margin: 0, fontSize: 13.5, color: "#6B6B76" }}>
          {loading ? (
            <span className="inline-block rounded animate-pulse" style={{ width: 280, height: 14, background: "#F2F4F7" }} />
          ) : (
            <>
              You have{" "}
              <span style={{ color: "#0F0F12" }}>{liveStats.pending} pending approval{liveStats.pending !== 1 ? "s" : ""}</span>{" "}
              and <span style={{ color: "#0F0F12" }}>{liveStats.active} active submission{liveStats.active !== 1 ? "s" : ""}</span>.
            </>
          )}
        </p>
      </div>

      <section aria-label="Summary" className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
        <DashMini label="Coming your way" value={ins?.coming.value ?? 0} sub="After earlier approvers" loading={ins === null}
          link={(p) => <Link to="/approvals" search={{ view: "coming" }} hash="coming-your-way" {...p} />} />
        <DashMini label="In progress" value={ins?.progress.value ?? 0} sub="Your open requests" loading={ins === null}
          link={(p) => <Link to="/submissions" search={{ status: "open" }} {...p} />} />
        <DashMini label="Missed deadline" value={ins?.missed.value ?? 0} sub="Last 90 days" loading={ins === null}
          link={(p) => <Link to="/approvals/history" search={{ filter: "late", days: 90 }} {...p} />} />
        <DashMini label="Approved" value={ins?.approved.value ?? 0} sub="By you · last 90 days" loading={ins === null}
          link={(p) => <Link to="/approvals/history" search={{ filter: "approved", days: 90 }} {...p} />} />
      </section>

      <div className="flex flex-wrap items-stretch" style={{ gap: 16 }}>
        <PendingApprovals
          pendingCount={liveStats?.pending ?? 0}
          rows={pendingForMe}
          onRefresh={reloadPending}
          ins={ins}
        />
        {/* As tall as the queue (which shows at most four, so the row cannot
            run long): the last card fills what is left, so there is no gap under it. */}
        <div className="flex flex-col" style={{ flex: "1 1 340px", minWidth: 0, gap: 16 }}>
          <DashOnTime q={ins} grow={!!ins && !ins.coming.value} />
          <DashUpNext q={ins} />
        </div>
      </div>

      <div className="flex">
        <RecentTable rows={recents} />
      </div>
    </div>
  );
}
