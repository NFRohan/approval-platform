import { createFileRoute, Link, Outlet, useMatchRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, useCallback } from "react";
import { CalendarDays, ChevronDown, ChevronRight, ChevronUp, CornerUpRight, ExternalLink, HelpCircle, Inbox, MessageCircleQuestion, MoreHorizontal, Undo2, UserPlus } from "lucide-react";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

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
  const [expanded, setExpanded] = useState<string | null>(null);
  const { focus } = Route.useSearch();
  const [focused, setFocused] = useState(false);
  const [values, setValues] = useState<Record<string, SubVal[]>>({});
  const [attachments, setAttachments] = useState<Record<string, AttachmentInfo[]>>({});
  const [removing, setRemoving] = useState<Set<string>>(new Set());

  const [modal, setModal] = useState<
    | { kind: "reject" | "clarify" | "forward" | "reviewer" | "return" | "ask"; row: Row }
    | null
  >(null);
  const [comment, setComment] = useState("");
  const [personId, setPersonId] = useState("");
  const [people, setPeople] = useState<{ employee_id: string; name: string; designation: string | null }[]>([]);
  // Who a step may be forwarded to, where its form keeps forwarding inside
  // the approver's reporting line; null where anybody will do.
  const [forwardOnly, setForwardOnly] = useState<string[] | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // The rest of the chain the open dialog is about: who already approved
  // (somebody to return it to) and who else is on it (somebody to ask).
  const [chainRows, setChainRows] = useState<
    { id: string; approver_user_id: string | null; status: string | null; step_index: number | null; lane: number | null; lane_step: number | null }[]
  >([]);
  // Questions other approvers have asked me, waiting for an answer.
  const [questionRefs, setQuestionRefs] = useState<Record<string, string>>({});
  const [myQuestions, setMyQuestions] = useState<
    { id: string; subject_id: string; subject_type: string; asked_by: string; question: string; created_at: string }[]
  >([]);
  const [qAnswers, setQAnswers] = useState<Record<string, string>>({});
  const [upcoming, setUpcoming] = useState<{ id: string; submissionId: string | null; label: string; href: string | null }[]>([]);
  // A step that asks for a signature opens the pad instead of approving.
  const [signing, setSigning] = useState<Row | null>(null);
  const [signature, setSignature] = useState<string | null>(null);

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

  // Everyone who could be forwarded to or added as a reviewer.
  useEffect(() => {
    (async () => {
      const { data } = await db
        .from("employees")
        .select("employee_id, name, designation")
        .order("name");
      setPeople((data ?? []) as { employee_id: string; name: string; designation: string | null }[]);
    })();
  }, []);

  const toggleExpand = async (row: Row) => {
    if (expanded === row.id) {
      setExpanded(null);
      return;
    }
    setExpanded(row.id);
    if (row.submission_id && !values[row.submission_id]) {
      const subId = row.submission_id;
      const [{ data }, files] = await Promise.all([
        db.from("submission_values").select("field_name, value").eq("submission_id", subId),
        listAttachments({ data: { submissionId: subId } }).catch(() => [] as AttachmentInfo[]),
      ]);
      setAttachments((a) => ({ ...a, [subId]: files }));
      setValues((v) => ({ ...v, [subId]: (data || []) as SubVal[] }));
    }
  };

  // Open the request the notification named, once, after the rows land.
  // Only once, or reopening it after somebody closed it would fight them.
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
    void toggleExpand(row);
    requestAnimationFrame(() => {
      document
        .getElementById(`approval-${row.id}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }, [focus, focused, rows, toggleExpand]);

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

  // One way to act on a step, whatever kind of thing it is attached to.
  //
  // The transition is not done here. Marking the step, opening the next
  // one and moving the subject's status are three writes that have to
  // agree, and whether it is even this approver's turn is not a question
  // a browser should answer — so the client asks, and the database
  // decides. What used to live here recomputed the submission's status
  // by counting siblings, which was wrong the moment steps had an order:
  // it read "waiting" as "not approved yet" and completed nothing.
  const navigate = useNavigate();
  const act = async (
    row: Row,
    action: "approve" | "reject" | "clarification" | "resume",
    note?: string,
    signature?: string | null,
  ): Promise<boolean> => {
    const { error } = await db.rpc("act_on_approval", {
      p_request_id: row.id,
      p_action: action,
      p_comment: note?.trim() || null,
      // Acting for a delegator is still acting as yourself: the database
      // checks that this person holds a delegation covering the step.
      p_actor: currentUser.employee_id,
      p_signature: signature ?? null,
    });
    if (error) {
      toast.error(error.message.charAt(0).toUpperCase() + error.message.slice(1));
      // An unticked checklist: open the row, where the checklist is.
      if (/checklist/i.test(error.message) && expanded !== row.id) void toggleExpand(row);
      return false;
    }

    const what = row.subjectLabel ?? row.formName ?? "a request";
    await db.from("activity_log").insert({
      actor_id: currentUser.employee_id,
      action:
        action === "approve" ? "approved"
        : action === "reject" ? "rejected"
        : action === "resume" ? "resumed"
        : "clarification_requested",
      entity_type: row.subject_type ?? "form_submission",
      entity_id: row.subject_id,
      detail:
        (action === "approve" ? "Approved "
         : action === "reject" ? "Rejected "
         : action === "resume" ? "Resumed "
         : "Requested clarification on ") + what,
    });
    return true;
  };

  const handleApprove = async (row: Row, signed?: string | null) => {
    // A checklist still open is refused anyway; say so before asking for a
    // signature, not after it has been drawn.
    if (row.submission_id && !signed) {
      const { data } = await db.rpc("checklist_for", { p_submission: row.submission_id });
      const open = ((data ?? []) as { can_tick: boolean; state: string; items: { done: boolean }[] }[])
        .filter((t) => t.can_tick && t.state === "open")
        .reduce((n, t) => n + t.items.filter((i) => !i.done).length, 0);
      if (open > 0) {
        // The server's own words, and the row opened on the checklist, as a
        // refusal from the server would do.
        toast.error(`Tick the checklist first: ${open} item${open === 1 ? " is" : "s are"} still open`);
        if (expanded !== row.id) void toggleExpand(row);
        return;
      }
    }
    if (row.require_signature && !signed) {
      setSignature(null);
      setSigning(row);
      return;
    }
    if (!(await act(row, "approve", undefined, signed))) return;
    setSigning(null);
    // Approving can start the request that follows it for the approver
    // themselves — the telecom point of contact's NFA after a partner's
    // ticket. The database made that draft with the approval, so it is
    // safe whatever happens to this tab; take them straight into it
    // rather than leaving them to find it in My Submissions.
    if (row.submission_id) {
      const { data: next } = await db.from("form_submissions").select("id, form_template_id")
        .eq("parent_submission_id", row.submission_id).eq("status", "draft")
        .eq("submitted_by", currentUser.employee_id).order("submitted_at", { ascending: false }).limit(1);
      const draft = ((next ?? []) as { id: string; form_template_id: string }[])[0];
      if (draft) {
        toast.success("Approved. Its follow-up has been started for you: check it and submit.");
        void navigate({ to: "/forms/$formId", params: { formId: draft.form_template_id }, search: { draft: draft.id } });
        return;
      }
    }
    toast.success("Approved — it has moved to the next approver");
    fadeAndRemove(row.id);
  };

  // Resuming puts the step back to pending with you, so it stays in the
  // queue rather than leaving it — reload instead of fading out.
  const handleResume = async (row: Row) => {
    if (!(await act(row, "resume"))) return;
    toast.success("Resumed — it is back with you to decide");
    void load();
  };

  // Forwarding moves this step to somebody else and keeps its place in
  // the chain. Adding a reviewer inserts a step after this one and
  // shuffles the rest up — both are the database's job, because both
  // have to leave the chain walkable.
  const submitPerson = async () => {
    if (!modal) return;
    const to = personId.trim();
    if (!to) {
      toast.error("Choose somebody first");
      return;
    }
    // The trail and the confirmation should name the person, not the id
    // the dropdown happens to carry.
    const toName = people.find((e) => e.employee_id === to)?.name ?? to;
    setSubmitting(true);
    const { error } = modal.kind === "forward"
      ? await db.rpc("reassign_approval", {
          p_request_id: modal.row.id, p_to: to, p_comment: comment.trim() || null,
          p_actor: currentUser.employee_id,
        })
      : await db.rpc("add_reviewer", {
          p_request_id: modal.row.id, p_employee: to, p_deadline_days: 7,
          p_actor: currentUser.employee_id,
        });
    if (error) {
      toast.error(error.message);
      setSubmitting(false);
      return;
    }

    await db.from("activity_log").insert({
      actor_id: currentUser.employee_id,
      action: modal.kind === "forward" ? "reassigned" : "reviewer_added",
      entity_type: modal.row.subject_type ?? "form_submission",
      entity_id: modal.row.subject_id,
      detail: (modal.kind === "forward" ? "Forwarded to " : "Added " + toName + " as a reviewer on ")
        + (modal.kind === "forward" ? toName + " — " + (modal.row.subjectLabel ?? "a request")
                                    : (modal.row.subjectLabel ?? "a request")),
    });

    toast.success(modal.kind === "forward"
      ? "Forwarded — it is with " + toName + " now"
      : toName + " will review it first; it comes back to you after");
    // Both hand the step on for now: forwarding for good, a review until
    // the reviewer has passed it back.
    fadeAndRemove(modal.row.id);
    setModal(null);
    setComment("");
    setPersonId("");
    setSubmitting(false);
  };

  // Return and Ask both choose from the request's own chain.
  const openChainDialog = async (kind: "return" | "ask", row: Row) => {
    setComment("");
    setPersonId("");
    setChainRows([]);
    setModal({ kind, row });
    const { data } = await db
      .from("approval_requests")
      .select("id, approver_user_id, status, step_index, lane, lane_step")
      .eq("subject_id", row.subject_id ?? "")
      .order("step_index")
      .order("lane")
      .order("lane_step");
    setChainRows((data ?? []) as typeof chainRows);
  };

  const nameFor = (id: string | null | undefined) =>
    (id && people.find((p) => p.employee_id === id)?.name) || id || "Somebody";

  const submitChainDialog = async () => {
    if (!modal) return;
    if (!personId) {
      toast.error(modal.kind === "return" ? "Choose who to return it to" : "Choose who to ask");
      return;
    }
    if (!comment.trim()) {
      toast.error(modal.kind === "return" ? "Say what needs another look" : "Write the question");
      return;
    }
    setSubmitting(true);
    const { error } = modal.kind === "return"
      ? await returnToApprover(modal.row.id, personId, currentUser.employee_id, comment)
      : await askQuestion(modal.row.subject_id ?? "", personId, comment, currentUser.employee_id);
    setSubmitting(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    if (modal.kind === "return") {
      const target = chainRows.find((c) => c.id === personId);
      toast.success("Returned to " + nameFor(target?.approver_user_id) + " — it comes back to you after");
      fadeAndRemove(modal.row.id);
    } else {
      toast.success("Asked " + nameFor(personId) + " — the answer will appear on the request");
    }
    setModal(null);
    setComment("");
    setPersonId("");
  };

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

  const submitModal = async () => {
    if (!modal) return;
    if (modal.kind === "forward" || modal.kind === "reviewer") return submitPerson();
    if (modal.kind === "return" || modal.kind === "ask") return submitChainDialog();
    if (!comment.trim()) {
      toast.error("Please provide a reason");
      return;
    }
    setSubmitting(true);
    const action = modal.kind === "reject" ? "reject" : "clarification";
    const ok = await act(modal.row, action, comment);
    if (!ok) {
      setSubmitting(false);
      return;
    }
    toast.success(
      modal.kind === "reject"
        ? "Request rejected — the approvers above were not asked"
        : "Clarification requested — the request is on hold with you",
    );
    fadeAndRemove(modal.row.id);
    setModal(null);
    setComment("");
    setSubmitting(false);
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
            const isExpanded = expanded === r.id;
            const isRemoving = removing.has(r.id);
            const submissionVals = r.submission_id ? values[r.submission_id] : undefined;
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
                }}
              >
                <div
                  onClick={() => toggleExpand(r)}
                  className="flex items-center flex-wrap hover:bg-[#FBFCFD] cursor-pointer"
                  style={{ gap: 14, padding: "16px 20px" }}
                >
                  <span className="hidden md:flex items-center justify-center" style={{ width: 34, height: 34, borderRadius: "50%", background: "#F0F3F7", color: "#4A5668", fontSize: 11.5, fontWeight: 500, flexShrink: 0 }}>
                    {initials}
                  </span>
                  <div style={{ minWidth: 0, flex: "1 1 320px" }}>
                    <div className="flex items-center flex-wrap" style={{ gap: 8 }}>
                      <span style={{ fontSize: 14.5, fontWeight: 500, color: "#1B2230" }}>{r.formName || "Submission"}</span>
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
                        <button onClick={() => handleResume(r)} className="primary-action" style={{ ...chipBtn, border: 0, background: PRIMARY, color: "#FFFFFF", fontWeight: 500 }}>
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
                            <DropdownMenuItem onSelect={() => { setComment(""); setModal({ kind: "clarify", row: r }); }}>
                              <HelpCircle size={14} /> Clarify
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => {
                              setComment("");
                              setPersonId("");
                              setForwardOnly(null);
                              setModal({ kind: "forward", row: r });
                              void db.rpc("forward_candidates", { p_request: r.id }).then(({ data }) => {
                                const c = data as { restricted?: boolean; ids?: string[] } | null;
                                setForwardOnly(c?.restricted ? c.ids ?? [] : null);
                              });
                            }}>
                              <CornerUpRight size={14} /> Forward
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => { setComment(""); setPersonId(""); setModal({ kind: "reviewer", row: r }); }}>
                              <UserPlus size={14} /> Add reviewer
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => openChainDialog("return", r)}>
                              <Undo2 size={14} /> Return
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => openChainDialog("ask", r)}>
                              <MessageCircleQuestion size={14} /> Ask
                            </DropdownMenuItem>
                            {r.submission_id && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onSelect={() => void navigate({ to: "/status/$submissionId", params: { submissionId: r.submission_id! } })}>
                                  <ExternalLink size={14} /> Open the request
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                        <button
                          onClick={() => { setComment(""); setModal({ kind: "reject", row: r }); }}
                          className="hover:bg-[#FCF5F4]"
                          style={{ ...chipBtn, border: "1px solid #E3E8EF", background: "#FFFFFF", color: "#B4372D" }}
                        >
                          Reject
                        </button>
                        <button
                          onClick={() => handleApprove(r)}
                          className="primary-action"
                          style={{ ...chipBtn, border: 0, background: PRIMARY, color: "#FFFFFF", fontWeight: 500 }}
                        >
                          Approve
                        </button>
                      </>
                    )}
                    <button type="button" onClick={() => toggleExpand(r)} aria-expanded={isExpanded}
                      aria-label={isExpanded ? "Hide details" : "Show details"} title={isExpanded ? "Hide details" : "Show details"}
                      className="hidden md:inline-flex items-center justify-center hover:bg-[#F3F6FA]"
                      style={{ width: 28, height: 28, borderRadius: 7, border: 0, background: "transparent", color: "#8A94A3" }}>
                      {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div style={{ borderTop: "1px solid #F0F3F7", background: "#FBFCFD" }}>
                    {!submissionVals ? (
                      <div style={{ padding: "16px 20px", fontSize: 13.5, color: "#8A94A3" }}>Loading…</div>
                    ) : submissionVals.length === 0 ? (
                      <div style={{ padding: "16px 20px", fontSize: 13.5, color: "#8A94A3" }}>No values submitted.</div>
                    ) : (
                      <div style={{ padding: "4px 0 4px 48px" }}>
                        {submissionVals.map((v, i) => {
                          // Section headers have no meaningful value — render as divider
                          const isEmpty = v.value === null || v.value === "";
                          if (isEmpty) {
                            return (
                              <div key={i} style={{ padding: "12px 20px 4px", fontSize: 12.5, fontWeight: 500, color: "#1B2230", borderTop: i > 0 ? "1px solid #EDF1F5" : undefined, marginTop: i > 0 ? 4 : 0 }}>
                                {v.field_name}
                              </div>
                            );
                          }
                          return (
                            <div key={i} className="flex gap-4" style={{ padding: "8px 20px", borderBottom: "1px solid #F0F3F7", alignItems: "flex-start" }}>
                              <div style={{ width: 200, flexShrink: 0, fontSize: 12.5, color: "#5D6878", paddingTop: 1, lineHeight: 1.5 }}>
                                {v.field_name}
                              </div>
                              <div style={{ flex: 1, fontSize: 13.5, color: "#1B2230", lineHeight: 1.5, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                                {(() => {
                                  // A file question answers with the file,
                                  // not just the name it was uploaded as.
                                  const file = r.submission_id
                                    ? attachments[r.submission_id]?.find((a) => a.field_name === v.field_name)
                                    : undefined;
                                  return file ? <AttachmentLink file={file} /> : formatValue(v.value);
                                })()}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {r.submission_id && (
                      <ClearanceChecklist submissionId={r.submission_id} onlyMine
                        style={{ padding: "12px 20px 0 68px", borderTop: "1px solid #EDF1F5" }} />
                    )}
                    {r.submission_id && (
                      <div style={{ padding: "12px 20px 14px 68px", borderTop: "1px solid #EDF1F5" }}>
                        <Link to="/status/$submissionId" params={{ submissionId: r.submission_id }}
                          className="inline-flex items-center hover:underline" style={{ gap: 4, fontSize: 13, color: "#3A4FC0" }}>
                          View full timeline <ChevronRight size={13} strokeWidth={1.6} />
                        </Link>
                      </div>
                    )}
                  </div>
                )}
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

      <Dialog open={!!signing} onOpenChange={(o) => !o && setSigning(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>This step needs your signature</DialogTitle>
          </DialogHeader>
          <SignaturePad onChange={setSignature} />
          <DialogFooter>
            <button
              onClick={() => setSigning(null)}
              style={{ height: 34, padding: "0 14px", borderRadius: 8, fontSize: 13.5, color: "#344050", border: "1px solid #E3E8EF", background: "#FFFFFF" }}
            >
              Cancel
            </button>
            <button
              onClick={() => signing && handleApprove(signing, signature)}
              disabled={!signature}
              style={{ height: 34, padding: "0 14px", borderRadius: 8, fontSize: 13.5, fontWeight: 500, color: "#FFFFFF", border: 0, background: PRIMARY, opacity: signature ? 1 : 0.5 }}
            >
              Sign and approve
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!modal} onOpenChange={(o) => !o && setModal(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {modal?.kind === "reject" ? "Reason for rejection"
                : modal?.kind === "clarify" ? "What clarification is needed?"
                : modal?.kind === "forward" ? "Forward this step to somebody else"
                : modal?.kind === "return" ? "Return it to an earlier approver"
                : modal?.kind === "ask" ? "Ask another approver a question"
                : "Ask somebody to review it before you decide"}
            </DialogTitle>
          </DialogHeader>
          {(modal?.kind === "forward" || modal?.kind === "reviewer") && (
            <label className="flex flex-col gap-1">
              <span style={{ fontSize: 11.5, color: "#5D6878" }}>
                {modal?.kind === "forward" ? "Forward to" : "Reviewer"}
              </span>
              <select
                value={personId}
                onChange={(e) => setPersonId(e.target.value)}
                className="bg-white"
                style={{ height: 36, padding: "0 11px", fontSize: 13.5, border: "1px solid #E3E8EF", borderRadius: 8 }}
              >
                <option value="">Choose somebody…</option>
                {people
                  // Sending it to whoever already holds it does nothing.
                  .filter((e) => e.employee_id !== modal?.row.approver_user_id)
                  .filter((e) => modal?.kind !== "forward" || !forwardOnly || forwardOnly.includes(e.employee_id))
                  .map((e) => (
                    <option key={e.employee_id} value={e.employee_id}>
                      {e.name}
                      {e.designation ? ` — ${e.designation}` : ""}
                    </option>
                  ))}
              </select>
              <span style={{ fontSize: 11.5, color: "#8A94A3" }}>
                {modal?.kind === "forward"
                  ? forwardOnly
                    ? "This form forwards only within the reporting line: the people above and below whoever holds the step."
                    : "The step keeps its place in the chain; only who answers it changes."
                  : "They are asked first. It comes back to you once they have reviewed it."}
              </span>
            </label>
          )}
          {modal?.kind === "return" && (
            <label className="flex flex-col gap-1">
              <span style={{ fontSize: 11.5, color: "#5D6878" }}>Return to</span>
              <select
                value={personId}
                onChange={(e) => setPersonId(e.target.value)}
                className="bg-white"
                style={{ height: 36, padding: "0 11px", fontSize: 13.5, border: "1px solid #E3E8EF", borderRadius: 8 }}
              >
                <option value="">Choose somebody who already approved it…</option>
                {chainRows
                  .filter((c) => c.status === "approved")
                  .map((c) => (
                    <option key={c.id} value={c.id}>{nameFor(c.approver_user_id)}</option>
                  ))}
              </select>
              <span style={{ fontSize: 11.5, color: "#8A94A3" }}>
                {chainRows.some((c) => c.status === "approved")
                  ? "It goes back to them, and everyone after them approves it again in order — you included."
                  : "Nobody has approved this yet, so there is nobody to return it to."}
              </span>
            </label>
          )}
          {modal?.kind === "ask" && (
            <label className="flex flex-col gap-1">
              <span style={{ fontSize: 11.5, color: "#5D6878" }}>Ask</span>
              <select
                value={personId}
                onChange={(e) => setPersonId(e.target.value)}
                className="bg-white"
                style={{ height: 36, padding: "0 11px", fontSize: 13.5, border: "1px solid #E3E8EF", borderRadius: 8 }}
              >
                <option value="">Choose an approver on this request…</option>
                {Array.from(new Set(chainRows.map((c) => c.approver_user_id).filter(Boolean) as string[]))
                  .filter((id) => id !== currentUser.employee_id)
                  .map((id) => (
                    <option key={id} value={id}>{nameFor(id)}</option>
                  ))}
              </select>
              <span style={{ fontSize: 11.5, color: "#8A94A3" }}>
                The request does not wait: it is a question beside it. To ask the requester, use Clarify.
              </span>
            </label>
          )}
          {modal?.kind !== "reviewer" && <Textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            rows={4}
            placeholder={
              modal?.kind === "reject"
                ? "Explain why this request is being rejected…"
                : modal?.kind === "clarify" ? "Describe what needs to be clarified…"
                : modal?.kind === "return" ? "What needs another look?"
                : modal?.kind === "ask" ? "Your question"
                : "Why are you forwarding this? (optional)"
            }
          />}
          <DialogFooter>
            <button
              onClick={() => setModal(null)}
              style={{ height: 34, padding: "0 14px", borderRadius: 8, fontSize: 13.5, color: "#344050", border: "1px solid #E3E8EF", background: "#FFFFFF" }}
            >
              Cancel
            </button>
            <button
              onClick={submitModal}
              disabled={submitting}
              style={{
                height: 34, padding: "0 14px", borderRadius: 8, fontSize: 13.5, fontWeight: 500, color: "#FFFFFF", border: 0,
                background: modal?.kind === "reject" ? "#B4372D" : PRIMARY,
                opacity: submitting ? 0.6 : 1,
              }}
            >
              Confirm
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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
