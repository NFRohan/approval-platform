import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, useCallback } from "react";
import { Activity, ArrowLeft, Award, ChevronDown, Clock, Download, FileText, GitBranch, Link2, MessageCircleQuestion, Undo2, XCircle, FileDown, FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";
import { db } from "@/lib/db";
import { StatusBadge, type StatusKey } from "@/components/StatusBadge";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import {
  ApprovalTimeline,
  StateChip,
  type Step,
  type StepState,
} from "@/components/ApprovalTimeline";
import { buildTimeline, type ChainRow } from "@/lib/timeline";
import { answerQuestion, cancelSubmission, copySubmission, recallSubmission } from "@/lib/chain";
import { CcPanel, DocumentsPanel, LinksPanel, NotesPanel } from "@/components/ticket/TicketPanels";
import { ProcessMap } from "@/components/ProcessMap";
import { ClearanceChecklist } from "@/components/ClearanceChecklist";
import { SubmissionDetails } from "@/components/SubmissionDetails";
import { fmtDateTime as fmtDateTimeLib } from "@/lib/dates";
import { downloadSheet } from "@/lib/sheet-fn";
import { listAttachments } from "@/lib/attachment-fn";
import { Archive } from "lucide-react";
import { unarchiveSubmission } from "@/lib/audit-fn";
import { StepMenuItems, useStepActions, type StepRef } from "@/components/StepActions";
import { CARD, PRIMARY } from "@/components/admin/kit";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { todayInOrg } from "@/lib/workdays";

export const Route = createFileRoute("/status/$submissionId")({
  head: () => ({
    meta: [{ title: "Submission Status · Admin Services Portal" }],
  }),
  component: StatusPage,
});

type SubmissionRow = {
  id: string;
  status: string | null;
  submitted_at: string | null;
  submitted_by: string | null;
  form_template_id: string | null;
  parent_submission_id?: string | null;
  ref_number?: string | null;
  priority?: string | null;
  flag?: string | null;
  archived_at?: string | null;
  legacy_ref?: string | null;
  legacy_source?: string | null;
  closed_at?: string | null;
};

type EventRow = {
  id: string;
  actor_id: string | null;
  request_id?: string | null;
  action: string;
  comment: string | null;
  target_id: string | null;
  created_at: string;
};

type QueryRow = {
  id: string;
  asked_by: string;
  asked_to: string;
  question: string;
  answer: string | null;
  answered_at: string | null;
  created_at: string;
};

type LinkedSub = { id: string; status: string | null; form_template_id: string; formName?: string };

// What each kind of event reads as in the history.
const EVENT_TEXT: Record<string, string> = {
  submitted: "submitted it",
  approved: "approved",
  rejected: "rejected it",
  clarification: "asked the requester for clarification",
  resumed: "resumed it",
  forwarded: "forwarded their step to",
  reviewer_added: "asked for a review from",
  returned: "returned it to",
  recalled: "took it back to edit",
  cancelled: "cancelled it",
  question: "asked a question of",
  answer: "answered",
  completed: "— every approver has cleared it",
  followup_created: "— a follow-up was started",
  raised_in_legacy: "raised it in the old service desk",
  closed_in_legacy: "— closed in the old service desk",
  migrated: "— brought over and archived",
  raised_from_servicedesk: "— raised from ServiceDesk Plus",
  email_received: "— an email was added",
  checklist_ticked: "ticked",
  checklist_unticked: "unticked",
  clearance_ticket: "— IT clearance ticket raised in ServiceDesk Plus",
  document_added: "added a document:",
  document_revised: "uploaded a new version of a document:",
  document_described: "described a document:",
};

type ApprovalRow = ChainRow & {
  submission_id: string | null;
  require_signature?: boolean | null;
  acted_at: string | null;
  comment: string | null;
  deadline_at: string | null;
};

type EmployeeRow = {
  employee_id: string;
  name: string;
  designation: string | null;
  department: string | null;
};

type FormRow = { id: string; name: string; category: string | null };

const LINKED_LABELS: Record<string, string> = {
  linked_gate_pass_revocation: "Gate Pass Revocation",
  linked_office_access: "Office Access Request",
  linked_asset_return: "Asset Return Form",
};

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

function fmtDateTime(iso?: string | null) {
  return fmtDateTimeLib(iso);
}

function mapApprovalState(s: string | null): StepState {
  switch ((s || "").toLowerCase()) {
    case "approved":
    case "completed":
      return "completed";
    case "rejected":
      return "rejected";
    case "on_hold":
      return "on_hold";
    case "clarification":
    case "clarification_requested":
      return "clarification";
    case "pending":
      // The live step, and the only one anybody can act on. The steps
      // above it are "waiting"; collapsing both into "pending" made an
      // advancing chain look frozen to whoever submitted it.
      return "active";
    case "waiting":
      return "locked";
    case "skipped":
      // Never asked, because a rejection below ended the chain.
      return "idle";
    default:
      return "pending";
  }
}

function deriveOverallStatus(rows: ApprovalRow[]): StatusKey {
  if (!rows.length) return "submitted";
  const states = rows.map((r) => mapApprovalState(r.status));
  if (states.every((s) => s === "completed")) return "completed";
  if (states.some((s) => s === "rejected")) return "rejected";
  if (states.some((s) => s === "on_hold" || s === "clarification")) return "on_hold";
  return "in_progress";
}

function StatusPage() {
  const { submissionId } = Route.useParams();
  // A clearance — departments ticking their checklists — earns a certificate.
  const [isClearance, setIsClearance] = useState(false);
  const { currentUser, can } = useCurrentUser();
  const [submission, setSubmission] = useState<SubmissionRow | null>(null);
  const [form, setForm] = useState<FormRow | null>(null);
  const [submitter, setSubmitter] = useState<EmployeeRow | null>(null);
  const [approvals, setApprovals] = useState<ApprovalRow[]>([]);
  const [employees, setEmployees] = useState<Record<string, EmployeeRow>>({});
  const [linkedFieldTypes, setLinkedFieldTypes] = useState<string[]>([]);
  const [gatePassCardNum, setGatePassCardNum] = useState<string | null>(null);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [queries, setQueries] = useState<QueryRow[]>([]);
  const [parent, setParent] = useState<LinkedSub | null>(null);
  const [followups, setFollowups] = useState<LinkedSub[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [cancelling, setCancelling] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [fileFields, setFileFields] = useState<string[]>([]);
  const [view, setView] = useState<"timeline" | "map">("timeline");
  // The campaign an approved NFA became, if any.
  const [campaignId, setCampaignId] = useState<string | null>(null);
  useEffect(() => {
    void db.from("campaigns").select("id").eq("submission_id", submissionId).maybeSingle()
      .then(({ data }) => setCampaignId((data as { id: string } | null)?.id ?? null));
  }, [submissionId]);
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);

  // The people who have delegated their approvals to this person today:
  // their steps are this person's to act on too (the database checks).
  const [standingInFor, setStandingInFor] = useState<string[]>([]);
  useEffect(() => {
    const today = todayInOrg();
    void db.from("delegation_rules").select("delegator_id, start_date, end_date")
      .eq("delegate_id", currentUser.employee_id)
      .then(({ data }) => setStandingInFor(((data ?? []) as { delegator_id: string; start_date: string | null; end_date: string | null }[])
        .filter((d) => (!d.start_date || String(d.start_date).slice(0, 10) <= today) && (!d.end_date || String(d.end_date).slice(0, 10) >= today))
        .map((d) => d.delegator_id)));
  }, [currentUser.employee_id]);

  const loadAll = useCallback(async () => {
    const { data: sub } = await db
      .from("form_submissions")
      .select("*")
      .eq("id", submissionId)
      .maybeSingle();
    setSubmission(sub as SubmissionRow | null);


    if (sub?.form_template_id) {
      const { data: f } = await db
        .from("form_templates")
        .select("id, name, category")
        .eq("id", sub.form_template_id)
        .maybeSingle();
      setForm(f as FormRow | null);

      const { data: linkedFields } = await db
        .from("form_fields")
        .select("field_type")
        .eq("form_template_id", sub.form_template_id)
        .like("field_type", "linked_%");
      setLinkedFieldTypes((linkedFields ?? []).map((r) => r.field_type ?? "").filter(Boolean));
    }

    // Gate pass card number from submission values (gen_gate_pass field)
    const { data: gpVal } = await db
      .from("submission_values")
      .select("value")
      .eq("submission_id", submissionId)
      .eq("field_name", "Gate Pass Card Number")
      .maybeSingle();
    setGatePassCardNum(gpVal?.value ?? null);

    if (sub?.submitted_by) {
      const { data: emp } = await db
        .from("employees")
        .select("employee_id, name, designation, department")
        .eq("employee_id", sub.submitted_by)
        .maybeSingle();
      setSubmitter(emp as EmployeeRow | null);
    }

    const { data: appr } = await db
      .from("approval_requests")
      .select("*")
      .eq("submission_id", submissionId)
      // By step, not by deadline. Every slab step of one rule shares a
      // deadline computed before the loop that creates them, so ordering
      // by date left the finance ladder in an arbitrary order — and a
      // rule with a shorter deadline could float above the step that
      // approves before it.
      .order("step_index", { ascending: true })
      .order("lane")
      .order("lane_step");
    const list = (appr as ApprovalRow[] | null) || [];
    setApprovals(list);

    // The trail, the questions asked about it, and what it is linked to.
    const [{ data: ev }, { data: qs }, { data: kids }] = await Promise.all([
      db.from("approval_events").select("id, actor_id, action, comment, target_id, created_at, request_id")
        .eq("subject_id", submissionId).order("created_at"),
      db.from("approval_queries").select("id, asked_by, asked_to, question, answer, answered_at, created_at")
        .eq("subject_id", submissionId).order("created_at"),
      db.from("form_submissions").select("id, status, form_template_id")
        .eq("parent_submission_id", submissionId),
    ]);
    setEvents((ev ?? []) as EventRow[]);
    setQueries((qs ?? []) as QueryRow[]);
    const parentId = (sub as SubmissionRow | null)?.parent_submission_id ?? null;
    const linked: LinkedSub[] = [...((kids ?? []) as LinkedSub[])];
    let parentRow: LinkedSub | null = null;
    if (parentId) {
      const { data: p } = await db.from("form_submissions")
        .select("id, status, form_template_id").eq("id", parentId).maybeSingle();
      parentRow = (p as LinkedSub | null) ?? null;
    }
    const tplIds = Array.from(new Set([...linked, ...(parentRow ? [parentRow] : [])].map((l) => l.form_template_id)));
    if (tplIds.length) {
      const { data: tpls } = await db.from("form_templates").select("id, name").in("id", tplIds);
      const names: Record<string, string> = {};
      (tpls ?? []).forEach((t) => { names[t.id] = t.name; });
      linked.forEach((l) => { l.formName = names[l.form_template_id]; });
      if (parentRow) parentRow.formName = names[parentRow.form_template_id];
    }
    setFollowups(linked);
    setParent(parentRow);

    // The questions a document can answer, so a new one can be attached
    // to the right one.
    if ((sub as SubmissionRow | null)?.form_template_id) {
      const { data: ff } = await db.from("form_fields").select("field_name")
        .eq("form_template_id", (sub as SubmissionRow).form_template_id as string).eq("field_type", "file");
      setFileFields((ff ?? []).map((f) => f.field_name as string).filter(Boolean));
    }

    const ids = Array.from(
      new Set([
        ...list.map((r) => r.approver_user_id),
        ...list.map((r) => r.reassigned_from),
        ...((ev ?? []) as EventRow[]).flatMap((e) => [e.actor_id, e.target_id]),
        ...((qs ?? []) as QueryRow[]).flatMap((q) => [q.asked_by, q.asked_to]),
      ].filter((x): x is string => !!x && !/^[0-9a-f]{8}-/.test(x))),
    );
    if (ids.length) {
      const { data: emps } = await db
        .from("employees")
        .select("employee_id, name, designation, department")
        .in("employee_id", ids);
      const map: Record<string, EmployeeRow> = {};
      (emps as EmployeeRow[] | null)?.forEach((e) => {
        map[e.employee_id] = e;
      });
      setEmployees(map);
    } else {
      setEmployees({});
    }
    setLoading(false);
  }, [submissionId]);

  useEffect(() => {
    loadAll();
    const channel = db
      .channel(`approvals-${submissionId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "approval_requests",
          filter: `submission_id=eq.${submissionId}`,
        },
        () => {
          loadAll();
        },
      )
      .subscribe();

    return () => {
      db.removeChannel(channel);
    };
  }, [submissionId, loadAll]);

  // Deciding from here: the same actions as the queue. Once the step has
  // moved on, back to the queue; when it is still here (on hold, a
  // question asked, resumed), the page simply refreshes.
  const actions = useStepActions({
    onDone: (_step, outcome) => {
      if (outcome === "asked" || outcome === "resumed" || outcome === "clarification") void loadAll();
      else void navigate({ to: "/approvals" });
    },
    onChecklistOpen: () => document.getElementById("request-checklist")?.scrollIntoView({ behavior: "smooth", block: "start" }),
  });

  useEffect(() => {
    const form = submission?.form_template_id;
    if (!form) return;
    void db.from("checklist_items").select("id", { count: "exact", head: true }).eq("form_template_id", form)
      .then(({ count }) => setIsClearance((count ?? 0) > 0));
  }, [submission?.form_template_id]);

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto p-10 text-sm text-zinc-500">
        Loading submission…
      </div>
    );
  }

  if (!submission) {
    return (
      <div className="max-w-4xl mx-auto p-10">
        <h1 className="text-xl font-medium mb-2">Submission not found</h1>
        <p className="text-sm text-zinc-500 mb-6">
          We couldn't find a submission with ID{" "}
          <span className="font-mono">{submissionId}</span>.
        </p>
        <Link to="/forms" className="text-sm" style={{ color: "var(--color-brand-600)" }}>
          ← Back to Forms
        </Link>
      </div>
    );
  }

  // The engine keeps the submission's own status, and it knows things the
  // steps cannot say: taken back to edit, cancelled.
  const KNOWN: StatusKey[] = ["draft", "submitted", "in_progress", "on_hold", "completed", "rejected", "cancelled"];
  const overall: StatusKey = KNOWN.includes(submission.status as StatusKey)
    ? (submission.status as StatusKey)
    : deriveOverallStatus(approvals);
  const isRequester = submission.submitted_by === currentUser.employee_id;
  const canWithdraw =
    isRequester &&
    ["submitted", "in_progress", "on_hold"].includes(submission.status ?? "") &&
    !approvals.some((r) => r.status === "approved");
  const nameOf = (id?: string | null) => (id ? employees[id]?.name ?? id : "Somebody");
  // On the request: raised it, or an approver on it. Whoever is copied is
  // on it too; the database is the judge of every write either way.
  const involved = isRequester || approvals.some((r) => r.approver_user_id === currentUser.employee_id);
  const closed = submission.status === "cancelled";

  async function copy() {
    if (!submission?.form_template_id) return;
    setBusy(true);
    const { data, error } = await copySubmission(submission.id, currentUser.employee_id);
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Copied — edit it and submit when ready");
    navigate({ to: "/forms/$formId", params: { formId: submission.form_template_id }, search: { draft: data as string } });
  }

  async function recall() {
    if (!submission) return;
    setBusy(true);
    const { error } = await recallSubmission(submission.id, currentUser.employee_id);
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Taken back — edit it and submit again when ready");
    if (submission.form_template_id) {
      navigate({ to: "/forms/$formId", params: { formId: submission.form_template_id }, search: { draft: submission.id } });
    }
  }

  async function cancel() {
    if (!submission) return;
    setBusy(true);
    const { error } = await cancelSubmission(submission.id, currentUser.employee_id, cancelReason);
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Cancelled");
    setCancelling(false);
    void loadAll();
  }

  async function answer(q: QueryRow) {
    const text = (answers[q.id] ?? "").trim();
    if (!text) { toast.error("Write an answer first"); return; }
    setBusy(true);
    const { error } = await answerQuestion(q.id, text, currentUser.employee_id);
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Answered");
    setAnswers((a) => ({ ...a, [q.id]: "" }));
    void loadAll();
  }
  const refCode = submission.ref_number ?? `AMS-${submissionId.slice(0, 8).toUpperCase()}`;

  // This screen is the requester's view and has no actions on it. An
  // approver who arrives here — from a notification, the dashboard, or a
  // link — could read the whole history and had no way to act on it
  // except finding the queue again through the sidebar.
  const myOpenStep = approvals.find(
    (r) =>
      (r.approver_user_id === currentUser.employee_id || standingInFor.includes(r.approver_user_id ?? "")) &&
      (r.status === "pending" || r.status === "clarification"),
  );

  // Phases, lanes and steps, drawn the way the engine runs them.
  const steps: Step[] = buildTimeline(approvals, employees, submission?.submitted_at ?? null);

  const activity = approvals
    .filter((r) => r.acted_at)
    .map((r) => {
      const emp = r.approver_user_id ? employees[r.approver_user_id] : undefined;
      const state = mapApprovalState(r.status);
      const action =
        state === "completed"
          ? "approved"
          : state === "rejected"
          ? "rejected"
          : state === "clarification"
          ? "requested clarification"
          : state === "on_hold"
          ? "placed on hold"
          : "updated";
      return {
        at: r.acted_at!,
        who: emp?.name || r.approver_user_id || "Unknown",
        role: emp?.designation || "Approver",
        action,
        state,
      };
    })
    .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

  // The engine's own trail, when there is one: it keeps what the steps
  // overwrite — a step approved, returned and approved again; a forward;
  // a question. Older requests predate it and fall back to the steps.
  if (events.length > 0) {
    activity.length = 0;
    for (const e of events) {
      const target = e.target_id && !/^[0-9a-f]{8}-/.test(e.target_id) ? ` ${nameOf(e.target_id)}` : "";
      // A delegate acting on somebody's step says whose step it was.
      const stepOwner = e.request_id ? approvals.find((a) => a.id === e.request_id)?.approver_user_id : null;
      const standingIn = e.actor_id && stepOwner && stepOwner !== e.actor_id && /approv|reject|return|clarif/.test(e.action);
      activity.push({
        at: e.created_at,
        who: e.actor_id ? nameOf(e.actor_id) + (standingIn ? `, for ${nameOf(stepOwner)}` : "") : "System",
        role: e.actor_id ? employees[e.actor_id]?.designation || "Approver" : "Approval engine",
        action: (EVENT_TEXT[e.action] ?? e.action) + target + (e.comment ? ` — "${e.comment}"` : ""),
        state: "pending" as StepState,
      });
    }
  }

  // Prepend the submission itself
  if (events.length === 0 && submission.submitted_at) {
    activity.unshift({
      at: submission.submitted_at,
      who: submitter?.name || submission.submitted_by || "Submitter",
      role: submitter?.designation || "Submitter",
      action: "submitted the form",
      state: "pending",
    });
  }

  // "A dashboard per ticket ... exportable in Excel" (SOW 2.1): the whole
  // request — its details, answers, every approval step, the trail,
  // questions, notes and documents — as one sheet, a Section column to
  // filter by.
  async function exportTicket() {
    if (!submission) return;
    const when = (v?: string | null) => (v ? fmtDateTimeLib(v) : "");
    type R = { section: string; when: string; who: string; what: string; detail: string };
    const out: R[] = [];
    const ref = submission.ref_number ?? submission.id.slice(0, 8);
    out.push({ section: "Request", when: when(submission.submitted_at), who: submitter?.name ?? submission.submitted_by ?? "", what: form?.name ?? "Request", detail: `${ref} · ${overall.replace(/_/g, " ")} · priority ${submission.priority ?? "normal"}` });
    const { data: vals } = await db.from("submission_values").select("field_name, value").eq("submission_id", submission.id);
    for (const v of (vals ?? []) as { field_name: string; value: string | null }[]) {
      if (v.value) out.push({ section: "Answer", when: "", who: "", what: v.field_name, detail: v.value });
    }
    for (const r of approvals) {
      const step = [r.stage_label, r.lane_label].filter(Boolean).join(" · ") || "Approval";
      out.push({ section: "Approval step", when: when(r.acted_at), who: nameOf(r.approver_user_id), what: `${step} — ${String(r.status ?? "").replace(/_/g, " ")}`,
                 detail: [r.comment, r.deadline_at ? `due ${when(r.deadline_at)}` : ""].filter(Boolean).join(" · ") });
    }
    for (const e of activity) out.push({ section: "History", when: when(e.at), who: e.who, what: e.action, detail: e.role ?? "" });
    for (const q of queries) out.push({ section: "Question", when: when(q.answered_at), who: `${nameOf(q.asked_by)} → ${nameOf(q.asked_to)}`, what: q.question, detail: q.answer ?? "(not answered yet)" });
    const [{ data: notes }, files] = await Promise.all([
      db.from("ticket_notes").select("author_id, body, created_at").eq("submission_id", submission.id).order("created_at"),
      listAttachments({ data: { submissionId: submission.id } }).catch(() => []),
    ]);
    for (const n of (notes ?? []) as { author_id: string; body: string; created_at: string }[]) out.push({ section: "Note", when: when(n.created_at), who: nameOf(n.author_id), what: "Note", detail: n.body });
    for (const f of files) out.push({ section: "Document", when: when(f.created_at), who: nameOf(f.uploaded_by), what: `${f.file_name} (version ${f.version}${f.superseded_at ? ", superseded" : ""})`, detail: [f.description, f.tags?.length ? `#${f.tags.join(" #")}` : ""].filter(Boolean).join(" · ") });
    try {
      await downloadSheet(`${ref}-history.xlsx`, `${form?.name ?? "Request"} ${ref}`,
        [{ key: "section", label: "Section" }, { key: "when", label: "When" }, { key: "who", label: "Who" }, { key: "what", label: "What" }, { key: "detail", label: "Detail" }],
        out as unknown as Record<string, string>[]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not export it");
    }
  }

  // Where it stands: who holds it now, and how far along the route.
  const openSteps = approvals.filter((r) => r.status === "pending" || r.status === "clarification");
  const phases = Array.from(new Set(approvals.map((r) => r.step_index ?? 0))).sort((a, b) => a - b);
  const atPhase = openSteps.length ? Math.min(...openSteps.map((r) => r.step_index ?? 0)) : null;
  const currentLabel = openSteps.length
    ? (openSteps[0].stage_label ?? openSteps[0].lane_label ?? employees[openSteps[0].approver_user_id ?? ""]?.designation ?? "Approval")
    : overall === "completed" ? "Completed" : overall === "rejected" ? "Rejected" : overall === "cancelled" ? "Cancelled" : overall === "draft" ? "Draft" : "—";
  const currentSub = openSteps.length
    ? `${openSteps.map((r) => nameOf(r.approver_user_id)).join(", ")} · Step ${phases.indexOf(atPhase ?? 0) + 1} of ${phases.length}`
    : null;
  const myStepRef: StepRef | null = myOpenStep ? {
    id: myOpenStep.id, submission_id: submissionId, subject_id: submissionId, subject_type: "form_submission",
    approver_user_id: myOpenStep.approver_user_id, require_signature: myOpenStep.require_signature ?? null,
    label: `${form?.name ?? "Request"} · ${refCode}`,
  } : null;
  const pill = (bg: string, fg: string): React.CSSProperties => ({ display: "inline-flex", alignItems: "center", gap: 6, height: 22, padding: "0 8px", borderRadius: 6, fontSize: 12.5, background: bg, color: fg, whiteSpace: "nowrap" });
  const btn: React.CSSProperties = { height: 34, padding: "0 14px", borderRadius: 8, fontSize: 13.5, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, whiteSpace: "nowrap" };
  const SEG = { flex: "1 1 220px", padding: "14px 20px", minWidth: 0 } as const;
  const panelHead: React.CSSProperties = { display: "flex", alignItems: "center", gap: 8, padding: "14px 18px", borderBottom: "1px solid #EEF0F4", fontSize: 14.5, fontWeight: 500, color: "#0F0F12" };
  const banner = (bg: string, bd: string): React.CSSProperties => ({ display: "flex", alignItems: "center", gap: 12, padding: "14px 18px", borderRadius: 14, background: bg, border: `1px solid ${bd}`, textDecoration: "none", marginBottom: 16 });
  const checklistFirst = !!myOpenStep;
  const checklist = (
    <div id="request-checklist">
      <ClearanceChecklist
        submissionId={submissionId}
        title="Clearance checklist"
        style={{ ...CARD, padding: "16px 18px", marginBottom: 16 }}
      />
    </div>
  );

  return (
    <div className="mx-auto" style={{ padding: "18px 28px 40px", maxWidth: 1480 }}>
      {/* Back to where this person came from: their own requests, or the
          approvals queue for an approver (it said "Back to forms" to everyone). */}
      <Link
        to={isRequester ? "/submissions" : "/approvals"}
        className="inline-flex items-center gap-1.5 hover:underline"
        style={{ color: "#6B6B76", fontSize: 13.5, marginBottom: 16 }}
      >
        <ArrowLeft size={14} strokeWidth={1.6} /> Back to {isRequester ? "My Submissions" : "Approvals"}
      </Link>

      {submission.archived_at && (
        <div role="status" className="flex items-start gap-3" data-testid="archived-banner"
          style={{ padding: "12px 16px", marginBottom: 16, borderRadius: 14, background: "#F2F4F7", border: "1px solid #EAEAEC", color: "#27272A", fontSize: 13.5, lineHeight: 1.5 }}>
          <Archive size={16} style={{ marginTop: 2, color: "#6B6B76", flex: "none" }} />
          <div style={{ flex: 1 }}>
            {submission.legacy_ref ? (
              <><strong style={{ fontWeight: 500 }}>Migrated from {submission.legacy_source}</strong>, where it was {submission.legacy_ref}
                {submission.closed_at ? `, closed ${fmtDateTimeLib(submission.closed_at)}` : ""}. Brought over {fmtDateTimeLib(submission.archived_at)} as an archived record — read only.</>
            ) : (
              <><strong style={{ fontWeight: 500 }}>Archived</strong> {fmtDateTimeLib(submission.archived_at)}: settled long enough ago that retention has taken it out of the working lists.
                It is kept, read only, for the organisation's retention period.</>
            )}
          </div>
          {!submission.legacy_ref && can("records.manage") && (
            <button type="button" style={{ ...btn, height: 30, border: "1px solid #DCDCE0", background: "#fff" }}
              onClick={async () => {
                const r = await unarchiveSubmission({ data: { id: submission.id } });
                if (!r.ok) { toast.error(r.error); return; }
                toast.success("Back in the working lists");
                void loadAll();
              }}>
              Bring back
            </button>
          )}
        </div>
      )}

      {/* Header: what it is, where it stands, and — for whoever holds it — the decision */}
      <section style={{ ...CARD, marginBottom: 16, overflow: "hidden" }} data-testid="request-header">
        <div className="flex items-start justify-between flex-wrap" style={{ gap: 14, padding: "18px 20px" }}>
          <div className="flex items-start min-w-0" style={{ gap: 14, flex: "1 1 320px" }}>
            <span style={{ width: 42, height: 42, borderRadius: 10, background: "#F3F5F8", border: "1px solid #ECEEF2", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, color: "#3F3F46" }}>
              <FileText size={17} strokeWidth={1.5} />
            </span>
            <div className="min-w-0">
              <div className="flex items-center flex-wrap" style={{ gap: 8 }}>
                <h1 style={{ margin: 0, fontSize: 15, fontWeight: 500, color: "#0F0F12", letterSpacing: "-0.01em" }}>{form?.name || "Submission"}</h1>
                <StatusBadge status={overall} size="sm" />
                {myOpenStep && (
                  <span style={myOpenStep.status === "clarification" ? pill("#FEF3E2", "#844506") : pill("#FDF4E3", "#8A5300")} data-testid="waiting-on-you">
                    <Clock size={12} strokeWidth={1.7} /> {myOpenStep.status === "clarification" ? "On hold with you" : "Waiting on you"}
                  </span>
                )}
                {submission.flag && <span style={pill("#FCEFF6", "#A4245F")}>{submission.flag}</span>}
                {submission.priority && submission.priority !== "normal" && (
                  <span style={submission.priority === "urgent" ? pill("#FCEDEB", "#B4372D") : pill("#FEF3E2", "#844506")}>
                    {submission.priority === "urgent" ? "Urgent" : "High priority"}
                  </span>
                )}
              </div>
              <div style={{ marginTop: 3, fontSize: 12.5, color: "#6B6B76" }}>
                Reference <span style={{ fontVariantNumeric: "tabular-nums", letterSpacing: "0.03em" }}>{refCode}</span>
              </div>
            </div>
          </div>

          {myStepRef && (
            <div className="flex items-center flex-wrap" style={{ gap: 8 }} data-testid="request-actions">
              {myOpenStep?.status === "clarification" ? (
                <button onClick={() => void actions.resume(myStepRef)} style={{ ...btn, border: 0, background: PRIMARY, color: "#FFFFFF", fontWeight: 500 }}>
                  Resume
                </button>
              ) : (
                <>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button style={{ ...btn, border: "1px solid #EAEAEC", background: "#FFFFFF", color: "#27272A" }} className="hover:bg-[#F3F5F8]">
                        More actions <ChevronDown size={13} strokeWidth={1.6} />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-52">
                      <StepMenuItems step={myStepRef} open={actions.open} />
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <button onClick={() => void actions.open("reject", myStepRef)} className="hover:bg-[#FCF5F4]"
                    style={{ ...btn, border: "1px solid #EAEAEC", background: "#FFFFFF", color: "#B4372D" }}>
                    Reject
                  </button>
                  <button onClick={() => void actions.approve(myStepRef)} disabled={!!actions.approving} aria-busy={!!actions.approving}
                          style={{ ...btn, border: 0, background: PRIMARY, color: "#FFFFFF", fontWeight: 500, cursor: actions.approving ? "default" : "pointer" }}>
                    {actions.approving ? "Approving…" : "Approve"}
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap" style={{ borderTop: "1px solid #EEF0F4" }}>
          <div style={SEG}>
            <div style={{ fontSize: 12.5, color: "#6B6B76" }}>Submitted</div>
            <div style={{ marginTop: 2, fontSize: 13.5, color: "#0F0F12", fontVariantNumeric: "tabular-nums" }}>{fmtDateTime(submission.submitted_at)}</div>
          </div>
          <div style={{ ...SEG, borderLeft: "1px solid #EEF0F4" }}>
            <div style={{ fontSize: 12.5, color: "#6B6B76" }}>Submitted by</div>
            <div style={{ marginTop: 2, fontSize: 13.5, color: "#0F0F12" }}>
              {submitter?.name || submission.submitted_by}
              {submission.submitted_by && <span style={{ color: "#6B6B76" }}> · {submission.submitted_by}</span>}
            </div>
            {submitter?.designation && (
              <div style={{ fontSize: 12.5, color: "#6B6B76" }}>{submitter.designation}{submitter.department ? `, ${submitter.department}` : ""}</div>
            )}
          </div>
          <div style={{ ...SEG, borderLeft: "1px solid #EEF0F4" }}>
            <div style={{ fontSize: 12.5, color: "#6B6B76" }}>Current step</div>
            <div style={{ marginTop: 2, fontSize: 13.5, color: "#0F0F12" }}>{currentLabel}</div>
            {currentSub && <div style={{ fontSize: 12.5, color: "#6B6B76" }}>{currentSub}</div>}
          </div>
        </div>
      </section>

      <div className="grid gap-4 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] items-start">
        {/* ---------------------------------------------------------------- the request */}
        <div className="min-w-0">
          {/* Done. A clearance (a form whose departments tick checklists) ends
              in a clearance certificate; any other request in its approval
              record — the "PDF copy of the approved request" the scope asks
              for, which is also emailed to the requester. */}
          {overall === "completed" && (isClearance ? (
            <Link to="/certificate/$submissionId" params={{ submissionId }} style={banner("#E7F6EC", "#C9EFD9")}>
              <Award size={18} style={{ color: "#1F6B3F", flexShrink: 0 }} />
              <div className="flex-1 min-w-0">
                <div style={{ fontSize: 13.5, fontWeight: 500, color: "#1F6B3F" }}>Clearance complete</div>
                <div style={{ fontSize: 12.5, color: "#237846" }}>Every department has cleared it — the clearance certificate is ready to view and print</div>
              </div>
              <span className="shrink-0" style={{ fontSize: 13, fontWeight: 500, color: "#1F6B3F" }}>View certificate →</span>
            </Link>
          ) : (
            <a href={`/records/${submissionId}`} style={banner("#E7F6EC", "#C9EFD9")}>
              <Award size={18} style={{ color: "#1F6B3F", flexShrink: 0 }} />
              <div className="flex-1 min-w-0">
                <div style={{ fontSize: 13.5, fontWeight: 500, color: "#1F6B3F" }}>All approvals complete</div>
                <div style={{ fontSize: 12.5, color: "#237846" }}>The approval record — who approved it and when — is ready, and was emailed to the requester</div>
              </div>
              <span className="shrink-0" style={{ fontSize: 13, fontWeight: 500, color: "#1F6B3F" }}>Approval record (PDF) →</span>
            </a>
          ))}

          {/* A draft is finished on the form, not here */}
          {submission.status === "draft" && isRequester && submission.form_template_id && (
            <Link to="/forms/$formId" params={{ formId: submission.form_template_id }} search={{ draft: submission.id }} style={banner("#EEF4FB", "#D8E6F5")}>
              <FileText size={18} style={{ color: "#3F3F46", flexShrink: 0 }} />
              <div className="flex-1 min-w-0">
                <div style={{ fontSize: 13.5, fontWeight: 500, color: "#27272A" }}>This is still a draft</div>
                <div style={{ fontSize: 12.5, color: "#3F3F46" }}>
                  {parent ? "It was started for you with the details already filled in. " : ""}Open it to check it and submit.
                </div>
              </div>
              <span style={{ fontSize: 13, fontWeight: 500, color: "#3F3F46" }}>Open →</span>
            </Link>
          )}

          {/* The requester can take it back until somebody approves */}
          {canWithdraw && (
            <section style={{ ...CARD, padding: "14px 18px", marginBottom: 16 }}>
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div style={{ fontSize: 13.5, color: "#27272A" }}>
                  Nobody has approved this yet, so you can still take it back to edit, or cancel it.
                </div>
                <div className="flex gap-2">
                  <button onClick={recall} disabled={busy} style={{ ...btn, border: "1px solid #EAEAEC", background: "#fff", color: "#0F0F12" }}>
                    <Undo2 size={13} /> Take back to edit
                  </button>
                  <button onClick={() => setCancelling((v) => !v)} disabled={busy} style={{ ...btn, border: "1px solid #EAEAEC", background: "#fff", color: "#B4372D" }}>
                    <XCircle size={13} /> Cancel request
                  </button>
                </div>
              </div>
              {cancelling && (
                <div className="flex gap-2 mt-3">
                  <input
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    placeholder="Why is it being cancelled? (optional)"
                    className="flex-1"
                    style={{ height: 34, padding: "0 11px", fontSize: 13.5, border: "1px solid #EAEAEC", borderRadius: 8 }}
                  />
                  <button onClick={cancel} disabled={busy} style={{ ...btn, border: 0, background: "#B4372D", color: "#fff", fontWeight: 500 }}>
                    Confirm cancel
                  </button>
                </div>
              )}
            </section>
          )}

          {/* Whoever holds it ticks their part before deciding: it comes first for them. */}
          {checklistFirst && checklist}

          <SubmissionDetails submissionId={submissionId} formTemplateId={submission.form_template_id ?? null} />

          {!checklistFirst && checklist}

          {/* Timeline, or the same route as a flowchart */}
          <section style={{ ...CARD, marginBottom: 16, overflow: "hidden" }} data-testid="approval-progress">
            <div style={{ ...panelHead, justifyContent: "space-between" }}>
              <span className="flex items-center gap-2"><GitBranch size={15} strokeWidth={1.6} style={{ color: "#6B6B76" }} /> Approval progress</span>
              {steps.length > 0 && (
                <div className="inline-flex" role="tablist" aria-label="Route view" style={{ padding: 2, borderRadius: 8, background: "#F3F5F8", border: "1px solid #ECEEF2" }}>
                  {(["timeline", "map"] as const).map((v) => (
                    <button
                      key={v}
                      role="tab"
                      aria-selected={view === v}
                      onClick={() => setView(v)}
                      style={{ height: 26, padding: "0 10px", borderRadius: 6, border: 0, fontSize: 12.5,
                        background: view === v ? "#FFFFFF" : "transparent", color: view === v ? "#0F0F12" : "#6B6B76",
                        boxShadow: view === v ? "0 1px 2px rgba(16,16,24,0.08)" : "none" }}
                    >
                      {v === "timeline" ? "Timeline" : "Process map"}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div style={{ padding: "16px 18px" }}>
              {steps.length > 0 && view === "map" ? (
                <ProcessMap rows={approvals} people={employees} />
              ) : steps.length > 0 ? (
                <ApprovalTimeline steps={steps} />
              ) : (
                <div style={{ fontSize: 13.5, color: "#6B6B76" }}>No approvers configured for this submission.</div>
              )}
            </div>
          </section>

          {/* Questions between approvers */}
          {queries.length > 0 && (
            <section style={{ ...CARD, marginBottom: 16, overflow: "hidden" }}>
              <div style={panelHead}><MessageCircleQuestion size={15} strokeWidth={1.6} style={{ color: "#6B6B76" }} /> Questions between approvers</div>
              <div className="flex flex-col">
                {queries.map((q, qi) => (
                  <div key={q.id} style={{ padding: "12px 18px", borderTop: qi ? "1px solid #F2F4F7" : undefined }}>
                    <div style={{ fontSize: 12.5, color: "#6B6B76" }}>
                      {nameOf(q.asked_by)} asked {nameOf(q.asked_to)} · {fmtDateTime(q.created_at)}
                    </div>
                    <div style={{ fontSize: 13.5, marginTop: 2, color: "#0F0F12" }}>{q.question}</div>
                    {q.answer ? (
                      <div style={{ fontSize: 13.5, marginTop: 8, color: "#27272A", paddingLeft: 10, borderLeft: "2px solid #D8E6F5" }}>
                        {q.answer}
                        <span style={{ fontSize: 12, color: "#9A9AA3" }}> — {nameOf(q.asked_to)}, {fmtDateTime(q.answered_at)}</span>
                      </div>
                    ) : q.asked_to === currentUser.employee_id ? (
                      <div className="flex gap-2 mt-2">
                        <input
                          value={answers[q.id] ?? ""}
                          onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))}
                          placeholder="Your answer"
                          className="flex-1"
                          style={{ height: 34, padding: "0 11px", fontSize: 13.5, border: "1px solid #EAEAEC", borderRadius: 8, background: "#fff" }}
                        />
                        <button onClick={() => answer(q)} disabled={busy} style={{ ...btn, border: 0, background: PRIMARY, color: "#fff", fontWeight: 500 }}>
                          Answer
                        </button>
                      </div>
                    ) : (
                      <div style={{ fontSize: 12.5, marginTop: 6, color: "#844506" }}>Waiting for an answer</div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Auto-linked submissions — only shown if form actually has linked fields */}
          {linkedFieldTypes.length > 0 && (
            <section style={{ ...CARD, marginBottom: 16, overflow: "hidden" }}>
              <div style={panelHead}><Link2 size={15} strokeWidth={1.6} style={{ color: "#6B6B76" }} /> Auto-linked submission{linkedFieldTypes.length > 1 ? "s" : ""}</div>
              <div className="flex flex-col" style={{ padding: "12px 18px", gap: 10 }}>
                {linkedFieldTypes.map((ft) => {
                  const label = LINKED_LABELS[ft] ?? ft;
                  const isGatePass = ft === "linked_gate_pass_revocation";
                  return (
                    <div key={ft} className="flex items-start justify-between gap-3 flex-wrap">
                      <div className="flex items-center gap-2.5" style={{ minWidth: 0 }}>
                        <span className="inline-flex items-center justify-center" style={{ width: 32, height: 32, borderRadius: 8, background: "#F3F5F8", border: "1px solid #ECEEF2" }}>
                          <FileText size={15} stroke="#3F3F46" />
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13.5, fontWeight: 500, color: "#0F0F12" }}>{label} — Submitted</div>
                          {isGatePass && gatePassCardNum && (
                            <div style={{ fontSize: 12.5, color: "#6B6B76", marginTop: 2 }}>Card {gatePassCardNum} will be revoked upon full approval</div>
                          )}
                        </div>
                      </div>
                      <StateChip state="pending" />
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Activity feed */}
          <section style={{ ...CARD, overflow: "hidden" }} data-testid="activity-feed">
            <div style={{ ...panelHead, justifyContent: "space-between" }}>
              <span className="flex items-center gap-2"><Activity size={15} strokeWidth={1.6} style={{ color: "#6B6B76" }} /> Activity feed</span>
              <span style={{ fontSize: 12.5, fontWeight: 400, color: "#6B6B76" }}>{activity.length} events</span>
            </div>
            <ol style={{ margin: 0, padding: 0, listStyle: "none" }}>
              {activity.map((ev, i) => (
                <li key={i} style={{ padding: "12px 18px", borderTop: i ? "1px solid #F2F4F7" : undefined }}>
                  <div className="flex items-baseline justify-between gap-3 flex-wrap">
                    <div style={{ fontSize: 13.5, color: "#27272A", lineHeight: 1.45 }}>
                      <span style={{ fontWeight: 500, color: "#0F0F12" }}>{ev.who}</span>
                      <span style={{ color: "#9A9AA3" }}> · {ev.role}</span>
                      <span style={{ marginLeft: 8 }}>{ev.action}</span>
                    </div>
                    <span style={{ fontSize: 12, color: "#9A9AA3", fontVariantNumeric: "tabular-nums" }}>{fmtDateTime(ev.at)}</span>
                  </div>
                </li>
              ))}
              {activity.length === 0 && <li style={{ padding: "16px 18px", fontSize: 13.5, color: "#6B6B76" }}>No activity yet.</li>}
            </ol>
          </section>
        </div>

        {/* ---------------------------------------------------------------- beside it */}
        <aside className="min-w-0">
          <section style={{ ...CARD, marginBottom: 16, overflow: "hidden" }} data-testid="downloads">
            <div style={panelHead}><Download size={15} strokeWidth={1.6} style={{ color: "#6B6B76" }} /> Downloads</div>
            {(() => {
              const row: React.CSSProperties = { display: "flex", alignItems: "center", gap: 12, width: "100%", padding: "12px 18px", textAlign: "left", background: "transparent", border: 0, textDecoration: "none", cursor: "pointer" };
              const face = (title: string, sub: string, Icon: typeof FileDown) => (
                <>
                  <span style={{ width: 32, height: 32, borderRadius: 8, background: "#F3F5F8", border: "1px solid #ECEEF2", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, color: "#3F3F46" }}>
                    <Icon size={14} strokeWidth={1.6} />
                  </span>
                  <span className="flex flex-col min-w-0" style={{ flex: 1 }}>
                    <span style={{ fontSize: 13.5, color: "#0F0F12" }}>{title}</span>
                    <span style={{ fontSize: 12.5, color: "#6B6B76" }}>{sub}</span>
                  </span>
                  <Download size={14} strokeWidth={1.6} style={{ color: "#9A9AA3" }} />
                </>
              );
              return (
                <div className="flex flex-col">
                  {/* The whole request — answers, every decision, signatures — as one document to file or forward. */}
                  <a href={`/records/${submission.id}`} target="_blank" rel="noreferrer" className="hover:bg-[#F7F8FA]" style={row} aria-label="Approval record (PDF)">
                    {face("Approval record", "PDF", FileDown)}
                  </a>
                  <button type="button" onClick={() => void exportTicket()} className="hover:bg-[#F7F8FA]" style={{ ...row, borderTop: "1px solid #F2F4F7" }} aria-label="History (Excel)">
                    {face("History", "Excel", FileSpreadsheet)}
                  </button>
                  {/* Finance's page for paying it: PO lines wrapped in full, the total in words, every approval. */}
                  {(form?.category === "Finance" || form?.category === "Commercial") && (
                    <a href={`/topsheet/${submission.id}`} target="_blank" rel="noreferrer" className="hover:bg-[#F7F8FA]" style={{ ...row, borderTop: "1px solid #F2F4F7" }} aria-label="Payment top sheet">
                      {face("Payment top sheet", "PDF", FileDown)}
                    </a>
                  )}
                </div>
              );
            })()}
            <div className="flex flex-wrap" style={{ gap: 8, padding: "12px 18px", borderTop: "1px solid #EEF0F4" }}>
              {campaignId && (
                <Link to="/campaigns/$campaignId" params={{ campaignId }}
                  style={{ ...btn, height: 30, fontSize: 12.5, color: "#27272A", border: "1px solid #D8E6F5", background: "#EEF4FB", textDecoration: "none" }}>
                  Open the campaign →
                </Link>
              )}
              <button onClick={copy} disabled={busy} style={{ ...btn, height: 30, fontSize: 12.5, border: "1px solid #EAEAEC", background: "#fff", color: "#27272A" }}>
                Copy to a new request
              </button>
            </div>
          </section>

          <CcPanel submissionId={submissionId} actor={currentUser.employee_id} isRequester={isRequester && !closed} />
          <NotesPanel submissionId={submissionId} actor={currentUser.employee_id} canWrite={involved} />
          <DocumentsPanel submissionId={submissionId} actor={currentUser.employee_id} canWrite={(involved || submission.status === "draft") && !closed} fileFields={fileFields} />
          <LinksPanel submissionId={submissionId} actor={currentUser.employee_id} canWrite={involved && !closed} parentId={submission.parent_submission_id ?? null} />
        </aside>
      </div>

      {actions.dialogs}
    </div>
  );
}

