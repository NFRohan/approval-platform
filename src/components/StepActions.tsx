// =====================================================================
// Acting on an approval step — from the queue or from the request itself.
//
// Approve, reject, ask the requester to clarify, resume, forward, add a
// reviewer, return to an earlier approver, or ask another approver: the
// same seven things, with the same rules, wherever the approver is. They
// lived in the queue alone, so an approver who opened the request to read
// it had to go back to the queue to decide; the design has them on the
// request page too. What a page does once it is done — fade the row,
// go back to the queue — is the page's business (onDone).
//
// None of it decides anything: the database checks every action (whose
// turn, delegation, the checklist, the reporting line) and refuses.
// =====================================================================

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { CornerUpRight, HelpCircle, MessageCircleQuestion, Undo2, UserPlus } from "lucide-react";
import { db } from "@/lib/db";
import { askQuestion, returnToApprover } from "@/lib/chain";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { SignaturePad } from "@/components/SignaturePad";
import { PRIMARY } from "@/components/admin/kit";

/** The step being acted on, as either page knows it. */
export type StepRef = {
  id: string;
  submission_id: string | null;
  subject_id: string | null;
  subject_type: string | null;
  approver_user_id: string | null;
  require_signature?: boolean | null;
  /** How the trail names it: "Gate Pass · AMS-2026-00043". */
  label?: string;
};

export type Outcome = "approved" | "rejected" | "clarification" | "resumed" | "forwarded" | "reviewer" | "returned" | "asked";
type Kind = "reject" | "clarify" | "forward" | "reviewer" | "return" | "ask";

const field: React.CSSProperties = { height: 36, padding: "0 11px", fontSize: 13.5, border: "1px solid #E3E8EF", borderRadius: 8, background: "#FFFFFF" };
const plainBtn: React.CSSProperties = { height: 34, padding: "0 14px", borderRadius: 8, fontSize: 13.5, color: "#344050", border: "1px solid #E3E8EF", background: "#FFFFFF" };
const primaryBtn: React.CSSProperties = { height: 34, padding: "0 14px", borderRadius: 8, fontSize: 13.5, fontWeight: 500, color: "#FFFFFF", border: 0, background: PRIMARY };

export function useStepActions({
  onDone,
  onChecklistOpen,
}: {
  /** The step has moved on, or changed: the page decides what follows. */
  onDone: (step: StepRef, outcome: Outcome) => void;
  /** Approving was refused for an open checklist: show it. */
  onChecklistOpen?: (step: StepRef) => void;
}) {
  const { currentUser } = useCurrentUser();
  const navigate = useNavigate();
  const [modal, setModal] = useState<{ kind: Kind; row: StepRef } | null>(null);
  const [comment, setComment] = useState("");
  const [personId, setPersonId] = useState("");
  const [people, setPeople] = useState<{ employee_id: string; name: string; designation: string | null }[]>([]);
  // Who a step may be forwarded to, where its form keeps forwarding inside
  // the approver's reporting line; null where anybody will do.
  const [forwardOnly, setForwardOnly] = useState<string[] | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // The rest of the chain the open dialog is about: who already approved
  // (somebody to return it to) and who else is on it (somebody to ask).
  const [chainRows, setChainRows] = useState<{ id: string; approver_user_id: string | null; status: string | null }[]>([]);
  // A step that asks for a signature opens the pad instead of approving.
  const [signing, setSigning] = useState<StepRef | null>(null);
  const [signature, setSignature] = useState<string | null>(null);

  // Everyone who could be forwarded to or added as a reviewer.
  useEffect(() => {
    void db.from("employees").select("employee_id, name, designation").order("name")
      .then(({ data }) => setPeople((data ?? []) as typeof people));
  }, []);

  const nameFor = (id: string | null | undefined) =>
    (id && people.find((p) => p.employee_id === id)?.name) || id || "Somebody";

  // One way to act on a step, whatever kind of thing it is attached to.
  // The transition is the database's: marking the step, opening the next
  // and moving the subject's status are writes that have to agree, and
  // whether it is even this approver's turn is not the browser's question.
  const act = async (row: StepRef, action: "approve" | "reject" | "clarification" | "resume", note?: string, signed?: string | null) => {
    const { error } = await db.rpc("act_on_approval", {
      p_request_id: row.id,
      p_action: action,
      p_comment: note?.trim() || null,
      // Acting for a delegator is still acting as yourself: the database
      // checks that this person holds a delegation covering the step.
      p_actor: currentUser.employee_id,
      p_signature: signed ?? null,
    });
    if (error) {
      toast.error(error.message.charAt(0).toUpperCase() + error.message.slice(1));
      if (/checklist/i.test(error.message)) onChecklistOpen?.(row);
      return false;
    }
    const what = row.label ?? "a request";
    await db.from("activity_log").insert({
      actor_id: currentUser.employee_id,
      action: action === "approve" ? "approved" : action === "reject" ? "rejected" : action === "resume" ? "resumed" : "clarification_requested",
      entity_type: row.subject_type ?? "form_submission",
      entity_id: row.subject_id,
      detail: (action === "approve" ? "Approved " : action === "reject" ? "Rejected " : action === "resume" ? "Resumed " : "Requested clarification on ") + what,
    });
    return true;
  };

  // The step being approved. A second click while the first is on its
  // way does nothing; the button says it is working.
  const [approving, setApproving] = useState<string | null>(null);
  const approvingRef = useRef<string | null>(null);
  const approve = async (row: StepRef, signed?: string | null) => {
    if (approvingRef.current) return;
    approvingRef.current = row.id;
    setApproving(row.id);
    try {
      await approveOnce(row, signed);
    } finally {
      approvingRef.current = null;
      setApproving(null);
    }
  };
  const approveOnce = async (row: StepRef, signed?: string | null) => {
    // A checklist still open is refused anyway; say so before asking for a
    // signature, not after it has been drawn.
    if (row.submission_id && !signed) {
      const { data } = await db.rpc("checklist_for", { p_submission: row.submission_id });
      const open = ((data ?? []) as { can_tick: boolean; state: string; items: { done: boolean }[] }[])
        .filter((t) => t.can_tick && t.state === "open")
        .reduce((n, t) => n + t.items.filter((i) => !i.done).length, 0);
      if (open > 0) {
        toast.error(`Tick the checklist first: ${open} item${open === 1 ? " is" : "s are"} still open`);
        onChecklistOpen?.(row);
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
    // safe whatever happens to this tab; take them straight into it.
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
    onDone(row, "approved");
  };

  // Resuming puts the step back to pending with you.
  const resume = async (row: StepRef) => {
    if (!(await act(row, "resume"))) return;
    toast.success("Resumed — it is back with you to decide");
    onDone(row, "resumed");
  };

  /** Open one of the dialogs: reject, clarify, forward, add a reviewer, return, ask. */
  const open = async (kind: Kind, row: StepRef) => {
    setComment("");
    setPersonId("");
    setModal({ kind, row });
    if (kind === "forward") {
      setForwardOnly(null);
      void db.rpc("forward_candidates", { p_request: row.id }).then(({ data }) => {
        const c = data as { restricted?: boolean; ids?: string[] } | null;
        setForwardOnly(c?.restricted ? c.ids ?? [] : null);
      });
    }
    if (kind === "return" || kind === "ask") {
      setChainRows([]);
      const { data } = await db.from("approval_requests")
        .select("id, approver_user_id, status, step_index, lane, lane_step")
        .eq("subject_id", row.subject_id ?? "")
        .order("step_index").order("lane").order("lane_step");
      setChainRows((data ?? []) as typeof chainRows);
    }
  };

  const close = () => { setModal(null); setComment(""); setPersonId(""); setSubmitting(false); };

  // Forwarding moves this step to somebody else and keeps its place in the
  // chain; adding a reviewer inserts a step before it comes back.
  const submitPerson = async (m: { kind: Kind; row: StepRef }) => {
    const to = personId.trim();
    if (!to) { toast.error("Choose somebody first"); return; }
    const toName = people.find((e) => e.employee_id === to)?.name ?? to;
    setSubmitting(true);
    const { error } = m.kind === "forward"
      ? await db.rpc("reassign_approval", { p_request_id: m.row.id, p_to: to, p_comment: comment.trim() || null, p_actor: currentUser.employee_id })
      : await db.rpc("add_reviewer", { p_request_id: m.row.id, p_employee: to, p_deadline_days: 7, p_actor: currentUser.employee_id });
    if (error) { toast.error(error.message); setSubmitting(false); return; }
    await db.from("activity_log").insert({
      actor_id: currentUser.employee_id,
      action: m.kind === "forward" ? "reassigned" : "reviewer_added",
      entity_type: m.row.subject_type ?? "form_submission",
      entity_id: m.row.subject_id,
      detail: m.kind === "forward"
        ? "Forwarded to " + toName + " — " + (m.row.label ?? "a request")
        : "Added " + toName + " as a reviewer on " + (m.row.label ?? "a request"),
    });
    toast.success(m.kind === "forward" ? "Forwarded — it is with " + toName + " now" : toName + " will review it first; it comes back to you after");
    close();
    onDone(m.row, m.kind === "forward" ? "forwarded" : "reviewer");
  };

  const submitChain = async (m: { kind: Kind; row: StepRef }) => {
    if (!personId) { toast.error(m.kind === "return" ? "Choose who to return it to" : "Choose who to ask"); return; }
    if (!comment.trim()) { toast.error(m.kind === "return" ? "Say what needs another look" : "Write the question"); return; }
    setSubmitting(true);
    const { error } = m.kind === "return"
      ? await returnToApprover(m.row.id, personId, currentUser.employee_id, comment)
      : await askQuestion(m.row.subject_id ?? "", personId, comment, currentUser.employee_id);
    setSubmitting(false);
    if (error) { toast.error(error.message); return; }
    if (m.kind === "return") {
      const target = chainRows.find((c) => c.id === personId);
      toast.success("Returned to " + nameFor(target?.approver_user_id) + " — it comes back to you after");
    } else {
      toast.success("Asked " + nameFor(personId) + " — the answer will appear on the request");
    }
    close();
    onDone(m.row, m.kind === "return" ? "returned" : "asked");
  };

  const submit = async () => {
    if (!modal) return;
    if (modal.kind === "forward" || modal.kind === "reviewer") return submitPerson(modal);
    if (modal.kind === "return" || modal.kind === "ask") return submitChain(modal);
    if (!comment.trim()) { toast.error("Please provide a reason"); return; }
    setSubmitting(true);
    const ok = await act(modal.row, modal.kind === "reject" ? "reject" : "clarification", comment);
    if (!ok) { setSubmitting(false); return; }
    toast.success(modal.kind === "reject"
      ? "Request rejected — the approvers above were not asked"
      : "Clarification requested — the request is on hold with you");
    const m = modal;
    close();
    onDone(m.row, m.kind === "reject" ? "rejected" : "clarification");
  };

  const dialogs: ReactNode = (
    <>
      <Dialog open={!!signing} onOpenChange={(o) => !o && setSigning(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>This step needs your signature</DialogTitle></DialogHeader>
          <SignaturePad onChange={setSignature} />
          <DialogFooter>
            <button onClick={() => setSigning(null)} style={plainBtn}>Cancel</button>
            <button onClick={() => signing && approve(signing, signature)} disabled={!signature || !!approving} style={{ ...primaryBtn, opacity: signature && !approving ? 1 : 0.5 }}>
              {approving ? "Approving…" : "Sign and approve"}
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
              <span style={{ fontSize: 12.5, color: "#5D6878" }}>{modal?.kind === "forward" ? "Forward to" : "Reviewer"}</span>
              <select value={personId} onChange={(e) => setPersonId(e.target.value)} style={field}>
                <option value="">Choose somebody…</option>
                {people
                  // Sending it to whoever already holds it does nothing.
                  .filter((e) => e.employee_id !== modal?.row.approver_user_id)
                  .filter((e) => modal?.kind !== "forward" || !forwardOnly || forwardOnly.includes(e.employee_id))
                  .map((e) => (
                    <option key={e.employee_id} value={e.employee_id}>{e.name}{e.designation ? ` — ${e.designation}` : ""}</option>
                  ))}
              </select>
              <span style={{ fontSize: 12, color: "#8A94A3" }}>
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
              <span style={{ fontSize: 12.5, color: "#5D6878" }}>Return to</span>
              <select value={personId} onChange={(e) => setPersonId(e.target.value)} style={field}>
                <option value="">Choose somebody who already approved it…</option>
                {chainRows.filter((c) => c.status === "approved").map((c) => (
                  <option key={c.id} value={c.id}>{nameFor(c.approver_user_id)}</option>
                ))}
              </select>
              <span style={{ fontSize: 12, color: "#8A94A3" }}>
                {chainRows.some((c) => c.status === "approved")
                  ? "It goes back to them, and everyone after them approves it again in order — you included."
                  : "Nobody has approved this yet, so there is nobody to return it to."}
              </span>
            </label>
          )}
          {modal?.kind === "ask" && (
            <label className="flex flex-col gap-1">
              <span style={{ fontSize: 12.5, color: "#5D6878" }}>Ask</span>
              <select value={personId} onChange={(e) => setPersonId(e.target.value)} style={field}>
                <option value="">Choose an approver on this request…</option>
                {Array.from(new Set(chainRows.map((c) => c.approver_user_id).filter(Boolean) as string[]))
                  .filter((id) => id !== currentUser.employee_id)
                  .map((id) => <option key={id} value={id}>{nameFor(id)}</option>)}
              </select>
              <span style={{ fontSize: 12, color: "#8A94A3" }}>
                The request does not wait: it is a question beside it. To ask the requester, use Clarify.
              </span>
            </label>
          )}
          {modal?.kind !== "reviewer" && (
            <Textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={4}
              placeholder={
                modal?.kind === "reject" ? "Explain why this request is being rejected…"
                  : modal?.kind === "clarify" ? "Describe what needs to be clarified…"
                  : modal?.kind === "return" ? "What needs another look?"
                  : modal?.kind === "ask" ? "Your question"
                  : "Why are you forwarding this? (optional)"
              }
            />
          )}
          <DialogFooter>
            <button onClick={() => setModal(null)} style={plainBtn}>Cancel</button>
            <button onClick={submit} disabled={submitting}
              style={{ ...primaryBtn, background: modal?.kind === "reject" ? "#B4372D" : PRIMARY, opacity: submitting ? 0.6 : 1 }}>
              Confirm
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );

  return { approve, approving, resume, open, dialogs, nameFor };
}

/** The quieter five, as items of a "⋯" or "More actions" menu. */
export function StepMenuItems({ step, open }: { step: StepRef; open: (kind: Kind, row: StepRef) => void }) {
  return (
    <>
      <DropdownMenuItem onSelect={() => void open("clarify", step)}><HelpCircle size={14} /> Clarify</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => void open("forward", step)}><CornerUpRight size={14} /> Forward</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => void open("reviewer", step)}><UserPlus size={14} /> Add reviewer</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => void open("return", step)}><Undo2 size={14} /> Return</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => void open("ask", step)}><MessageCircleQuestion size={14} /> Ask</DropdownMenuItem>
    </>
  );
}
