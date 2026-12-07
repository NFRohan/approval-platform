// The notice form and the notice board's "New notice" button.
// Kept out of the route files: TanStack's code splitter moves a route's
// component into its own chunk, so anything else a route file exports that
// uses it breaks once built (the button threw "NewNoticePage is not defined").
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { db } from "@/lib/db";
import { startChain } from "@/lib/chain";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { Plus } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const CATEGORIES = ["General", "Policy", "Event", "IT", "HR"];

const inputStyle: React.CSSProperties = {
  width: "100%", height: 36, padding: "0 11px", fontSize: 13, border: "1px solid #EAEAEC",
  borderRadius: 9, background: "#fff", color: "#0F0F12", boxSizing: "border-box", fontFamily: "inherit",
};

// The notice board's "New notice" button: the form opens in a dialog
// (.notice-modal in redesign.css hides the page heading and card chrome).
// The /notices/new route still renders the same form as a page.
export function NoticeCreateButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="primary-action inline-flex items-center"
        style={{ gap: 7, height: 38, padding: "0 16px", borderRadius: 10, fontSize: 13.5, fontWeight: 500, background: "#1F1F22", color: "#fff", border: "none", cursor: "pointer" }}
      >
        <Plus size={15} /> New notice
      </button>
      <Dialog open={open} onOpenChange={(o) => setOpen(!!o)}>
        <DialogContent className="deleg-modal notice-modal" style={{ maxWidth: 640, borderRadius: 20, border: 0, maxHeight: "calc(100vh - 48px)", overflowY: "auto" }}>
          <DialogHeader>
            <DialogTitle>New notice</DialogTitle>
            <DialogDescription>{null}</DialogDescription>
          </DialogHeader>
          <NewNoticeForm />
        </DialogContent>
      </Dialog>
    </>
  );
}

export function NewNoticeForm() {
  const { currentUser } = useCurrentUser();
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [mayPost, setMayPost] = useState<boolean | null>(null);
  useEffect(() => { void db.rpc("may_post_notice", {}).then(({ data }) => setMayPost(data === true)); }, [currentUser.employee_id]);

  async function handleSubmit() {
    if (!title.trim()) { toast.error("Title is required"); return; }
    if (!content.trim()) { toast.error("Content is required"); return; }
    setSaving(true);
    const { data, error } = await db
      .from("notices")
      .insert({
        title: title.trim(),
        content: content.trim(),
        category,
        status: "pending",
        created_by: currentUser.employee_id,
      })
      .select("id")
      .single();
    if (error || !data) {
      toast.error("Failed to create notice: " + (error?.message ?? "unknown"));
      setSaving(false);
      return;
    }
    // The chain decides who sees it first, and sets current_approver_id
    // as it goes.
    const { error: chainErr } = await startChain("notice", data.id);
    if (chainErr) toast.error("Created, but approvals were not set up: " + chainErr.message);

    await db.from("activity_log").insert({
      actor_id: currentUser.employee_id,
      action: "created",
      entity_type: "notice",
      entity_id: data.id,
      detail: `Created notice "${title.trim()}"`,
    });
    setSaving(false);
    toast.success("Notice submitted for approval");
    navigate({ to: "/notices/$noticeId", params: { noticeId: data.id } });
  }

  if (mayPost === false) {
    return (
      <div className="max-w-xl mx-auto text-center" style={{ padding: "64px 24px" }}>
        <div style={{ fontSize: 16, fontWeight: 500, color: "#0F0F12" }}>Notices are posted by HR and leadership</div>
        <p style={{ fontSize: 13.5, color: "#6B6B76", lineHeight: 1.55, margin: "6px 0 16px" }}>
          HR, department heads, CXOs and administrators post notices; each is approved before it is published.
        </p>
        <Link to="/notices" className="inline-flex items-center" style={{ height: 36, padding: "0 14px", borderRadius: 9, fontSize: 13.5, fontWeight: 500, background: "#fff", border: "1px solid #EAEAEC", color: "#27272A", textDecoration: "none" }}>Back to the notice board</Link>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto" style={{ padding: "18px 28px 48px" }}>
      <div className="mb-5" style={{ padding: "4px 2px 0" }}>
        <h1 style={{ fontSize: 15, fontWeight: 500, letterSpacing: "-0.01em", color: "#0F0F12", margin: 0 }}>New Notice</h1>
        <p style={{ marginTop: 4, fontSize: 13.5, color: "#6B6B76" }}>Each notice is approved before it is published on the board.</p>
      </div>
      <div className="flex flex-col gap-4 bg-white" style={{ padding: 20, border: "1px solid #EAEAEC", borderRadius: 16, boxShadow: "0 1px 2px rgba(16,16,24,0.04)" }}>
        <label className="flex flex-col gap-1.5">
          <span style={{ fontSize: 13, fontWeight: 500, color: "#0F0F12" }}>Title</span>
          <input style={inputStyle} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Office closed for public holiday" />
        </label>
        <label className="flex flex-col gap-1.5">
          <span style={{ fontSize: 13, fontWeight: 500, color: "#0F0F12" }}>Category</span>
          <select style={inputStyle} value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          <span style={{ fontSize: 13, fontWeight: 500, color: "#0F0F12" }}>Content</span>
          <textarea style={{ ...inputStyle, height: "auto", padding: "9px 11px", resize: "vertical" }} rows={6} value={content} onChange={(e) => setContent(e.target.value)} />
        </label>
        <button
          onClick={handleSubmit}
          disabled={saving}
          className="inline-flex items-center justify-center"
          style={{ height: 36, padding: "0 16px", borderRadius: 9, fontSize: 13.5, fontWeight: 500, background: "linear-gradient(180deg, #3F3F46 0%, #1F1F22 100%)", color: "#fff", border: "none", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.12)", cursor: saving ? "not-allowed" : "pointer", opacity: saving ? 0.6 : 1, alignSelf: "flex-start" }}
        >
          {saving ? "Submitting…" : "Submit for Approval"}
        </button>
      </div>
    </div>
  );
}
