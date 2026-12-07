import { approvalSteps } from "@/lib/steps";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Fragment, useEffect, useState } from "react";
import { ChevronRight, CircleCheck, CircleQuestionMark, CircleX, Download, Search } from "lucide-react";
import { db } from "@/lib/db";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { ApprovalsTabs } from "@/components/ApprovalsTabs";
import { CARD } from "@/components/admin/kit";
import { toCsv, downloadCsv } from "@/lib/csv";
import { fmtDateTime } from "@/lib/dates";

// The dashboard's figures open this list already narrowed: ?filter=approved
// or ?filter=late, and ?days=90 for the window the figure counts.
type HistorySearch = { filter?: "approved" | "rejected" | "clarification" | "late"; days?: number };
export const Route = createFileRoute("/approvals/history")({
  validateSearch: (s: Record<string, unknown>): HistorySearch => ({
    filter: ["approved", "rejected", "clarification", "late"].includes(String(s.filter)) ? (s.filter as HistorySearch["filter"]) : undefined,
    days: Number(s.days) > 0 ? Math.min(Number(s.days), 3650) : undefined,
  }),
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
  deadline_at?: string | null;
  reference?: string;
  formName?: string;
  submitterName?: string;
};

function HistoryPage() {
  const { currentUser } = useCurrentUser();
  const search = Route.useSearch();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  // Steps still waiting on me past their deadline: the dashboard's "Missed
  // deadline" counts them too, and they are not history yet.
  const [overdueNow, setOverdueNow] = useState(0);
  useEffect(() => {
    void approvalSteps().select("id, deadline_at").eq("approver_user_id", currentUser.employee_id)
      .in("status", ["pending", "clarification"])
      .then(({ data }) => setOverdueNow(((data ?? []) as { deadline_at: string | null }[])
        .filter((r) => r.deadline_at && new Date(r.deadline_at).getTime() < Date.now()).length));
  }, [currentUser.employee_id]);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      const { data: appr } = await approvalSteps()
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
          r.reference = s?.ref_number || undefined;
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

  return <HistoryView rows={rows} loading={loading} onExport={handleExportCsv} initialFilter={search.filter} initialDays={search.days} overdueNow={overdueNow} />;
}

// Day buckets for the list, as the designer grouped it.
function histDay(iso: string | null) {
  if (!iso) return "Earlier";
  const d = new Date(iso), now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = (day(now) - day(d)) / 864e5;
  if (diff < 1) return "Today";
  if (diff < 2) return "Yesterday";
  if (diff < 7) return "This week";
  if (diff < 31) return "This month";
  return d.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
}

// The time for the last two days, the date before that.
function histTime(iso: string | null) {
  if (!iso) return "—";
  const d = new Date(iso), diff = (Date.now() - d.getTime()) / 864e5;
  return diff < 2
    ? d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

const DECISION: Record<string, { label: string; icon: typeof CircleCheck; fg: string; bg: string }> = {
  approved: { label: "Approved", icon: CircleCheck, fg: "#1F6B3F", bg: "#E7F6EC" },
  rejected: { label: "Rejected", icon: CircleX, fg: "#B4372D", bg: "#FCEDEB" },
  clarification: { label: "Asked to clarify", icon: CircleQuestionMark, fg: "#844506", bg: "#FEF0DC" },
};

const PAGE = 40;

function HistoryView({ rows: allRows, loading, onExport, initialFilter, initialDays, overdueNow = 0 }: {
  rows: Row[]; loading: boolean; onExport: () => void; initialFilter?: string; initialDays?: number; overdueNow?: number;
}) {
  const [filter, setFilter] = useState(initialFilter ?? "all");
  // A window of days, from the dashboard; cleared with its pill.
  const [days, setDays] = useState<number | undefined>(initialDays);
  const rows = days ? allRows.filter((x) => x.acted_at && new Date(x.acted_at).getTime() >= Date.now() - days * 864e5) : allRows;
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(PAGE);

  // Decided after the step's deadline? Null when either date is missing.
  const lateOf = (x: Row) => (x.deadline_at && x.acted_at ? new Date(x.acted_at).getTime() > new Date(x.deadline_at).getTime() : null);
  // "Decided late": a decision made after its deadline (asking to clarify is
  // not one). Past tense and by how much, so a done row never reads as still due.
  const lateBy = (x: Row) => {
    const h = (new Date(x.acted_at!).getTime() - new Date(x.deadline_at!).getTime()) / 36e5;
    if (h < 24) { const n = Math.max(1, Math.round(h)); return `${n} hour${n !== 1 ? "s" : ""} late`; }
    const d = Math.round(h / 24); return `${d} day${d !== 1 ? "s" : ""} late`;
  };
  const matches = (x: Row, k: string) => k === "all" || (k === "late" ? lateOf(x) === true && x.status !== "clarification" : x.status === k);
  const count = (k: string) => rows.filter((x) => matches(x, k)).length;
  const needle = q.trim().toLowerCase();
  const list = rows.filter((x) => matches(x, filter)
    && (!needle || [x.formName, x.submitterName, x.reference, x.comment].some((v) => v && String(v).toLowerCase().includes(needle))));
  const shown = list.slice(0, limit);
  const groups: { g: string; items: Row[] }[] = [];
  shown.forEach((x) => {
    const g = histDay(x.acted_at);
    if (groups.length && groups[groups.length - 1].g === g) groups[groups.length - 1].items.push(x);
    else groups.push({ g, items: [x] });
  });
  const chip = (k: string, label: string) => {
    const on = filter === k;
    return (
      <button
        key={k}
        type="button"
        onClick={() => { setFilter(k); setLimit(PAGE); }}
        aria-pressed={on}
        style={{ display: "inline-flex", alignItems: "center", gap: 7, height: 32, padding: "0 12px", borderRadius: 999, border: 0, cursor: "pointer", fontSize: 13, fontWeight: 500, background: on ? "#E7F0F9" : "#FFFFFF", color: on ? "#27272A" : "#3F3F46", boxShadow: on ? "none" : "0 1px 2px rgba(12,12,13,.04)" }}
      >
        {label}
        <span style={{ fontSize: 12, color: on ? "#3F3F46" : "#9A9AA3", fontVariantNumeric: "tabular-nums" }}>{count(k)}</span>
      </button>
    );
  };

  const row = (x: Row) => {
    const d = DECISION[x.status ?? ""] ?? DECISION.approved;
    const Icon = d.icon;
    const late = lateOf(x);
    const inner = (
      <>
        <span style={{ width: 36, height: 36, borderRadius: "50%", background: d.bg, color: d.fg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          <Icon size={17} strokeWidth={1.8} />
        </span>
        <span className="flex flex-col min-w-0" style={{ flex: 1, gap: 3 }}>
          <span className="flex items-center min-w-0" style={{ gap: 8 }}>
            <span className="truncate" style={{ fontSize: 14, fontWeight: 500, color: "#0F0F12" }}>{x.formName || "Submission"}</span>
            {x.reference && <span style={{ fontSize: 12, color: "#9A9AA3", fontFamily: "var(--font-mono)", flexShrink: 0 }}>{x.reference}</span>}
          </span>
          <span className="truncate" style={{ fontSize: 12.5, color: "#7A7F8C" }}>
            <span style={{ color: d.fg, fontWeight: 500 }}>{d.label}</span> · from {x.submitterName || "—"}
            {x.comment ? <span style={{ color: "#6B6B76" }}> · “{x.comment}”</span> : null}
          </span>
        </span>
        <span className="flex flex-col items-end" style={{ gap: 4, flexShrink: 0 }}>
          <span style={{ fontSize: 12.5, color: "#3F3F46", fontVariantNumeric: "tabular-nums" }} title={fmtDateTime(x.acted_at)}>{histTime(x.acted_at)}</span>
          {late !== null && <span style={{ fontSize: 11.5, fontWeight: 500, color: late ? "#92500E" : "#1F6B3F" }}>{late ? `${x.status === "rejected" ? "Rejected" : x.status === "approved" ? "Approved" : x.status === "clarification" ? "Asked" : "Decided"} ${lateBy(x)}` : "On time"}</span>}
        </span>
        <ChevronRight size={15} strokeWidth={1.6} style={{ color: x.submission_id ? "#B9B9C0" : "transparent", flexShrink: 0 }} />
      </>
    );
    const st: React.CSSProperties = { display: "flex", alignItems: "center", gap: 14, padding: "14px 20px", borderTop: "1px solid #EEF0F4", textDecoration: "none" };
    // The whole row opens the request's timeline (was a "View timeline →" link).
    return x.submission_id ? (
      <Link key={x.id} to="/status/$submissionId" params={{ submissionId: x.submission_id }} className="hist-row" style={st} title="View timeline">
        {inner}
      </Link>
    ) : (
      <div key={x.id} className="hist-row" style={st}>{inner}</div>
    );
  };

  return (
    <div className="mx-auto flex flex-col" style={{ padding: "18px 28px 40px", gap: 16, maxWidth: 1480 }}>
      <div className="flex items-end justify-between flex-wrap" style={{ gap: 12, padding: "4px 2px 0" }}>
        <div className="flex flex-col" style={{ gap: 3 }}>
          {/* One page with two tabs now: the sidebar's single Approvals entry
              stays lit here, and the tabs lead back to what waits on you. */}
          <h1 style={{ margin: 0 }}>Approvals</h1>
          <p style={{ margin: 0, fontSize: 13.5, color: "#6B6B76" }}>Decide what is waiting on you, and look back at what you have decided.</p>
          <ApprovalsTabs active="history" count={null} />
        </div>
        {rows.length > 0 && (
          <button
            onClick={onExport}
            className="inline-flex items-center"
            style={{ gap: 7, height: 36, padding: "0 14px", borderRadius: 10, fontSize: 13, fontWeight: 500, background: "#FFFFFF", border: 0, color: "#3F3F46", cursor: "pointer", boxShadow: "0 1px 2px rgba(12,12,13,.04)" }}
          >
            <Download size={14} /> Export CSV
          </button>
        )}
      </div>

      <div className="flex items-center justify-between flex-wrap" style={{ gap: 12 }}>
        <div className="flex flex-wrap" style={{ gap: 6 }}>
          {chip("all", "All")}
          {count("approved") > 0 && chip("approved", "Approved")}
          {count("rejected") > 0 && chip("rejected", "Rejected")}
          {count("clarification") > 0 && chip("clarification", "Asked to clarify")}
          {(count("late") > 0 || filter === "late") && chip("late", "Decided late")}
          {days && (
            <button type="button" onClick={() => { setDays(undefined); setLimit(PAGE); }} aria-label={`Show all, not only the last ${days} days`}
              style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 32, padding: "0 12px", borderRadius: 999, border: "1px dashed #D4D4DA", background: "transparent", cursor: "pointer", fontSize: 13, color: "#3F3F46" }}>
              Last {days} days <span aria-hidden style={{ color: "#9A9AA3" }}>×</span>
            </button>
          )}
        </div>
        <label className="flex items-center" style={{ gap: 8, height: 36, padding: "0 12px", borderRadius: 10, background: "#FFFFFF", boxShadow: "0 1px 2px rgba(12,12,13,.04)", flex: "0 1 320px", color: "#9A9AA3" }}>
          <Search size={14} strokeWidth={1.8} />
          <input
            value={q}
            onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }}
            placeholder="Search form, person, reference or comment"
            aria-label="Search history"
            style={{ flex: 1, minWidth: 0, border: 0, outline: "none", background: "transparent", fontSize: 13, color: "#0F0F12" }}
          />
        </label>
      </div>

      {filter === "late" && overdueNow > 0 && (
        <div data-testid="overdue-now" style={{ padding: "10px 14px", borderRadius: 12, background: "#FBF3EC", border: "1px solid #EFDCCB", fontSize: 13, color: "#844506" }}>
          {overdueNow} {overdueNow === 1 ? "request is" : "requests are"} still waiting on you past {overdueNow === 1 ? "its" : "their"} deadline.{" "}
          <Link to="/approvals" style={{ color: "inherit", fontWeight: 500 }}>Open Approvals</Link>
        </div>
      )}

      {loading ? (
        <section style={{ ...CARD, padding: 24, fontSize: 13, color: "#9A9AA3" }}>Loading…</section>
      ) : list.length === 0 ? (
        <section className="flex flex-col items-center justify-center text-center" style={{ ...CARD, padding: "64px 20px", gap: 6 }}>
          <span style={{ width: 56, height: 56, borderRadius: "50%", background: "#E7F0F9", color: "#3F3F46", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 8 }}>
            <CircleCheck size={26} />
          </span>
          <span style={{ fontSize: 15, fontWeight: 500, color: "#0F0F12" }}>{rows.length ? "Nothing matches" : "No decisions yet"}</span>
          <span style={{ fontSize: 13, color: "#7A7F8C" }}>{rows.length ? "Try another filter or search." : "What you approve or reject will be listed here."}</span>
        </section>
      ) : (
        <section aria-label="Decisions" style={{ ...CARD, overflow: "hidden" }}>
          {groups.map((g, gi) => (
            <Fragment key={g.g}>
              <div style={{ padding: "12px 20px 10px", fontSize: 11.5, fontWeight: 500, letterSpacing: ".05em", textTransform: "uppercase", color: "#7A7F8C", background: "#F7F8FA", borderTop: gi ? "1px solid #EEF0F4" : "none" }}>
                {g.g}
              </div>
              {g.items.map(row)}
            </Fragment>
          ))}
          {list.length > shown.length && (
            <button
              type="button"
              onClick={() => setLimit(limit + PAGE)}
              style={{ width: "100%", height: 46, border: 0, borderTop: "1px solid #EEF0F4", background: "#FFFFFF", color: "#3F3F46", fontSize: 13, fontWeight: 500, cursor: "pointer" }}
            >
              {`Show ${Math.min(PAGE, list.length - shown.length)} more`}
            </button>
          )}
        </section>
      )}
    </div>
  );
}
