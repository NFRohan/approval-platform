// src/routes/notices.$noticeId.tsx
import { HiddenGate } from "@/components/HiddenGate";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, useCallback } from "react";
import { toast } from "sonner";
import { db } from "@/lib/db";
import { actOnSubject, openStep } from "@/lib/chain";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { fmtDateTime } from "@/lib/dates";

export const Route = createFileRoute("/notices/$noticeId")({
  head: () => ({ meta: [{ title: "Notice · Admin Services Portal" }] }),
  // Switched off for now (src/lib/features.ts).
  component: () => <HiddenGate path="/notices"><NoticeDetailPage /></HiddenGate>,
});


type Notice = {
  id: string; title: string; content: string; category: string | null;
  status: string; created_by: string | null; current_approver_id: string | null; created_at: string;
};
type Comment = { id: string; author_id: string | null; text: string; created_at: string; authorName?: string };

function fmt(iso: string) {
  return fmtDateTime(iso);
}

function NoticeDetailPage() {
  const { noticeId } = Route.useParams();
  const { currentUser } = useCurrentUser();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [creatorName, setCreatorName] = useState("");
  const [loading, setLoading] = useState(true);
  const [commentText, setCommentText] = useState("");
  const [busy, setBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const { data: n } = await db.from("notices").select("*").eq("id", noticeId).maybeSingle();
    setNotice(n as Notice | null);
    if (n?.created_by) {
      const { data: emp } = await db.from("employees").select("name").eq("employee_id", n.created_by).maybeSingle();
      setCreatorName(emp?.name ?? n.created_by);
    }
    const { data: c } = await db.from("notice_comments").select("*").eq("notice_id", noticeId).order("created_at");
    const rows = (c ?? []) as Comment[];
    const authorIds = Array.from(new Set(rows.map((r) => r.author_id).filter(Boolean) as string[]));
    if (authorIds.length) {
      const { data: emps } = await db.from("employees").select("employee_id, name").in("employee_id", authorIds);
      const map: Record<string, string> = {};
      (emps ?? []).forEach((e) => { map[e.employee_id] = e.name; });
      rows.forEach((r) => { if (r.author_id) r.authorName = map[r.author_id]; });
    }
    setComments(rows);
    setLoading(false);
  }, [noticeId]);

  useEffect(() => { load(); }, [load]);

  async function handleApprove() {
    if (!notice || busy) return;
    setBusy(true);
    try {
      // Where this goes next is the chain's business, not this screen's.
      // What used to be here was a two-element array of employee ids that
      // had stopped existing, walked by index.
      const { error } = await actOnSubject("notice", notice.id, "approve", currentUser.employee_id);
      if (error) { toast.error("Failed to approve: " + error.message); return; }
      const isLastStep = !(await openStep("notice", notice.id));
      await db.from("activity_log").insert({
        actor_id: currentUser.employee_id,
        action: isLastStep ? "published" : "approved",
        entity_type: "notice",
        entity_id: notice.id,
        detail: isLastStep ? `Published notice "${notice.title}"` : `Approved notice "${notice.title}" (forwarded to next approver)`,
      });
      toast.success(isLastStep ? "Notice published" : "Approved — forwarded to next approver");
      load();
    } finally { setBusy(false); }
  }

  async function handleReject() {
    if (busy) return;
    if (!notice || !rejectReason.trim()) { toast.error("Please provide a reason"); return; }
    setBusy(true);
    try {
      const { error } = await actOnSubject("notice", notice.id, "reject", currentUser.employee_id, rejectReason);
      if (error) { toast.error("Failed to reject: " + error.message); return; }
      await db.from("activity_log").insert({
        actor_id: currentUser.employee_id,
        action: "rejected",
        entity_type: "notice",
        entity_id: notice.id,
        detail: `Rejected notice "${notice.title}": ${rejectReason.trim()}`,
      });
      setRejectOpen(false);
      setRejectReason("");
      toast.success("Notice rejected");
      load();
    } finally { setBusy(false); }
  }

  async function handleComment() {
    // Without this a fast double-click posted the same comment twice.
    if (!commentText.trim() || busy) return;
    setBusy(true);
    try {
      const { error } = await db.from("notice_comments").insert({
        notice_id: noticeId,
        author_id: currentUser.employee_id,
        text: commentText.trim(),
      });
      if (error) { toast.error("Failed to comment: " + error.message); return; }
      setCommentText("");
      load();
    } finally { setBusy(false); }
  }

  if (loading) return <div style={{ padding: 32, fontSize: 13, color: "#9A9AA3" }}>Loading…</div>;
  if (!notice) return <div style={{ padding: 32, fontSize: 13, color: "#9A9AA3" }}>Notice not found.</div>;

  const canApprove = notice.status === "pending" && notice.current_approver_id === currentUser.employee_id;

  return (
    <div className="max-w-2xl mx-auto" style={{ padding: "18px 28px 48px" }}>
      <div className="bg-white" style={{ border: "1px solid #EAEAEC", borderRadius: 16, boxShadow: "0 1px 2px rgba(16,16,24,0.04)", padding: 22 }}>
        <div className="flex items-center gap-2 mb-2">
          {notice.category && (
            <span style={{ fontSize: 12, fontWeight: 500, color: "#3F3F46", background: "#EEF4FB", borderRadius: 6, padding: "0 8px", lineHeight: "22px" }}>
              {notice.category}
            </span>
          )}
          <span style={{ fontSize: 12, color: "#9A9AA3" }}>{fmt(notice.created_at)}</span>
        </div>
        <h1 style={{ fontSize: 18, fontWeight: 500, letterSpacing: "-0.01em", color: "#0F0F12", margin: "0 0 6px" }}>{notice.title}</h1>
        <div style={{ fontSize: 12.5, color: "#6B6B76", marginBottom: 16 }}>Posted by {creatorName}</div>
        <p style={{ fontSize: 14, color: "#27272A", lineHeight: 1.6, whiteSpace: "pre-wrap", margin: 0 }}>{notice.content}</p>

        {canApprove && (
          <div className="flex gap-2 mt-5 pt-4" style={{ borderTop: "1px solid #F1F3F6" }}>
            <button onClick={handleApprove} disabled={busy} style={{ height: 36, padding: "0 16px", borderRadius: 9, fontSize: 13.5, fontWeight: 500, background: "linear-gradient(180deg, #3F3F46 0%, #1F1F22 100%)", color: "#fff", border: "none", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.12)", cursor: busy ? "not-allowed" : "pointer", opacity: busy ? 0.6 : 1 }}>
              Approve
            </button>
            <button onClick={() => setRejectOpen(true)} style={{ height: 36, padding: "0 14px", borderRadius: 9, fontSize: 13.5, fontWeight: 500, background: "#fff", color: "#B4372D", border: "1px solid #EAEAEC", cursor: "pointer" }}>
              Reject
            </button>
          </div>
        )}
      </div>

      {notice.status === "published" && (
        <div className="bg-white mt-4" style={{ border: "1px solid #EAEAEC", borderRadius: 16, boxShadow: "0 1px 2px rgba(16,16,24,0.04)", padding: "18px 20px" }}>
          <div style={{ fontSize: 14.5, fontWeight: 500, color: "#0F0F12", marginBottom: 12 }}>Comments</div>
          <div className="flex flex-col gap-3 mb-4">
            {comments.length === 0 ? (
              <div style={{ fontSize: 13.5, color: "#9A9AA3" }}>No comments yet.</div>
            ) : (
              comments.map((c) => (
                <div key={c.id} style={{ padding: "10px 12px", background: "#F2F4F7", border: "1px solid #F1F3F6", borderRadius: 10 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 500, color: "#0F0F12" }}>{c.authorName ?? c.author_id}</div>
                  <div style={{ fontSize: 13.5, color: "#27272A", marginTop: 3 }}>{c.text}</div>
                  <div style={{ fontSize: 12, color: "#9A9AA3", marginTop: 4 }}>{fmt(c.created_at)}</div>
                </div>
              ))
            )}
          </div>
          <div className="flex gap-2">
            <input
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="Ask a question or leave a comment…"
              style={{ flex: 1, minWidth: 0, height: 36, padding: "0 11px", fontSize: 13, border: "1px solid #EAEAEC", borderRadius: 9, color: "#0F0F12", boxSizing: "border-box" }}
              onKeyDown={(e) => { if (e.key === "Enter") handleComment(); }}
            />
            <button onClick={handleComment} disabled={busy} style={{ height: 36, padding: "0 16px", borderRadius: 9, fontSize: 13.5, fontWeight: 500, background: "linear-gradient(180deg, #3F3F46 0%, #1F1F22 100%)", color: "#fff", border: "none", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.12)", flexShrink: 0, cursor: busy ? "not-allowed" : "pointer", opacity: busy ? 0.6 : 1 }}>
              Post
            </button>
          </div>
        </div>
      )}

      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Reason for rejection</DialogTitle></DialogHeader>
          <Textarea value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} rows={4} placeholder="Explain why this notice is being rejected…" />
          <DialogFooter>
            <button onClick={() => setRejectOpen(false)} style={{ height: 36, padding: "0 14px", borderRadius: 9, fontSize: 13.5, background: "#fff", color: "#27272A", border: "1px solid #EAEAEC", cursor: "pointer" }}>Cancel</button>
            <button onClick={handleReject} disabled={busy} style={{ height: 36, padding: "0 16px", borderRadius: 9, fontSize: 13.5, fontWeight: 500, background: "#B4372D", color: "#fff", border: "none", cursor: busy ? "not-allowed" : "pointer", opacity: busy ? 0.6 : 1 }}>Confirm</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
