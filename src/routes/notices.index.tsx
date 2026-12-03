import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Megaphone, Plus } from "lucide-react";
import { db } from "@/lib/db";
import { TabBar } from "@/components/admin/design";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { fmtDate } from "@/lib/dates";

export const Route = createFileRoute("/notices/")({
  head: () => ({ meta: [{ title: "Notice Board · Admin Services Portal" }] }),
  component: NoticeBoardPage,
});


type Notice = {
  id: string;
  title: string;
  content: string;
  category: string | null;
  status: string;
  created_by: string | null;
  current_approver_id: string | null;
  created_at: string;
};

function fmt(iso: string) {
  return fmtDate(iso);
}

function NoticeBoardPage() {
  const { currentUser } = useCurrentUser();
  const [notices, setNotices] = useState<Notice[]>([]);
  const [loading, setLoading] = useState(true);
  // Leadership and administrators post notices (the database decides).
  const [mayPost, setMayPost] = useState(false);
  useEffect(() => { void db.rpc("may_post_notice", {}).then(({ data }) => setMayPost(data === true)); }, [currentUser.employee_id]);
  const [category, setCategory] = useState("all");

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      const { data } = await db.from("notices").select("*").order("created_at", { ascending: false });
      if (active) {
        setNotices((data ?? []) as Notice[]);
        setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const pendingForMe = notices.filter((n) => n.status === "pending" && n.current_approver_id === currentUser.employee_id);
  const published = notices.filter((n) => n.status === "published" && (category === "all" || n.category === category));
  const categories = Array.from(new Set(notices.filter((n) => n.status === "published").map((n) => n.category).filter(Boolean) as string[]));

  return (
    <div className="max-w-4xl mx-auto" style={{ padding: "18px 28px 48px" }}>
      <div className="flex items-center justify-between mb-5 flex-wrap gap-3" style={{ padding: "4px 2px 0" }}>
        <div>
          <h1 style={{ fontSize: 15, fontWeight: 500, letterSpacing: "-0.01em", color: "#0F0F12", margin: 0 }}>Notice Board</h1>
          <p style={{ marginTop: 4, fontSize: 13.5, color: "#6B6B76" }}>Company-wide announcements and updates.</p>
        </div>
        {mayPost && (
          <Link
            to="/notices/new"
            className="inline-flex items-center gap-1.5"
            style={{ height: 36, padding: "0 16px", borderRadius: 9, fontSize: 13.5, fontWeight: 500, background: "linear-gradient(180deg, #45577A 0%, #344462 100%)", color: "#fff", border: "none", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.12)", textDecoration: "none" }}
          >
            <Plus size={14} /> New Notice
          </Link>
        )}
      </div>

      {loading ? (
        <div style={{ fontSize: 13.5, color: "#9A9AA3" }}>Loading…</div>
      ) : (
        <>
          {pendingForMe.length > 0 && (
            <div className="mb-6">
              <div style={{ fontSize: 14.5, fontWeight: 500, color: "#0F0F12", marginBottom: 10 }}>
                Pending Your Approval <span style={{ fontSize: 12.5, fontWeight: 400, color: "#9A9AA3", fontVariantNumeric: "tabular-nums" }}>{pendingForMe.length}</span>
              </div>
              <div className="flex flex-col gap-2">
                {pendingForMe.map((n) => (
                  <Link
                    key={n.id}
                    to="/notices/$noticeId"
                    params={{ noticeId: n.id }}
                    className="flex items-center gap-3"
                    style={{ padding: "12px 16px", background: "#F2F7FE", border: "1px solid #D3E3F8", borderRadius: 12, textDecoration: "none" }}
                  >
                    <Megaphone size={15} style={{ color: "#D9534A", flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 500, color: "#0F0F12" }}>{n.title}</div>
                      <div style={{ fontSize: 12.5, color: "#33557F", marginTop: 2 }}>Submitted {fmt(n.created_at)} · waiting for you</div>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}

          <div className="mb-4" style={{ display: "flex" }}>
            <TabBar
              label="Notice categories"
              value={category}
              onChange={setCategory}
              tabs={[
                { id: "all", label: "All", count: notices.filter((n) => n.status === "published").length },
                ...categories.map((c) => ({ id: c, label: c, count: notices.filter((n) => n.status === "published" && n.category === c).length })),
              ]}
            />
          </div>

          {published.length === 0 ? (
            <div className="text-center" style={{ padding: "64px 24px", border: "1px dashed #EAEAEC", borderRadius: 16, color: "#9A9AA3", fontSize: 13.5 }}>
              No published notices yet.
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {published.map((n) => (
                <Link
                  key={n.id}
                  to="/notices/$noticeId"
                  params={{ noticeId: n.id }}
                  className="flex items-start gap-3 bg-white"
                  style={{ padding: "16px 18px", border: "1px solid #E3E8EF", borderRadius: 16, boxShadow: "0 1px 2px rgba(16,16,24,0.04)", textDecoration: "none" }}
                >
                  <span className="inline-flex items-center justify-center" style={{ width: 34, height: 34, borderRadius: 10, background: "#EFF3F9", color: "#3F6399", flexShrink: 0 }}>
                    <Megaphone size={15} />
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="flex items-center gap-2">
                      <span style={{ fontSize: 14.5, fontWeight: 500, color: "#0F0F12", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{n.title}</span>
                      {n.category && <span style={{ marginLeft: "auto", flexShrink: 0, padding: "0 8px", lineHeight: "22px", fontSize: 12, borderRadius: 6, background: "#EFF3F9", color: "#3F6399" }}>{n.category}</span>}
                    </div>
                    <div style={{ fontSize: 13.5, color: "#6B6B76", marginTop: 3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{n.content}</div>
                    <div style={{ fontSize: 12, color: "#9A9AA3", marginTop: 6 }}>{fmt(n.created_at)}</div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
