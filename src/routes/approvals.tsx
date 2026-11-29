import { createFileRoute, Link, Outlet, useMatchRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, useCallback } from "react";
import { CalendarDays, ChevronRight, CornerUpRight, Inbox, MoreHorizontal } from "lucide-react";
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

export const Route = createFileRoute("/approvals")({
  // A notification that says your approval is needed can name which
  // request it means, so the queue opens on that one rather than leaving
  // somebody to find it among the others.
  validateSearch: (search: Record<string, unknown>): { focus?: string } => ({
    focus: typeof search.focus === "string" ? search.focus : undefined,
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
  const { focus } = Route.useSearch();
  const [focused, setFocused] = useState(false);
  const [removing, setRemoving] = useState<Set<string>>(new Set());

  // Questions other approvers have asked me, waiting for an answer.
  const [questionRefs, setQuestionRefs] = useState<Record<string, string>>({});
  const [myQuestions, setMyQuestions] = useState<
    { id: string; subject_id: string; subject_type: string; asked_by: string; question: string; created_at: string }[]
  >([]);
  const [qAnswers, setQAnswers] = useState<Record<string, string>>({});
  const [upcoming, setUpcoming] = useState<{ id: string; submissionId: string | null; label: string; href: string | null }[]>([]);
  const load = useCallback(async () => {
    setLoading(true);

    // There is no scheduler behind a demo, so the screen that shows
    // overdue work is the thing that asks for the reminders. In a real
    // deployment this would be a timer, not a page load — the function
    // itself only writes one reminder per person per day, so calling it
    // on every visit is harmless.
    await db.rpc("remind_overdue", {});

    const { data: qs } = await db
      .from("approval_queries")
      .select("id, subject_id, subject_type, asked_by, question, answer, created_at")
      .eq("asked_to", currentUser.employee_id)
      .is("answer", null)
      .order("created_at");
    setMyQuestions((qs ?? []) as typeof myQuestions);
    // The references everyone else sees, for the requests asked about.
    const qSubs = Array.from(new Set((qs ?? []).filter((q) => q.subject_type === "form_submission").map((q) => q.subject_id as string)));
    if (qSubs.length) {
      const { data: refs } = await db.from("form_submissions").select("id, ref_number").in("id", qSubs);
      setQuestionRefs(Object.fromEntries(((refs ?? []) as { id: string; ref_number: string | null }[]).map((r) => [r.id, r.ref_number ?? ""])));
    }

    // Dhaka's date, not UTC's: the database judges delegation windows on
    // the same calendar, so the queue and the check agree.
    const today = todayInOrg();

    // Load active delegations TO the current user (with optional form scope)
    const { data: delegations } = await db
      .from("delegation_rules")
      .select("delegator_id, delegate_id, form_template_ids")
      .eq("delegate_id", currentUser.employee_id)
      .lte("start_date", today)
      .gte("end_date", today);

    const delegatorIds = (delegations ?? []).map((d) => d.delegator_id);

    // Map: delegator_id → scoped form_template_ids (null = all forms)
    const delegationScope: Record<string, string[] | null> = {};
    (delegations ?? []).forEach((d) => { delegationScope[d.delegator_id] = (d as { form_template_ids: string[] | null }).form_template_ids ?? null; });

    let delegatorNames: Record<string, string> = {};
    if (delegatorIds.length > 0) {
      const { data: delEmps } = await db
        .from("employees")
        .select("employee_id, name")
        .in("employee_id", delegatorIds);
      (delEmps ?? []).forEach((e) => { delegatorNames[e.employee_id] = e.name; });
    }

    const approverIds = [currentUser.employee_id, ...delegatorIds];

    const { data: appr, error } = await db
      .from("approval_requests")
      .select("*")
      .in("approver_user_id", approverIds)
      // 'clarification' belongs here too. A step paused for clarification
      // is still assigned to you and still needs you to act — leaving it
      // out meant the only screen that could resume it never showed it,
      // and the request could never move again.
      .in("status", [...OPEN_STATUSES])
      // Soonest target first, so the queue is ordered by what is most
      // pressing rather than by insertion. This is the one thing the
      // target date actually drives — see the note in the timeline.
      .order("deadline_at");
    if (error) {
      toast.error("Failed to load approvals");
      setLoading(false);
      return;
    }
    const list = ((appr || []) as Row[]).map((r) => ({
      ...r,
      actingFor:
        r.approver_user_id !== currentUser.employee_id
          ? delegatorNames[r.approver_user_id ?? ""] ?? r.approver_user_id ?? undefined
          : undefined,
    }));

    const submissionIds = Array.from(
      new Set(list.map((r) => r.submission_id).filter(Boolean) as string[]),
    );
    let subsMap: Record<
      string,
      {
        form_template_id: string | null; submitted_at: string | null; submitted_by: string | null;
        ref_number?: string | null; priority?: string | null; flag?: string | null;
      }
    > = {};
    let formsMap: Record<string, string> = {};
    let empMap: Record<string, { name: string; department: string | null }> = {};

    if (submissionIds.length) {
      const { data: subs } = await db
        .from("form_submissions")
        .select("id, form_template_id, submitted_at, submitted_by, ref_number, priority, flag")
        .in("id", submissionIds);
      (subs || []).forEach((s) => {
        subsMap[s.id] = s;
      });
      const formIds = Array.from(
        new Set((subs || []).map((s) => s.form_template_id).filter(Boolean) as string[]),
      );
      const submitterIds = Array.from(
        new Set((subs || []).map((s) => s.submitted_by).filter(Boolean) as string[]),
      );
      if (formIds.length) {
        const { data: forms } = await db
          .from("form_templates")
          .select("id, name")
          .in("id", formIds);
        (forms || []).forEach((f) => {
          formsMap[f.id] = f.name;
        });
      }
      if (submitterIds.length) {
        const { data: emps } = await db
          .from("employees")
          .select("employee_id, name, department")
          .in("employee_id", submitterIds);
        (emps || []).forEach((e) => {
          empMap[e.employee_id] = { name: e.name, department: e.department };
        });
      }
    }

    // The queue is one queue. A step hangs off a submission, a notice, a
    // stationery request or a maintenance request, and each of them
    // names itself differently — so each is looked up in its own table
    // and reduced to a label and a requester.
    const subjectLabels: Record<string, string> = {};
    const subjectRequesters: Record<string, string> = {};
    // When the request itself was raised — the only thing that tells the
    // one you just fired from the ones that came with the demo.
    const subjectRaised: Record<string, string> = {};

    const idsOf = (t: string) =>
      Array.from(new Set(
        list.filter((r) => r.subject_type === t)
            .map((r) => r.subject_id)
            .filter(Boolean) as string[]));

    const noticeIds = idsOf("notice");
    if (noticeIds.length) {
      const { data } = await db
        .from("notices").select("id, title, created_by, created_at").in("id", noticeIds);
      (data ?? []).forEach((n) => {
        subjectLabels[n.id] = n.title ?? "Notice";
        if (n.created_at) subjectRaised[n.id] = n.created_at;
        if (n.created_by) subjectRequesters[n.id] = n.created_by;
      });
    }

    const stationeryIds = idsOf("stationery_request");
    if (stationeryIds.length) {
      const { data } = await db
        .from("stationery_requests").select("id, kind, name, requester_id, created_at").in("id", stationeryIds);
      (data ?? []).forEach((r) => {
        const kind = r.kind === "business_card" ? "Business card"
          : r.kind === "stamp_seal" ? "Stamp and seal" : String(r.kind ?? "Stationery");
        subjectLabels[r.id] = r.name ? kind + " — " + r.name : kind;
        if (r.created_at) subjectRaised[r.id] = r.created_at;
        if (r.requester_id) subjectRequesters[r.id] = r.requester_id;
      });
    }

    const maintenanceIds = idsOf("maintenance_request");
    if (maintenanceIds.length) {
      const { data } = await db
        .from("maintenance_requests").select("id, ref_number, location, requester_id, created_at").in("id", maintenanceIds);
      (data ?? []).forEach((m) => {
        subjectLabels[m.id] = [m.ref_number, m.location].filter(Boolean).join(" — ") || "Maintenance";
        if (m.created_at) subjectRaised[m.id] = m.created_at;
        if (m.requester_id) subjectRequesters[m.id] = m.requester_id;
      });
    }

    const extraRequesters = Array.from(new Set(Object.values(subjectRequesters)))
      .filter((id) => !(id in empMap));
    if (extraRequesters.length) {
      const { data } = await db
        .from("employees").select("employee_id, name, department").in("employee_id", extraRequesters);
      (data ?? []).forEach((e) => {
        empMap[e.employee_id] = { name: e.name, department: e.department };
      });
    }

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

    // What is coming: steps waiting on me behind somebody else. The
    // "list of approvals that will be processed" — upcoming, not yet
    // actionable, so shown apart from the queue.
    const { data: ahead } = await db
      .from("approval_requests")
      .select("id, submission_id, subject_id, subject_type, step_index, deadline_at")
      .in("approver_user_id", approverIds)
      .eq("status", "waiting")
      .order("deadline_at");
    const aheadSubs = Array.from(new Set((ahead ?? []).map((a) => a.submission_id).filter(Boolean) as string[]));
    const aheadInfo: Record<string, { ref: string | null; form: string | null }> = {};
    if (aheadSubs.length) {
      const { data: s2 } = await db.from("form_submissions").select("id, ref_number, form_template_id").in("id", aheadSubs);
      const tpl = Array.from(new Set((s2 ?? []).map((x) => x.form_template_id as string)));
      const { data: t2 } = tpl.length ? await db.from("form_templates").select("id, name").in("id", tpl) : { data: [] };
      (s2 ?? []).forEach((x) => {
        aheadInfo[x.id] = { ref: x.ref_number, form: (t2 ?? []).find((t) => t.id === x.form_template_id)?.name ?? null };
      });
    }
    // Notices, stationery, maintenance and movement orders coming my way
    // are named the way the queue names them; it only looked up its own.
    const aheadOf = (t: string) => Array.from(new Set((ahead ?? [])
      .filter((a) => a.subject_type === t && !a.submission_id && a.subject_id && !subjectLabels[a.subject_id as string])
      .map((a) => a.subject_id as string)));
    const [aNotices, aStationery, aMaintenance, aMoves] = await Promise.all([
      aheadOf("notice").length ? db.from("notices").select("id, title").in("id", aheadOf("notice")) : Promise.resolve({ data: [] }),
      aheadOf("stationery_request").length ? db.from("stationery_requests").select("id, kind, name").in("id", aheadOf("stationery_request")) : Promise.resolve({ data: [] }),
      aheadOf("maintenance_request").length ? db.from("maintenance_requests").select("id, ref_number, location").in("id", aheadOf("maintenance_request")) : Promise.resolve({ data: [] }),
      aheadOf("movement_order").length ? db.from("movement_orders").select("id, ref_number, item_name").in("id", aheadOf("movement_order")) : Promise.resolve({ data: [] }),
    ]);
    ((aNotices.data ?? []) as { id: string; title: string | null }[]).forEach((n) => { subjectLabels[n.id] = `Notice · ${n.title ?? "untitled"}`; });
    ((aStationery.data ?? []) as { id: string; kind: string | null; name: string | null }[]).forEach((r) => {
      const kind = r.kind === "business_card" ? "Business card" : r.kind === "stamp_seal" ? "Stamp and seal" : "Stationery";
      subjectLabels[r.id] = r.name ? `${kind} · ${r.name}` : kind;
    });
    ((aMaintenance.data ?? []) as { id: string; ref_number: string | null; location: string | null }[]).forEach((m) => {
      subjectLabels[m.id] = `Maintenance · ${[m.ref_number, m.location].filter(Boolean).join(" — ") || "request"}`;
    });
    ((aMoves.data ?? []) as { id: string; ref_number: string | null; item_name: string | null }[]).forEach((m) => {
      subjectLabels[m.id] = `Movement order · ${[m.ref_number, m.item_name].filter(Boolean).join(" — ") || "order"}`;
    });
    const PAGE: Record<string, string> = { movement_order: "/movement-orders" };
    setUpcoming((ahead ?? []).map((a) => ({
      id: a.id as string,
      submissionId: a.submission_id as string | null,
      label: a.submission_id
        ? `${aheadInfo[a.submission_id]?.form ?? "Request"} · ${aheadInfo[a.submission_id]?.ref ?? ""}`
        : subjectLabels[a.subject_id as string] ?? "Request",
      href: a.submission_id ? null
        : a.subject_type === "notice" && a.subject_id ? `/notices/${a.subject_id}`
        : PAGE[a.subject_type as string] ?? null,
    })));
    setLoading(false);
  }, [currentUser.employee_id]);

  useEffect(() => {
    load();
  }, [load]);

  const navigate = useNavigate();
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
    onChecklistOpen: (step) => { if (step.submission_id) void navigate({ to: "/status/$submissionId", params: { submissionId: step.submission_id } }); },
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
  const tag = (bg: string, fg: string): React.CSSProperties => ({ display: "inline-flex", alignItems: "center", gap: 5, height: 22, padding: "0 8px", borderRadius: 6, fontSize: 12.5, background: bg, color: fg, whiteSpace: "nowrap" });

  return (
    <div className="mx-auto flex flex-col" style={{ padding: "18px 28px 40px", gap: 16, maxWidth: 1480 }}>
      <div className="flex items-end justify-between flex-wrap" style={{ gap: 12, padding: "4px 2px 0" }}>
        <div className="flex flex-col" style={{ gap: 3 }}>
          <div className="flex items-center" style={{ gap: 8 }}>
            <h1 style={{ margin: 0, fontSize: 15, fontWeight: 500, color: "#1B2230", letterSpacing: "-0.01em" }}>Approvals</h1>
            {!loading && (
              <span style={{ fontSize: 12.5, color: "#4A5668", border: "1px solid #E3E8EF", background: "#FFFFFF", borderRadius: 6, padding: "0 7px", lineHeight: "20px" }}>
                {rows.length} pending
              </span>
            )}
          </div>
          <p style={{ margin: 0, fontSize: 13.5, color: "#5D6878" }}>Pending requests assigned to you ({currentUser.name}).</p>
        </div>
        {!loading && (overdueN > 0 || soonN > 0) && (
          <span className="flex items-center" style={{ gap: 12, fontSize: 12.5 }}>
            {overdueN > 0 && <span className="flex items-center" style={{ gap: 6, color: "#B4372D" }}><span style={{ width: 6, height: 6, borderRadius: "50%", background: "#D2553F" }} />{overdueN} overdue</span>}
            {soonN > 0 && <span className="flex items-center" style={{ gap: 6, color: "#8A5300" }}><span style={{ width: 6, height: 6, borderRadius: "50%", background: "#D99A2B" }} />{soonN} due by tomorrow</span>}
          </span>
        )}
      </div>

      <AdminQueue employeeId={currentUser.employee_id} onCount={setAdminCount} />

      {myQuestions.length > 0 && (
        <section style={{ ...PANEL, overflow: "hidden" }} data-testid="approver-questions">
          <div style={{ padding: "14px 18px", borderBottom: "1px solid #EDF1F5" }}>
            <h2 style={{ margin: 0, fontSize: 14.5, fontWeight: 500, color: "#1B2230" }}>Questions for you from other approvers</h2>
          </div>
          <div className="flex flex-col">
            {myQuestions.map((q, qi) => (
              <div key={q.id} style={{ padding: "14px 18px", borderTop: qi ? "1px solid #F0F3F7" : undefined }}>
                <div style={{ fontSize: 12.5, color: "#5D6878" }}>
                  {nameFor(q.asked_by)} asked about{" "}
                  {q.subject_type === "form_submission" ? (
                    <Link to="/status/$submissionId" params={{ submissionId: q.subject_id }} style={{ color: "#3A4FC0" }}>
                      {questionRefs[q.subject_id] || `AMS-${q.subject_id.slice(0, 8).toUpperCase()}`}
                    </Link>
                  ) : (
                    <span>AMS-{q.subject_id.slice(0, 8).toUpperCase()}</span>
                  )}
                </div>
                <div style={{ fontSize: 13.5, color: "#1B2230", margin: "4px 0 10px" }}>{q.question}</div>
                <div className="flex gap-2">
                  <input
                    value={qAnswers[q.id] ?? ""}
                    onChange={(e) => setQAnswers((a) => ({ ...a, [q.id]: e.target.value }))}
                    placeholder="Your answer"
                    className="flex-1"
                    style={{ height: 34, padding: "0 11px", fontSize: 13.5, border: "1px solid #E3E8EF", borderRadius: 8, background: "#fff" }}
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
        <div style={{ fontSize: 13.5, color: "#5D6878" }}>Loading…</div>
      ) : rows.length === 0 ? (
        adminCount > 0 ? null : <EmptyState />
      ) : (
        <section style={{ ...PANEL, overflow: "hidden" }} data-testid="approval-list">
          {rows.map((r, ri) => {
            const isOverdue = r.deadline_at && new Date(r.deadline_at).getTime() < Date.now();
            const due = dayOf(r.deadline_at);
            const soon = !isOverdue && (due === todayDhaka || due === tomorrowDhaka);
            const isRemoving = removing.has(r.id);
            const who = r.submitterName || r.submittedBy || "—";
            const initials = who.split(/\s+/).map((x) => x[0]).filter(Boolean).slice(0, 2).join("").toUpperCase() || "?";
            return (
              <div
                key={r.id}
                id={`approval-${r.id}`}
                style={{
                  borderTop: ri ? "1px solid #F0F3F7" : undefined,
                  transition: "opacity 320ms, transform 320ms",
                  opacity: isRemoving ? 0 : 1,
                  transform: isRemoving ? "translateY(-6px)" : "none",
                  background: highlight === r.id ? "#F3F5FE" : undefined,
                }}
              >
                <div
                  onClick={() => openRow(r)}
                  className="flex items-center flex-wrap hover:bg-[#FBFCFD] cursor-pointer"
                  style={{ gap: 14, padding: "16px 20px" }}
                >
                  <span className="hidden md:flex items-center justify-center" style={{ width: 34, height: 34, borderRadius: "50%", background: "#F0F3F7", color: "#4A5668", fontSize: 11.5, fontWeight: 500, flexShrink: 0 }}>
                    {initials}
                  </span>
                  <div style={{ minWidth: 0, flex: "1 1 320px" }}>
                    <div className="flex items-center flex-wrap" style={{ gap: 8 }}>
                      {r.submission_id ? (
                        <Link to="/status/$submissionId" params={{ submissionId: r.submission_id }} onClick={(e) => e.stopPropagation()}
                          className="hover:underline" style={{ fontSize: 14.5, fontWeight: 500, color: "#1B2230", textDecoration: "none" }}>
                          {r.formName || "Submission"}
                        </Link>
                      ) : (
                        <span style={{ fontSize: 14.5, fontWeight: 500, color: "#1B2230" }}>{r.formName || "Submission"}</span>
                      )}
                      {r.subjectRef && (
                        <span style={{ fontSize: 12.5, color: "#8A94A3", letterSpacing: "0.04em", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{r.subjectRef}</span>
                      )}
                      {r.flag && <span style={tag("#FCEFF6", "#A4245F")}>{r.flag}</span>}
                      {r.priority && r.priority !== "normal" && (
                        <span style={r.priority === "urgent" ? tag("#FCEDEB", "#B4372D") : tag("#FDF4E3", "#8A5300")}>
                          {r.priority === "urgent" ? "Urgent" : "High"}
                        </span>
                      )}
                      {r.require_signature && <span style={tag("#F0F3F7", "#4A5668")}>Signature required</span>}
                    </div>
                    <div className="flex items-center flex-wrap" style={{ gap: 8, marginTop: 3, fontSize: 13, color: "#5D6878" }}>
                      <span>
                        <span style={{ color: "#344050" }}>{who}</span>
                        {r.submitterDept && <> · {r.submitterDept}</>}
                        {r.submittedAt && <> · Submitted {fmtDate(r.submittedAt)}</>}
                      </span>
                      {r.actingFor && <span style={tag("#FDF4E3", "#8A5300")}>Acting for {r.actingFor}</span>}
                      {/* Came by forwarding: from whom, and why if they said. */}
                      {r.reassigned_from && r.reassigned_from !== r.approver_user_id && (
                        <span data-testid="forwarded-from" className="inline-flex items-center flex-wrap" style={{ gap: 6 }}>
                          <span style={tag("#EEF1FD", "#3A4FC0")}><CornerUpRight size={12} strokeWidth={1.7} /> Forwarded from {nameFor(r.reassigned_from)}</span>
                          {r.comment && <span style={{ fontSize: 12.5, color: "#4A5668" }}>“{r.comment}”</span>}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="row-actions flex items-center flex-wrap md:flex-nowrap" style={{ gap: 8 }} onClick={(e) => e.stopPropagation()}>
                    {r.status === "clarification" ? (
                      <>
                        <span style={{ ...tag("#FDF4E3", "#8A5300"), height: 28 }}>Awaiting clarification</span>
                        <button onClick={() => void actions.resume(stepOf(r))} className="primary-action" style={{ ...chipBtn, border: 0, background: PRIMARY, color: "#FFFFFF", fontWeight: 500 }}>
                          Resume
                        </button>
                      </>
                    ) : (
                      <>
                        <span
                          title={r.deadline_at ? `Due ${fmtDate(r.deadline_at)}` : undefined}
                          className="inline-flex items-center"
                          style={{
                            gap: 6, height: 28, padding: "0 9px", borderRadius: 7, fontSize: 12.5, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums",
                            background: isOverdue ? "#FCEDEB" : soon ? "#FDF4E3" : "#FBFCFD",
                            border: `1px solid ${isOverdue ? "#F3CFCA" : soon ? "#F3DFB5" : "#E3E8EF"}`,
                            color: isOverdue ? "#B4372D" : soon ? "#8A5300" : "#4A5668",
                          }}
                        >
                          <CalendarDays size={12} strokeWidth={1.6} />
                          {!r.deadline_at ? "No deadline"
                            : isOverdue ? <>Overdue · {fmtDate(r.deadline_at)}</>
                            : due === todayDhaka ? <>Due today</>
                            : due === tomorrowDhaka ? <>Due tomorrow, {fmtDate(r.deadline_at).slice(0, 5)}</>
                            : <>Due {fmtDate(r.deadline_at)}</>}
                        </span>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button aria-label="Other actions" title="Clarify, forward, add a reviewer, return or ask"
                              className="inline-flex items-center justify-center hover:bg-[#F3F6FA]"
                              style={{ width: 34, height: 34, borderRadius: 8, border: "1px solid #E3E8EF", background: "#FFFFFF", color: "#4A5668" }}>
                              <MoreHorizontal size={16} strokeWidth={1.6} />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-52">
                            <StepMenuItems step={stepOf(r)} open={actions.open} />
                          </DropdownMenuContent>
                        </DropdownMenu>
                        <button
                          onClick={() => void actions.open("reject", stepOf(r))}
                          className="hover:bg-[#FCF5F4]"
                          style={{ ...chipBtn, border: "1px solid #E3E8EF", background: "#FFFFFF", color: "#B4372D" }}
                        >
                          Reject
                        </button>
                        <button
                          onClick={() => void actions.approve(stepOf(r))}
                          className="primary-action"
                          style={{ ...chipBtn, border: 0, background: PRIMARY, color: "#FFFFFF", fontWeight: 500 }}
                        >
                          Approve
                        </button>
                      </>
                    )}
                  </div>
                </div>

              </div>
            );
          })}
        </section>
      )}

      {upcoming.length > 0 && (
        <section style={{ ...PANEL, overflow: "hidden" }} data-testid="coming-your-way">
          <div className="flex items-center justify-between" style={{ gap: 12, padding: "14px 20px", borderBottom: "1px solid #EDF1F5" }}>
            <h2 style={{ margin: 0, fontSize: 14.5, fontWeight: 500, color: "#1B2230" }}>Coming your way</h2>
            <span style={{ fontSize: 12.5, color: "#5D6878" }}>Once the approvers before you have acted</span>
          </div>
          {upcoming.map((u, ui) => {
            const [kind, ...rest] = u.label.split(" · ");
            const what = rest.join(" · ");
            const face = (
              <>
                <span style={{ fontSize: 13.5, fontWeight: 500, color: "#1B2230" }}>{what || kind}</span>
                {what && <span style={{ fontSize: 12.5, color: "#5D6878" }}>{kind}</span>}
                <ChevronRight size={14} strokeWidth={1.6} style={{ color: "#B4BDC9", marginLeft: "auto" }} />
              </>
            );
            const rowStyle: React.CSSProperties = { display: "flex", alignItems: "center", gap: 8, padding: "12px 20px", borderTop: ui ? "1px solid #F0F3F7" : undefined, textDecoration: "none" };
            return u.submissionId ? (
              <Link key={u.id} to="/status/$submissionId" params={{ submissionId: u.submissionId }} className="hover:bg-[#FBFCFD]" style={rowStyle}>{face}</Link>
            ) : u.href ? (
              <a key={u.id} href={u.href} className="hover:bg-[#FBFCFD]" style={rowStyle}>{face}</a>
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
          background: "#FBFCFD",
          border: "1px solid #E3E8EF",
          color: "#8A94A3",
          marginBottom: 16,
        }}
      >
        <Inbox size={32} />
      </div>
      <div style={{ fontSize: 14.5, fontWeight: 500, color: "#1B2230" }}>
        No pending approvals
      </div>
      <div style={{ fontSize: 13.5, color: "#5D6878", marginTop: 4 }}>
        You're all caught up.
      </div>
    </div>
  );
}
