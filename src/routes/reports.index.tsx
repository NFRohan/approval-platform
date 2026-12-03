import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BarChart3, ChevronRight, FileSpreadsheet, Plus } from "lucide-react";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { listReports, scheduleWords, type ReportTemplate } from "@/lib/report-fn";
import { DATASETS } from "@/lib/report-catalogue";
import { NoPermission, Notice, Page } from "@/components/admin/kit";

export const Route = createFileRoute("/reports/")({
  head: () => ({ meta: [{ title: "Reports · Admin Services Portal" }] }),
  component: ReportsPage,
});

function ReportsPage() {
  const { can, currentUser } = useCurrentUser();
  const allowed = can("reports.view") || can("reports.manage");
  const [reports, setReports] = useState<ReportTemplate[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!allowed) return;
    void listReports().then((r) => (r.ok ? setReports(r.reports) : setError(r.error)));
  }, [allowed, currentUser.employee_id]);

  if (!allowed) return <Page title="Reports"><NoPermission need="reports.view" /></Page>;

  const standard = (reports ?? []).filter((r) => r.standard);
  const custom = (reports ?? []).filter((r) => !r.standard);

  return <ReportsTabs std={standard} org={custom} loading={reports === null && !error} err={error} canManage={can("reports.manage")} />;
}

/** The redesign: a title row, two tabs (standard / your organisation's)
 *  and one card of rows. The row grid and the header strip come from
 *  `.rep-row` / `.rep-head` in redesign.css. */
function ReportsTabs({ std, org, loading, err, canManage }: { std: ReportTemplate[]; org: ReportTemplate[]; loading: boolean; err: string | null; canManage: boolean }) {
  const [view, setView] = useState<"std" | "org">("std");
  const list = view === "std" ? std : org;
  const tab = (id: "std" | "org", label: string, count: number) => (
    <button type="button" onClick={() => setView(id)} data-active={view === id ? "true" : undefined} className="approvals-tab"
      style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 34, padding: "0 14px", borderRadius: 10, fontSize: 13.5, fontWeight: 500, border: 0, cursor: "pointer",
        color: view === id ? "#FFFFFF" : "#3F3F46", background: view === id ? "#4A6FA5" : "transparent" }}>
      {label}
      <span style={{ fontSize: 12, padding: "0 7px", lineHeight: "18px", borderRadius: 999, background: view === id ? "rgba(255,255,255,.22)" : "#F1F3F6", color: view === id ? "#FFFFFF" : "#6B6B76" }}>{count}</span>
    </button>
  );
  return (
    <div className="flex flex-col" style={{ padding: "18px 28px 40px", gap: 16 }}>
      <div className="flex items-start justify-between flex-wrap" style={{ gap: 12, padding: "4px 2px 0" }}>
        <div className="flex flex-col" style={{ gap: 3 }}>
          <h1 style={{ margin: 0 }}>Reports</h1>
          <p style={{ margin: 0, fontSize: 13.5, color: "#6B6B76" }}>Ready-made views of requests and approvals. Open one to filter, export or email it.</p>
        </div>
        <div className="flex items-center flex-wrap" style={{ gap: 8 }}>
          {/* The design drops the link to the analytics dashboard; kept as a quiet secondary button. */}
          <Link to="/analytics" className="inline-flex items-center"
            style={{ gap: 7, height: 38, padding: "0 14px", borderRadius: 10, fontSize: 13.5, fontWeight: 500, background: "#FFFFFF", color: "#27272A", border: "1px solid #DCE3EC", textDecoration: "none" }}>
            <BarChart3 size={15} /> Analytics dashboard
          </Link>
          {canManage && (
            <Link to="/reports/new" className="primary-action inline-flex items-center"
              style={{ gap: 7, height: 38, padding: "0 16px", borderRadius: 10, fontSize: 13.5, fontWeight: 500, background: "#4A6FA5", color: "#fff", textDecoration: "none" }}>
              <span className="inline-flex items-center" style={{ gap: 7 }}><Plus size={15} /> New report</span>
            </Link>
          )}
        </div>
      </div>
      <nav aria-label="Report groups" className="inline-flex" style={{ gap: 4, padding: 4, borderRadius: 14, background: "#FFFFFF", boxShadow: "0 1px 2px rgba(16,24,40,.04)", alignSelf: "flex-start" }}>
        {tab("std", "Standard", std.length)}
        {tab("org", "Your organisation", org.length)}
      </nav>
      {err && <Notice tone="red">{err}</Notice>}
      <section aria-label="Reports" style={{ background: "#FFFFFF", borderRadius: 20, boxShadow: "0 1px 2px rgba(16,24,40,.04),0 8px 24px -12px rgba(16,24,40,.08)", overflow: "hidden" }}>
        {loading ? (
          <div style={{ padding: 20, fontSize: 13, color: "#9A9AA3" }}>Loading…</div>
        ) : list.length === 0 ? (
          <div style={{ padding: "40px 20px", textAlign: "center", fontSize: 13.5, color: "#7A7F8C" }}>
            {canManage ? "No reports yet. Start one from New report." : "No reports yet. An administrator can add them."}
          </div>
        ) : (
          <div data-testid="report-cards">
            <div className="rep-row rep-head">
              {["Report", "Data", "Columns", "Schedule", ""].map((h, i) => <span key={i}>{h}</span>)}
            </div>
            {list.map((r) => {
              const people = r.recipients.length + (r.external_recipients?.length ?? 0);
              return (
                <Link key={r.id} to="/reports/$reportId" params={{ reportId: r.id }} className="rep-row" style={{ textDecoration: "none", color: "inherit" }}>
                  <span className="flex items-center min-w-0" style={{ gap: 12 }}>
                    <span style={{ width: 36, height: 36, borderRadius: 10, background: "#EFF3F9", color: "#4A6FA5", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <FileSpreadsheet size={17} />
                    </span>
                    <span className="flex flex-col min-w-0">
                      <span className="flex items-center" style={{ gap: 8 }}>
                        <span className="truncate" style={{ fontSize: 14, fontWeight: 500, color: "#0F0F12" }}>{r.name}</span>
                        {r.pending_columns && <span style={{ fontSize: 11.5, fontWeight: 500, padding: "1px 8px", borderRadius: 999, background: "#FBF1DE", color: "#8A5300", whiteSpace: "nowrap" }}>Change requested</span>}
                      </span>
                      <span className="truncate" style={{ fontSize: 12.5, color: "#7A7F8C" }}>{r.description ?? DATASETS[r.dataset].description}</span>
                    </span>
                  </span>
                  <span style={{ fontSize: 13, color: "#3F3F46" }}>{DATASETS[r.dataset].label}</span>
                  <span style={{ fontSize: 13, color: "#3F3F46", fontVariantNumeric: "tabular-nums" }}>{r.columns.length}</span>
                  <span className="truncate" style={{ fontSize: 13, color: r.schedule !== "none" ? "#34557F" : "#9A9AA3" }}>
                    {r.schedule !== "none" ? `${scheduleWords(r.schedule, r.schedule_day)} · ${people} ${people === 1 ? "person" : "people"}` : "Not scheduled"}
                  </span>
                  <ChevronRight size={16} style={{ color: "#B9B9C0", justifySelf: "end" }} />
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
