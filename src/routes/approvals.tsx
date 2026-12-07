import { approvalSteps } from "@/lib/steps";
import { createFileRoute, Link, Outlet, useMatchRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, useCallback } from "react";
import { ChevronRight, CornerUpRight, Inbox, MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { db } from "@/lib/db";
import { OPEN_STATUSES, answerQuestion, askQuestion, returnToApprover } from "@/lib/chain";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { todayInOrg } from "@/lib/workdays";
import { listAttachments, type AttachmentInfo } from "@/lib/attachment-fn";
import { AttachmentLink } from "@/components/AttachmentLink";
import { formatValue } from "@/components/AnswerValue";
import { SignaturePad } from "@/components/SignaturePad";
import { ClearanceChecklist } from "@/components/ClearanceChecklist";
import { fmtDate as fmtDateLib } from "@/lib/dates";
import { AdminQueue } from "@/components/AdminQueue";
import { CARD as PANEL, PRIMARY } from "@/components/admin/kit";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { StepMenuItems, useStepActions, type StepRef } from "@/components/StepActions";
import { ApprovalsTabs, type ApprovalsView } from "@/components/ApprovalsTabs";
import { CuAvatar, CuFlag } from "@/components/cu";

export const Route = createFileRoute("/approvals")({
  // A notification that says your approval is needed can name which
  // request it means, so the queue opens on that one rather than leaving
  // somebody to find it among the others.
  // `view` picks the list: what waits on you (the default) or what is
  // coming your way behind somebody else.
  validateSearch: (search: Record<string, unknown>): { focus?: string; view?: ApprovalsView } => ({
    focus: typeof search.focus === "string" ? search.focus : undefined,
    view: search.view === "coming" || search.view === "wait" ? search.view : undefined,
  }),
  head: () => ({
    meta: [{ title: "Approvals · Admin Services Portal" }],
  }),
  component: ApprovalsPage,
});

type Row = {
  id: string;
  submission_id: string | null;
  subject_id: string | null;
  subject_type: string | null;
  step_index: number | null;
  approver_user_id: string | null;
  reassigned_from: string | null;
  status: string | null;
  deadline_at: string | null;
  acted_at: string | null;
  comment: string | null;
  require_signature?: boolean | null;
  // joined
  formName?: string;
  priority?: string | null;
  flag?: string | null;
  subjectLabel?: string;
  submittedAt?: string | null;
  raisedAt?: string | null;
  subjectRef?: string;
  submittedBy?: string | null;
  submitterName?: string;
  submitterDept?: string;
  actingFor?: string;
};

type SubVal = { field_name: string | null; value: string | null };

function fmtDate(iso?: string | null) {
  return fmtDateLib(iso);
}

// What an approver mostly does is approve or reject; the other five are
// there when needed, quieter, so seven equal buttons do not crowd a card.
const SECONDARY: React.CSSProperties = {
  padding: "6px 8px", fontSize: 12.5, color: "#4A5668", border: "1px solid transparent", background: "transparent",
};

function ApprovalsPage() {
  const matchRoute = useMatchRoute();
  const isChild =
    !!matchRoute({ to: "/approvals/history" }) ||
    !!matchRoute({ to: "/approvals/delegate" });
  if (isChild) return <Outlet />;
  return <ApprovalsInbox />;
}

function ApprovalsInbox() {
  const { currentUser } = useCurrentUser();
  const [adminCount, setAdminCount] = useState(0);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const { focus, view: viewParam } = Route.useSearch();
  const [focused, setFocused] = useState(false);
  // The view in hand when the URL does not name one: links from before
  // ?view existed set sessionStorage "cu-appr-view" or the hash
  // #coming-your-way. Read after mount, as the server has neither.
  const [localView, setLocalView] = useState<ApprovalsView | null>(null);
  useEffect(() => {
    if (viewParam) return;
    let v: string | null = null;
    try { v = sessionStorage.getItem("cu-appr-view"); sessionStorage.removeItem("cu-appr-view"); } catch { /* private mode */ }
    if (v === "coming" || window.location.hash === "#coming-your-way") setLocalView("coming");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const view: ApprovalsView = viewParam ?? localView ?? "wait";
  const [removing, setRemoving] = useState<Set<string>>(new Set());

  // Questions other approvers have asked me, waiting for an answer.
  const [questionRefs, setQuestionRefs] = useState<Record<string, string>>({});
  const [myQuestions, setMyQuestions] = useState<
    { id: string; subject_id: string; subject_type: string; asked_by: string; question: string; created_at: string }[]
  >([]);
  const [qAnswers, setQAnswers] = useState<Record<string, string>>({});
  const [upcoming, setUpcoming] = useState<{ id: string; submissionId: string | null; label: string; href: string | null }[]>([]);
  // Opened from the dashboard's "Coming your way": show that list once it is there.
  useEffect(() => {
    if (upcoming.length && typeof window !== "undefined" && window.location.hash === "#coming-your-way")
      document.getElementById("coming-your-way")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [upcoming.length]);
  const load = useCallback(async () => {
    setLoading(true);

    // The reads below go out in four rounds. Reads sent in the same tick
    // travel as one request (src/lib/db.ts), so the page costs four round
    // trips, not one per table: on a server far from its users each trip
    // is a quarter of a second, and fifteen in a row was the lag.

    // There is no scheduler behind a demo, so the screen that shows
    // overdue work is the thing that asks for the reminders. It writes at
    // most one reminder per person per day, and nothing here waits on it.
    void Promise.resolve(db.rpc("remind_overdue", {})).catch(() => {});

    // Dhaka's date, not UTC's: the database judges delegation windows on
    // the same calendar, so the queue and the check agree.
    const today = todayInOrg();

    // ---- round 1: my questions, and who has delegated to me
    const [{ data: qs }, { data: delegations }] = await Promise.all([
      db.from("approval_queries")
        .select("id, subject_id, subject_type, asked_by, question, answer, created_at")
        .eq("asked_to", currentUser.employee_id)
        .is("answer", null)
        .order("created_at"),
      // Active delegations TO the current user (with optional form scope)
      db.from("delegation_rules")
        .select("delegator_id, delegate_id, form_template_ids")
        .eq("delegate_id", currentUser.employee_id)
        .lte("start_date", today)
        .gte("end_date", today),
    ]);
    setMyQuestions((qs ?? []) as typeof myQuestions);
    // The references everyone else sees, for the requests asked about.
    const qSubs = Array.from(new Set((qs ?? []).filter((q) => q.subject_type === "form_submission").map((q) => q.subject_id as string)));

    const delegatorIds = (delegations ?? []).map((d) => d.delegator_id as string);
    // Map: delegator_id → scoped form_template_ids (null = all forms)
    const delegationScope: Record<string, string[] | null> = {};
    (delegations ?? []).forEach((d) => { delegationScope[d.delegator_id] = (d as { form_template_ids: string[] | null }).form_template_ids ?? null; });
    const approverIds = [currentUser.employee_id, ...delegatorIds];

    // ---- round 2: the queue, what is coming, and the names round 1 needs
    const none = Promise.resolve({ data: [] as any[], error: null });
    const [{ data: appr, error }, { data: ahead }, { data: refs }, { data: delEmps }] = await Promise.all([
      approvalSteps()
        // Every column but the drawn signature: it is up to 300 KB of
        // base64 a row and this screen only needs to know whether one is
        // required.
        .select("id, submission_id, notice_id, stationery_request_id, maintenance_request_id, subject_id, subject_type, approver_user_id, step_index, status, comment, acted_at, deadline_at, reassigned_from, created_at, lane, lane_step, lane_label, quorum, stage_label, require_signature, signed_at, remind_hours, warn_hours, escalate_days, escalate_levels")
        .in("approver_user_id", approverIds)
        // 'clarification' belongs here too. A step paused for clarification
        // is still assigned to you and still needs you to act — leaving it
        // out meant the only screen that could resume it never showed it,
        // and the request could never move again.
        .in("status", [...OPEN_STATUSES])
        // Soonest target first, so the queue is ordered by what is most
        // pressing rather than by insertion. This is the one thing the
        // target date actually drives — see the note in the timeline.
        .order("deadline_at"),
      // What is coming: steps waiting on me behind somebody else. The
      // "list of approvals that will be processed" — upcoming, not yet
      // actionable, so shown apart from the queue.
      approvalSteps()
        .select("id, submission_id, subject_id, subject_type, step_index, deadline_at")
        .in("approver_user_id", approverIds)
        .eq("status", "waiting")
        .order("deadline_at"),
      qSubs.length ? db.from("form_submissions").select("id, ref_number").in("id", qSubs) : none,
      delegatorIds.length ? db.from("employees").select("employee_id, name").in("employee_id", delegatorIds) : none,
    ]);
    if (qSubs.length) {
      setQuestionRefs(Object.fromEntries(((refs ?? []) as { id: string; ref_number: string | null }[]).map((r) => [r.id, r.ref_number ?? ""])));
    }
    if (error) {
      toast.error("Failed to load approvals");
      setLoading(false);
      return;
    }
    const delegatorNames: Record<string, string> = {};
    ((delEmps ?? []) as { employee_id: string; name: string }[]).forEach((e) => { delegatorNames[e.employee_id] = e.name; });

    const list = ((appr || []) as Row[]).map((r) => ({
      ...r,
      actingFor:
        r.approver_user_id !== currentUser.employee_id
          ? delegatorNames[r.approver_user_id ?? ""] ?? r.approver_user_id ?? undefined
          : undefined,
    }));

    // ---- round 3: what each step hangs off — submissions, notices,
    // stationery, maintenance, movement orders — for the queue and for
    // what is coming, together.
    // The queue is one queue. A step hangs off a submission, a notice, a
    // stationery request or a maintenance request, and each of them
    // names itself differently — so each is looked up in its own table
    // and reduced to a label and a requester.
    const aheadRows = (ahead ?? []) as { id: string; submission_id: string | null; subject_id: string | null; subject_type: string | null }[];
    const submissionIds = Array.from(new Set(list.map((r) => r.submission_id).filter(Boolean) as string[]));
    const aheadSubs = Array.from(new Set(aheadRows.map((a) => a.submission_id).filter(Boolean) as string[]));
    const allSubs = Array.from(new Set([...submissionIds, ...aheadSubs]));
    const idsOf = (t: string) =>
      Array.from(new Set([
        ...list.filter((r) => r.subject_type === t).map((r) => r.subject_id),
        ...aheadRows.filter((a) => a.subject_type === t && !a.submission_id).map((a) => a.subject_id),
      ].filter(Boolean) as string[]));
    const noticeIds = idsOf("notice");
    const stationeryIds = idsOf("stationery_request");
    const maintenanceIds = idsOf("maintenance_request");
    const moveIds = idsOf("movement_order");

    const [{ data: subs }, { data: notices }, { data: stationery }, { data: maintenance }, { data: moves }] = await Promise.all([
      allSubs.length ? db.from("form_submissions").select("id, form_template_id, submitted_at, submitted_by, ref_number, priority, flag").in("id", allSubs) : none,
      noticeIds.length ? db.from("notices").select("id, title, created_by, created_at").in("id", noticeIds) : none,
      stationeryIds.length ? db.from("stationery_requests").select("id, kind, name, requester_id, created_at").in("id", stationeryIds) : none,
      maintenanceIds.length ? db.from("maintenance_requests").select("id, ref_number, location, requester_id, created_at").in("id", maintenanceIds) : none,
      moveIds.length ? db.from("movement_orders").select("id, ref_number, item_name").in("id", moveIds) : none,
    ]);

    const subsMap: Record<
      string,
      {
        form_template_id: string | null; submitted_at: string | null; submitted_by: string | null;
        ref_number?: string | null; priority?: string | null; flag?: string | null;
      }
    > = {};
    (subs || []).forEach((s) => { subsMap[s.id] = s; });

    const subjectLabels: Record<string, string> = {};
    const subjectRequesters: Record<string, string> = {};
    // When the request itself was raised — the only thing that tells the
    // one you just fired from the ones that came with the demo.
    const subjectRaised: Record<string, string> = {};
    // What is coming names them the way it always has: "Notice · title".
    const aheadLabels: Record<string, string> = {};

    (notices ?? []).forEach((n) => {
      subjectLabels[n.id] = n.title ?? "Notice";
      aheadLabels[n.id] = `Notice · ${n.title ?? "untitled"}`;
      if (n.created_at) subjectRaised[n.id] = n.created_at;
      if (n.created_by) subjectRequesters[n.id] = n.created_by;
    });
    (stationery ?? []).forEach((r) => {
      const kind = r.kind === "business_card" ? "Business card"
        : r.kind === "stamp_seal" ? "Stamp and seal" : String(r.kind ?? "Stationery");
      subjectLabels[r.id] = r.name ? kind + " — " + r.name : kind;
      aheadLabels[r.id] = r.name ? `${kind} · ${r.name}` : kind;
      if (r.created_at) subjectRaised[r.id] = r.created_at;
      if (r.requester_id) subjectRequesters[r.id] = r.requester_id;
    });
    (maintenance ?? []).forEach((m) => {
      subjectLabels[m.id] = [m.ref_number, m.location].filter(Boolean).join(" — ") || "Maintenance";
      aheadLabels[m.id] = `Maintenance · ${[m.ref_number, m.location].filter(Boolean).join(" — ") || "request"}`;
      if (m.created_at) subjectRaised[m.id] = m.created_at;
      if (m.requester_id) subjectRequesters[m.id] = m.requester_id;
    });
    (moves ?? []).forEach((m) => {
      aheadLabels[m.id] = `Movement order · ${[m.ref_number, m.item_name].filter(Boolean).join(" — ") || "order"}`;
    });

    // ---- round 4: the forms' names and the requesters' names
    const formIds = Array.from(new Set((subs || []).map((s) => s.form_template_id).filter(Boolean) as string[]));
    const peopleIds = Array.from(new Set([
      ...(subs || []).filter((s) => submissionIds.includes(s.id)).map((s) => s.submitted_by),
      ...Object.values(subjectRequesters),
    ].filter(Boolean) as string[]));
    const [{ data: forms }, { data: emps }] = await Promise.all([
      formIds.length ? db.from("form_templates").select("id, name").in("id", formIds) : none,
      peopleIds.length ? db.from("employees").select("employee_id, name, department").in("employee_id", peopleIds) : none,
    ]);
    const formsMap: Record<string, string> = {};
    (forms || []).forEach((f) => { formsMap[f.id] = f.name; });
    const empMap: Record<string, { name: string; department: string | null }> = {};
    (emps || []).forEach((e) => { empMap[e.employee_id] = { name: e.name, department: e.department }; });

    const enriched: Row[] = list
      .filter((r) => {
        if (r.approver_user_id === currentUser.employee_id) return true;
        // Delegated row — check form scope
        const scope = r.approver_user_id ? delegationScope[r.approver_user_id] : null;
        if (!scope) return true; // null = all forms
        // A delegation scoped to particular forms does not carry a
        // notice or a maintenance request with it.
        if (r.subject_type !== "form_submission") return false;
        const sub = r.submission_id ? subsMap[r.submission_id] : undefined;
        return sub?.form_template_id ? scope.includes(sub.form_template_id) : false;
      })
      .map((r) => {
        const sub = r.submission_id ? subsMap[r.submission_id] : undefined;
        const requester = sub?.submitted_by
          ?? (r.subject_id ? subjectRequesters[r.subject_id] : undefined);
        const submitter = requester ? empMap[requester] : undefined;
        const label = sub?.form_template_id
          ? formsMap[sub.form_template_id]
          : (r.subject_id ? subjectLabels[r.subject_id] : undefined);
        return {
          ...r,
          formName: label,
          subjectLabel: label,
          submittedAt: sub?.submitted_at,
          raisedAt: sub?.submitted_at ?? (r.subject_id ? subjectRaised[r.subject_id] : undefined),
          // Two claims against one form are otherwise the same sentence
          // twice. Same reference the status screen and the bell print.
          subjectRef: r.submission_id
            ? sub?.ref_number ?? `AMS-${r.submission_id.slice(0, 8).toUpperCase()}`
            : undefined,
          priority: sub?.priority ?? null,
          flag: sub?.flag ?? null,
          submittedBy: requester,
          submitterName: submitter?.name,
          submitterDept: submitter?.department || undefined,
        };
      });

    // Grouped by the request rather than by target date. The queue is
    // one queue across four kinds of thing, and with seeded requests
    // sitting in it there was no way to find the one you just raised —
    // a date three days out told you nothing about which was which.
    // Newest first, and anything without a timestamp settles at the end.
    // Urgent first, then high — "fasten the high-priority request
    // approval process" starts with it being the first thing seen.
    const rank = (p?: string | null) => (p === "urgent" ? 0 : p === "high" ? 1 : 2);
    enriched.sort((a, b) => {
      if (rank(a.priority) !== rank(b.priority)) return rank(a.priority) - rank(b.priority);
      const at = a.raisedAt ? Date.parse(a.raisedAt) : NaN;
      const bt = b.raisedAt ? Date.parse(b.raisedAt) : NaN;
      if (Number.isNaN(at) && Number.isNaN(bt)) return 0;
      if (Number.isNaN(at)) return 1;
      if (Number.isNaN(bt)) return -1;
      if (bt !== at) return bt - at;
      // Same request, more than one step showing: keep chain order.
      return (a.step_index ?? 0) - (b.step_index ?? 0);
    });

    setRows(enriched);

    const PAGE: Record<string, string> = { movement_order: "/movement-orders" };
    setUpcoming(aheadRows.map((a) => {
      const s = a.submission_id ? subsMap[a.submission_id] : undefined;
      return {
        id: a.id,
        submissionId: a.submission_id,
        label: a.submission_id
          ? `${(s?.form_template_id && formsMap[s.form_template_id]) || "Request"} · ${s?.ref_number ?? ""}`
          : aheadLabels[a.subject_id as string] ?? "Request",
        href: a.submission_id ? null
          : a.subject_type === "notice" && a.subject_id ? `/notices/${a.subject_id}`
          : PAGE[a.subject_type as string] ?? null,
      };
    }));
    setLoading(false);
  }, [currentUser.employee_id]);

  useEffect(() => {
    load();
  }, [load]);
  // A decision taken in the request panel over this page changes the queue.
  useEffect(() => {
    const h = () => void load();
    window.addEventListener("cu-task-done", h);
    return () => window.removeEventListener("cu-task-done", h);
  }, [load]);

  const navigate = useNavigate();
  const setView = (v: ApprovalsView) => {
    setLocalView(v);
    void navigate({ to: "/approvals", search: (s) => ({ ...s, view: v === "coming" ? "coming" : undefined }), replace: true });
  };
  // A request opens on its own page: everything about it, and the same
  // decisions as here. The queue keeps the quick ones on the row.
  const openRow = (row: Row) => {
    if (row.submission_id) void navigate({ to: "/status/$submissionId", params: { submissionId: row.submission_id } });
    else if (row.subject_type === "notice" && row.subject_id) void navigate({ to: "/notices/$noticeId", params: { noticeId: row.subject_id } });
    else if (row.subject_type === "movement_order") void navigate({ to: "/movement-orders" });
  };

  // The request a notification named, brought into view and marked, once.
  const [highlight, setHighlight] = useState<string | null>(null);
  useEffect(() => {
    if (!focus || focused || rows.length === 0) return;
    const row = rows.find((r) => r.subject_id === focus || r.id === focus);
    setFocused(true);
    if (!row) {
      // It was theirs a moment ago and is not now — forwarded, withdrawn,
      // or already dealt with from another screen.
      toast.info("That request is no longer waiting on you.");
      return;
    }
    setHighlight(row.id);
    requestAnimationFrame(() => {
      document.getElementById(`approval-${row.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    window.setTimeout(() => setHighlight(null), 2400);
  }, [focus, focused, rows]);

  const fadeAndRemove = (id: string) => {
    setRemoving((s) => new Set(s).add(id));
    setTimeout(() => {
      setRows((r) => r.filter((x) => x.id !== id));
      setRemoving((s) => {
        const n = new Set(s);
        n.delete(id);
        return n;
      });
    }, 320);
  };

  const stepOf = (r: Row): StepRef => ({
    id: r.id, submission_id: r.submission_id, subject_id: r.subject_id, subject_type: r.subject_type,
    approver_user_id: r.approver_user_id, require_signature: r.require_signature,
    label: r.subjectLabel ?? r.formName,
  });
  const actions = useStepActions({
    // Gone from this queue, or (asked, resumed) still here and changed.
    onDone: (step, outcome) => (outcome === "asked" || outcome === "resumed" ? void load() : fadeAndRemove(step.id)),
    // The checklist is on the request's page.
    onChecklistOpen: (step) => { if (step.submission_id) void navigate({ to: "/status/$submissionId", params: { submissionId: step.submission_id }, hash: "request-checklist" }); },
  });
  const nameFor = actions.nameFor;

  const answerMine = async (id: string) => {
    const text = (qAnswers[id] ?? "").trim();
    if (!text) {
      toast.error("Write an answer first");
      return;
    }
    const { error } = await answerQuestion(id, text, currentUser.employee_id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Answered");
    setMyQuestions((qs) => qs.filter((q) => q.id !== id));
  };

  // What is due soon, for the line under the heading.
  const dayOf = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" }) : null);
  const todayDhaka = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });
  const tomorrowDhaka = new Date(Date.now() + 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });
  const overdueN = rows.filter((r) => r.status !== "clarification" && r.deadline_at && new Date(r.deadline_at).getTime() < Date.now()).length;
  const soonN = rows.filter((r) => r.status !== "clarification" && r.deadline_at && new Date(r.deadline_at).getTime() >= Date.now()
    && [todayDhaka, tomorrowDhaka].includes(dayOf(r.deadline_at) ?? "")).length;
  const chipBtn: React.CSSProperties = { height: 34, padding: "0 14px", borderRadius: 8, fontSize: 13.5, display: "inline-flex", alignItems: "center", justifyContent: "center", whiteSpace: "nowrap" };

  return (
    <div className="mx-auto flex flex-col" style={{ padding: "18px 28px 40px", gap: 16, maxWidth: 1480 }}>
      <div className="flex items-end justify-between flex-wrap" style={{ gap: 12, padding: "4px 2px 0" }}>
        <div className="flex flex-col" style={{ gap: 3, flex: "1 1 520px" }}>
          <div className="flex items-center" style={{ gap: 8 }}>
            <h1 style={{ margin: 0, fontSize: 15, fontWeight: 500, color: "#0F0F12", letterSpacing: "-0.01em" }}>Approvals</h1>
          </div>
          <p style={{ margin: 0, fontSize: 13.5, color: "#6B6B76" }}>Decide what is waiting on you, and look back at what you have decided.</p>
          {/* Waiting on you and Coming your way are views of this page, each
              with its count; History is its own route, since the sidebar has
              one Approvals entry. */}
          <ApprovalsTabs active="inbox" count={loading ? null : rows.length} coming={loading ? null : upcoming.length} view={view} setView={setView} />
        </div>
        {!loading && (overdueN > 0 || soonN > 0) && (
          <span className="flex items-center" style={{ gap: 12, fontSize: 12.5 }}>
            {overdueN > 0 && <span className="flex items-center" style={{ gap: 6, color: "#B4372D" }}><span style={{ width: 6, height: 6, borderRadius: "50%", background: "#D2553F" }} />{overdueN} overdue</span>}
            {soonN > 0 && <span className="flex items-center" style={{ gap: 6, color: "#844506" }}><span style={{ width: 6, height: 6, borderRadius: "50%", background: "#E08224" }} />{soonN} due by tomorrow</span>}
          </span>
        )}
      </div>

      {view === "wait" && <AdminQueue employeeId={currentUser.employee_id} onCount={setAdminCount} />}

      {view === "wait" && myQuestions.length > 0 && (
        <section style={{ ...PANEL, overflow: "hidden" }} data-testid="approver-questions">
          <div style={{ padding: "14px 18px", borderBottom: "1px solid #EEF0F4" }}>
            <h2 style={{ margin: 0, fontSize: 14.5, fontWeight: 500, color: "#0F0F12" }}>Questions for you from other approvers</h2>
          </div>
          <div className="flex flex-col">
            {myQuestions.map((q, qi) => (
              <div key={q.id} style={{ padding: "14px 18px", borderTop: qi ? "1px solid #F2F4F7" : undefined }}>
                <div style={{ fontSize: 12.5, color: "#6B6B76" }}>
                  {nameFor(q.asked_by)} asked about{" "}
                  {q.subject_type === "form_submission" ? (
                    <Link to="/status/$submissionId" params={{ submissionId: q.subject_id }} style={{ color: "#3F3F46" }}>
                      {questionRefs[q.subject_id] || `AMS-${q.subject_id.slice(0, 8).toUpperCase()}`}
                    </Link>
                  ) : (
                    <span>AMS-{q.subject_id.slice(0, 8).toUpperCase()}</span>
                  )}
                </div>
                <div style={{ fontSize: 13.5, color: "#0F0F12", margin: "4px 0 10px" }}>{q.question}</div>
                <div className="flex gap-2">
                  <input
                    value={qAnswers[q.id] ?? ""}
                    onChange={(e) => setQAnswers((a) => ({ ...a, [q.id]: e.target.value }))}
                    placeholder="Your answer"
                    className="flex-1"
                    style={{ height: 34, padding: "0 11px", fontSize: 13.5, border: "1px solid #EAEAEC", borderRadius: 8, background: "#fff" }}
                  />
                  <button onClick={() => answerMine(q.id)} style={{ ...chipBtn, border: 0, background: PRIMARY, color: "#FFFFFF", fontWeight: 500 }}>
                    Answer
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {loading ? (
        <div style={{ fontSize: 13.5, color: "#6B6B76" }}>Loading…</div>
      ) : view === "wait" ? (
        rows.length === 0 ? (
          adminCount > 0 ? null : <EmptyState />
        ) : (
          <CuApprList rows={rows} leaving={removing} highlight={highlight} actions={actions} stepOf={stepOf} openRow={openRow} />
        )
      ) : upcoming.length === 0 ? (
        <div className="cu-empty">Nothing is coming your way yet.</div>
      ) : (
        <section id="coming-your-way" style={{ ...PANEL, overflow: "hidden", scrollMarginTop: 16 }} data-testid="coming-your-way">
          <div className="flex items-center justify-between" style={{ gap: 12, padding: "14px 20px", borderBottom: "1px solid #EEF0F4" }}>
            <h2 style={{ margin: 0, fontSize: 14.5, fontWeight: 500, color: "#0F0F12" }}>Coming your way</h2>
          </div>
          {upcoming.map((u, ui) => {
            const [kind, ...rest] = u.label.split(" · ");
            const what = rest.join(" · ");
            // A grey ring: not yours yet, somebody before you still deciding.
            const face = (
              <>
                <span className="cu-ring" style={{ borderColor: "#C4C7CE" }} aria-hidden="true" />
                <span style={{ fontSize: 13.5, fontWeight: 500, color: "#0F0F12" }}>{what || kind}</span>
                {what && <span style={{ fontSize: 12.5, color: "#6B6B76" }}>{kind}</span>}
                <ChevronRight size={14} strokeWidth={1.6} style={{ color: "#B9B9C0", marginLeft: "auto" }} />
              </>
            );
            const rowStyle: React.CSSProperties = { display: "flex", alignItems: "center", gap: 10, padding: "12px 20px", borderTop: ui ? "1px solid #F2F4F7" : undefined, textDecoration: "none" };
            return u.submissionId ? (
              <Link key={u.id} to="/status/$submissionId" params={{ submissionId: u.submissionId }} className="hover:bg-[#F7F8FA]" style={rowStyle}>{face}</Link>
            ) : u.href ? (
              <a key={u.id} href={u.href} className="hover:bg-[#F7F8FA]" style={rowStyle}>{face}</a>
            ) : (
              <div key={u.id} style={rowStyle}>{face}</div>
            );
          })}
        </section>
      )}

      {actions.dialogs}
    </div>
  );
}

// The queue as a ClickUp-style list: one row a step, its state as a ring and
// a pill (overdue, due soon, waiting, on hold), the quick decisions on the
// row. Clicking a row opens the request (through its link, so the request
// panel can take it); the rest of the decisions are under "Other actions".
const STATES = [
  ["over", "Overdue", "hsl(4 74% 52%)"],
  ["soon", "Due soon", "hsl(24 92% 52%)"],
  ["wait", "Waiting on you", "hsl(214 78% 52%)"],
  ["hold", "On hold", "hsl(38 92% 48%)"],
] as const;
type StateKey = (typeof STATES)[number][0];

function CuApprList({ rows, leaving, highlight, actions, stepOf, openRow }: {
  rows: Row[];
  leaving: Set<string>;
  highlight: string | null;
  actions: ReturnType<typeof useStepActions>;
  stepOf: (r: Row) => StepRef;
  openRow: (r: Row) => void;
}) {
  const now = Date.now();
  const day = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" }) : null);
  const today = day(new Date(now).toISOString());
  const tomorrow = day(new Date(now + 86_400_000).toISOString());
  const stateOf = (r: Row): StateKey =>
    r.status === "clarification" ? "hold"
      : r.deadline_at && new Date(r.deadline_at).getTime() < now ? "over"
      : r.deadline_at && [today, tomorrow].includes(day(r.deadline_at)) ? "soon"
      : "wait";

  const row = (r: Row) => {
    const gone = leaving.has(r.id);
    const who = r.submitterName || r.submittedBy || "—";
    const k = stateOf(r);
    const [, label, colour] = STATES.find((s) => s[0] === k)!;
    const due = day(r.deadline_at);
    // Said in words under the date, as the old deadline chip did.
    const dueWord = k === "over" ? "Overdue" : k === "soon" ? (due === today ? "Due today" : "Due tomorrow") : null;
    return (
      <div
        key={r.id}
        id={`approval-${r.id}`}
        className="cu-list-row cu-list-item"
        onClick={(ev) => {
          if ((ev.target as HTMLElement).closest("button,a,[role=menuitem]")) return;
          const a = ev.currentTarget.querySelector<HTMLAnchorElement>('a[href*="/status/"]');
          if (a) a.click();
          else openRow(r);
        }}
        style={{ opacity: gone ? 0 : 1, transform: gone ? "translateY(-6px)" : "none", background: highlight === r.id ? "#EEF4FB" : undefined }}
      >
        <span className="cu-list-name">
          <span className="cu-ring" style={{ borderColor: colour }} title={label} />
          <span className="cu-list-tt">
            {r.submission_id ? (
              <Link to="/status/$submissionId" params={{ submissionId: r.submission_id }} className="cu-list-title">{r.formName || "Submission"}</Link>
            ) : (
              <span className="cu-list-title">{r.formName || "Submission"}</span>
            )}
            {r.subjectRef && <span className="cu-list-ref">{r.subjectRef}</span>}
            {/* Came by forwarding: why, if they said. */}
            {r.reassigned_from && r.reassigned_from !== r.approver_user_id && r.comment && (
              <span className="cu-sub truncate" title={r.comment}>“{r.comment}”</span>
            )}
          </span>
          {r.flag && <span className="cu-tag">{r.flag}</span>}
          {r.status === "clarification" && <span className="cu-tag">Awaiting clarification</span>}
          {r.require_signature && <span className="cu-tag">Signature required</span>}
          {r.actingFor && <span className="cu-tag">Acting for {r.actingFor}</span>}
          {r.reassigned_from && r.reassigned_from !== r.approver_user_id && (
            <span className="cu-tag" data-testid="forwarded-from">
              <CornerUpRight size={12} strokeWidth={1.7} /> Forwarded from {actions.nameFor(r.reassigned_from)}
            </span>
          )}
        </span>
        <span className="cu-list-who">
          <CuAvatar name={who} size={24} />
          <span className="min-w-0 flex flex-col">
            <span className="truncate">{who}</span>
            {r.submitterDept && <span className="cu-sub truncate">{r.submitterDept}</span>}
          </span>
        </span>
        <span className="cu-list-dim">{r.submittedAt ? fmtDate(r.submittedAt) : "—"}</span>
        <span className="cu-list-dim flex flex-col"
          style={{ color: k === "over" ? "hsl(4 70% 46%)" : k === "soon" ? "hsl(24 85% 42%)" : undefined, fontWeight: k === "over" || k === "soon" ? 500 : undefined }}>
          <span>{r.deadline_at ? fmtDate(r.deadline_at) : "—"}</span>
          {dueWord && <span style={{ fontSize: 12, fontWeight: 400 }}>{dueWord}</span>}
        </span>
        <span><CuFlag p={r.priority || "normal"} /></span>
        <span><span className="cu-pill" style={{ background: colour }}>{label}</span></span>
        <span className="row-actions cu-list-acts" onClick={(ev) => ev.stopPropagation()}>
          {r.status === "clarification" ? (
            <button type="button" onClick={() => void actions.resume(stepOf(r))} className="primary-action cu-btn cu-btn-dark">Resume</button>
          ) : (
            <>
              <button type="button" onClick={() => void actions.open("reject", stepOf(r))} className="cu-btn cu-btn-reject">Reject</button>
              <button
                type="button"
                onClick={() => void actions.approve(stepOf(r))}
                disabled={!!actions.approving}
                aria-busy={actions.approving === r.id}
                className="primary-action cu-btn cu-btn-dark"
                style={{ opacity: actions.approving && actions.approving !== r.id ? 0.6 : 1, cursor: actions.approving ? "default" : "pointer" }}
              >
                {actions.approving === r.id ? "Approving…" : "Approve"}
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" aria-label="Other actions" title="Clarify, forward, add a reviewer, return or ask" className="cu-btn cu-btn-icon">
                    <MoreHorizontal size={15} strokeWidth={1.8} />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <StepMenuItems step={stepOf(r)} open={actions.open} />
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </span>
      </div>
    );
  };

  return (
    <section className="cu-list" data-testid="approval-list">
      <div className="cu-list-row cu-list-head">
        <span>Name</span>
        <span>Requested by</span>
        <span>Submitted</span>
        <span>Due date</span>
        <span>Priority</span>
        <span>Status</span>
        <span />
      </div>
      {/* One group, in the queue's own order (urgent first, then newest). */}
      <div className="cu-list-group">{rows.map(row)}</div>
    </section>
  );
}

function EmptyState() {
  return (
    <div
      className="flex flex-col items-center justify-center text-center"
      style={{ padding: "80px 20px" }}
    >
      <div
        className="inline-flex items-center justify-center rounded-full"
        style={{
          width: 72,
          height: 72,
          background: "#F7F8FA",
          border: "1px solid #EAEAEC",
          color: "#9A9AA3",
          marginBottom: 16,
        }}
      >
        <Inbox size={32} />
      </div>
      <div style={{ fontSize: 14.5, fontWeight: 500, color: "#0F0F12" }}>
        No pending approvals
      </div>
      <div style={{ fontSize: 13.5, color: "#6B6B76", marginTop: 4 }}>
        You're all caught up.
      </div>
    </div>
  );
}
