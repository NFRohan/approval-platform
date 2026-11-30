import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { CheckCircle2, Download } from "lucide-react";
import { db } from "@/lib/db";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { StatusBadge } from "@/components/StatusBadge";
import { toCsv, downloadCsv } from "@/lib/csv";
import { fmtDateTime } from "@/lib/dates";

export const Route = createFileRoute("/approvals/history")({
  head: () => ({
    meta: [{ title: "Approval History · Admin Services Portal" }],
  }),
  component: HistoryPage,
});

type Row = {
  id: string;
  submission_id: string | null;
  status: string | null;
  acted_at: string | null;
  comment: string | null;
  formName?: string;
  submitterName?: string;
};

function fmt(iso?: string | null) {
  return fmtDateTime(iso);
}

const statusToBadge = (s: string | null) => {
  switch (s) {
    case "approved":
      return "completed" as const;
    case "rejected":
      return "rejected" as const;
    case "clarification":
      return "on_hold" as const;
    default:
      return "submitted" as const;
  }
};

function HistoryPage() {
  const { currentUser } = useCurrentUser();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      const { data: appr } = await db
        .from("approval_requests")
        .select("*")
        .eq("approver_user_id", currentUser.employee_id)
        // Acted on, which is narrower than "not pending". A rejection
        // lower down marks everything above it 'skipped' and leaves
        // acted_at null — those were never asked of this person, and
        // listing them here claimed they had dealt with them. 'waiting'
        // is excluded for the same reason.
        .in("status", ["approved", "rejected", "clarification"])
        .order("acted_at", { ascending: false });
      const list = (appr || []) as Row[];

      // Three round trips, not six: what each decision hangs off is read
      // together, then every form's and person's name together. Reads sent
      // in the same tick travel as one request (src/lib/db.ts).
      const none = Promise.resolve({ data: [] as any[], error: null });
      const subIds = Array.from(new Set(list.map((r) => r.submission_id).filter(Boolean) as string[]));
      // Notices and movement orders are decided here too; they have no
      // request, so they are named by what they are (not "Submission").
      const ids = (t: string) => Array.from(new Set(list.filter((r) => (r as { subject_type?: string }).subject_type === t).map((r) => (r as { subject_id?: string }).subject_id).filter(Boolean) as string[]));
      const noticeIds = ids("notice"), moveIds = ids("movement_order");
      const [{ data: subs }, { data: ns }, { data: ms }] = await Promise.all([
        subIds.length ? db.from("form_submissions").select("id, form_template_id, submitted_by, ref_number").in("id", subIds) : none,
        noticeIds.length ? db.from("notices").select("id, title, created_by").in("id", noticeIds) : none,
        moveIds.length ? db.from("movement_orders").select("id, ref_number, item_name, requester_id").in("id", moveIds) : none,
      ]);

      const formIds = Array.from(new Set((subs || []).map((s) => s.form_template_id).filter(Boolean) as string[]));
      const people = Array.from(new Set([
        ...(subs || []).map((s) => s.submitted_by),
        ...(ns ?? []).map((n) => n.created_by),
        ...(ms ?? []).map((m) => m.requester_id),
      ].filter(Boolean) as string[]));
      const [{ data: f }, { data: e }] = await Promise.all([
        formIds.length ? db.from("form_templates").select("id, name").in("id", formIds) : none,
        people.length ? db.from("employees").select("employee_id, name").in("employee_id", people) : none,
      ]);
      const formNameMap: Record<string, string> = {};
      (f || []).forEach((x) => (formNameMap[x.id] = x.name));
      const who: Record<string, string> = {};
      (e ?? []).forEach((x) => { who[x.employee_id] = x.name; });

      const subById: Record<string, { form_template_id: string | null; submitted_by: string | null; ref_number: string | null }> = {};
      (subs || []).forEach((s) => { subById[s.id] = s; });
      for (const r of list) {
        if (r.submission_id) {
          const s = subById[r.submission_id];
          (r as { reference?: string }).reference = s?.ref_number || undefined;
          r.formName = s?.form_template_id ? formNameMap[s.form_template_id] : undefined;
          r.submitterName = s?.submitted_by ? who[s.submitted_by] : undefined;
        }
        const sid = (r as { subject_id?: string }).subject_id;
        const n = (ns ?? []).find((x) => x.id === sid);
        const m = (ms ?? []).find((x) => x.id === sid);
        if (n) { r.formName = `Notice · ${n.title}`; r.submitterName = who[n.created_by ?? ""] ?? n.created_by ?? undefined; }
        if (m) { r.formName = `Movement order · ${m.ref_number ?? m.item_name ?? ""}`; r.submitterName = who[m.requester_id ?? ""] ?? m.requester_id ?? undefined; }
      }

      if (active) {
        setRows([...list]);
        setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [currentUser.employee_id]);

  function handleExportCsv() {
    // Dates as the screen writes them; each decision names its request.
    const out = rows.map((r) => ({ ...r, acted_at: r.acted_at ? fmtDateTime(r.acted_at) : "" }));
    const csv = toCsv(out, [
      { key: "formName", label: "Form Name" },
      { key: "submitterName", label: "Submitter" },
      { key: "status", label: "Status" },
      { key: "acted_at", label: "Acted At" },
      { key: "comment", label: "Comment" },
      { key: "reference" as keyof typeof out[number], label: "Reference" },
    ]);
    downloadCsv(`approval-history-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  }

  return (
    <div className="max-w-4xl mx-auto" style={{ padding: "32px 28px 56px" }}>
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1
            style={{
              fontSize: 26,
              fontWeight: 500,
              letterSpacing: "-0.02em",
              color: "#1B2230",
              margin: 0,
            }}
          >
            Approval History
          </h1>
          <p style={{ marginTop: 6, fontSize: 14, color: "#5D6878" }}>
            Requests you've already acted on.
          </p>
        </div>
        {rows.length > 0 && (
          <button
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-md shrink-0"
            style={{ padding: "8px 14px", fontSize: 13, background: "#fff", border: "1px solid #E3E8EF", color: "#344050", cursor: "pointer" }}
          >
            <Download size={13} /> Export CSV
          </button>
        )}
      </div>

      {loading ? (
        <div className="text-sm text-zinc-500">Loading…</div>
      ) : rows.length === 0 ? (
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
            <CheckCircle2 size={32} />
          </div>
          <div style={{ fontSize: 15, fontWeight: 500, color: "#8A94A3" }}>
            No approval history yet
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((r) => (
            <div
              key={r.id}
              className="rounded-xl bg-white"
              style={{ border: "1px solid #E3E8EF", padding: 18 }}
            >
              <div className="flex items-start justify-between gap-4">
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    style={{
                      fontSize: 15,
                      fontWeight: 500,
                      color: "#1B2230",
                      marginBottom: 6,
                    }}
                  >
                    {r.formName || "Submission"}
                  </div>
                  <div style={{ fontSize: 13, color: "#4A5668" }}>
                    Submitted by{" "}
                    <span style={{ fontWeight: 500, color: "#1B2230" }}>
                      {r.submitterName || "—"}
                    </span>
                  </div>
                  <div style={{ marginTop: 8, fontSize: 12, color: "#5D6878" }}>
                    Acted {fmt(r.acted_at)}
                  </div>
                  {r.comment && (
                    <div
                      style={{
                        marginTop: 10,
                        padding: 10,
                        background: "#FBFCFD",
                        border: "1px solid #F0F3F7",
                        borderRadius: 8,
                        fontSize: 13,
                        color: "#344050",
                      }}
                    >
                      "{r.comment}"
                    </div>
                  )}
                </div>
                <div className="shrink-0 flex flex-col items-end gap-2">
                  <StatusBadge status={statusToBadge(r.status)} size="sm" />
                  {r.submission_id && (
                    <Link
                      to="/status/$submissionId"
                      params={{ submissionId: r.submission_id }}
                      className="text-xs font-medium"
                      style={{ color: "#3A4FC0" }}
                    >
                      View timeline →
                    </Link>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
