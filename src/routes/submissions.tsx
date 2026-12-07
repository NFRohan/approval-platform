import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { CuViewChip, useCuView } from "@/components/cu";
import { SubmissionsBoard } from "@/components/cu/SubmissionsBoard";
import { DateInput } from "@/components/DateInput";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { db } from "@/lib/db";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { StatusBadge } from "@/components/StatusBadge";
import { Copy, FileText, Download, Search, Trash2 } from "lucide-react";
import { toCsv, downloadCsv } from "@/lib/csv";
import { downloadSheet } from "@/lib/sheet-fn";
import { fmtDate } from "@/lib/dates";
import { todayInOrg } from "@/lib/workdays";
import { copySubmission, deleteDraft } from "@/lib/chain";
import { TabBar, Tag, btn } from "@/components/admin/design";
import { CARD16 } from "@/components/campaigns/Bits";

export const Route = createFileRoute("/submissions")({
  // "In progress" is everything not yet decided: submitted, in progress or on
  // hold (the dashboard's In progress card). ?status=open and ?status=submitted,
  // from older links, mean the same.
  validateSearch: (s: Record<string, unknown>): { archived?: number; status?: string } => ({
    ...(Number(s.archived) === 1 ? { archived: 1 } : {}),
    ...(typeof s.status === "string" && /^(open|draft|submitted|in_progress|on_hold|completed|rejected|cancelled)$/.test(s.status)
      ? { status: s.status === "open" || s.status === "submitted" ? "in_progress" : s.status } : {}),
  }),
  head: () => ({
    meta: [{ title: "My Submissions · Admin Services Portal" }],
  }),
  component: SubmissionsPage,
});

type Row = {
  id: string;
  status: string | null;
  submitted_at: string | null;
  form_template_id: string | null;
  submitted_by: string | null;
  ref_number: string | null;
  priority: string | null;
  flag: string | null;
  archived_at?: string | null;
  legacy_ref?: string | null;
  legacy_source?: string | null;
  closed_at?: string | null;
  formName?: string;
  requesterName?: string;
};

// What a person finds here: what they raised, and what they were copied
// on. Copied requests are the "ad-hoc report" the scope of work says CC'd
// people currently cannot get at. The archive holds what retention has
// put away — settled more than a year ago — and tickets migrated from
// ManageEngine; out of the working lists, still found here and by search.
type Tab = "mine" | "copied" | "archive";

function SubmissionsPage() {
  const { currentUser, can } = useCurrentUser();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const [tab, setTab] = useState<Tab>(search.archived ? "archive" : "mine");
  const [archivedCount, setArchivedCount] = useState(0);
  // Records officers and auditors see the whole organisation's archive.
  const wholeArchive = can("records.manage") || can("audit.view");
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  // Find a record by its reference, its form, or when it was raised.
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState(search.status ?? "");
  // List or board, remembered in this browser (design v32).
  const [view] = useCuView("cu-subs-view");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  // When it was raised, as one dropdown: a range by name, or a custom one.
  const [range, setRange] = useState("any");
  const pickRange = (v: string) => {
    setRange(v);
    const today = todayInOrg();
    const back = (days: number) => todayInOrg(new Date(Date.now() - days * 86_400_000));
    if (v === "any") { setFrom(""); setTo(""); }
    else if (v === "7") { setFrom(back(6)); setTo(today); }
    else if (v === "30") { setFrom(back(29)); setTo(today); }
    else if (v === "month") { setFrom(today.slice(0, 8) + "01"); setTo(today); }
    else if (v === "90") { setFrom(back(89)); setTo(today); }
    else if (v === "year") { setFrom(today.slice(0, 5) + "01-01"); setTo(today); }
  };

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      let list: Row[] = [];
      const columns = "id, status, submitted_at, form_template_id, submitted_by, ref_number, priority, flag, archived_at, legacy_ref, legacy_source, closed_at";
      if (tab === "mine") {
        const { data } = await db.from("form_submissions").select(columns)
          .eq("submitted_by", currentUser.employee_id)
          .order("submitted_at", { ascending: false });
        const all = (data || []) as Row[];
        list = all.filter((r) => !r.archived_at);
        if (!wholeArchive && active) setArchivedCount(all.length - list.length);
      } else if (tab === "archive") {
        let q = db.from("form_submissions").select(columns);
        if (!wholeArchive) q = q.eq("submitted_by", currentUser.employee_id);
        const { data } = await q.order("submitted_at", { ascending: false }).limit(2000);
        list = ((data || []) as Row[]).filter((r) => r.archived_at);
      } else {
        const { data: cc } = await db.from("submission_cc").select("submission_id").eq("employee_id", currentUser.employee_id);
        const ids = (cc ?? []).map((c) => c.submission_id as string);
        if (ids.length) {
          const { data } = await db.from("form_submissions").select(columns).in("id", ids)
            .order("submitted_at", { ascending: false });
          list = ((data || []) as Row[]).filter((r) => r.status !== "draft" && !r.archived_at);
        }
      }
      const formIds = Array.from(new Set(list.map((r) => r.form_template_id).filter(Boolean) as string[]));
      const people = Array.from(new Set(list.map((r) => r.submitted_by).filter(Boolean) as string[]));
      const [{ data: forms }, { data: emps }] = await Promise.all([
        formIds.length ? db.from("form_templates").select("id, name").in("id", formIds) : Promise.resolve({ data: [] }),
        people.length ? db.from("employees").select("employee_id, name").in("employee_id", people) : Promise.resolve({ data: [] }),
      ]);
      const formsMap: Record<string, string> = {};
      (forms || []).forEach((f: { id: string; name: string }) => { formsMap[f.id] = f.name; });
      const names: Record<string, string> = {};
      (emps || []).forEach((e: { employee_id: string; name: string }) => { names[e.employee_id] = e.name; });
      // A ticket brought over from ManageEngine is titled by its own subject;
      // the form it was filed under is only "ManageEngine archive".
      const legacyIds = list.filter((r) => r.legacy_ref).map((r) => r.id);
      const subjects: Record<string, string> = {};
      if (legacyIds.length) {
        const { data: vals } = await db.from("submission_values").select("submission_id, value")
          .eq("field_name", "Subject").in("submission_id", legacyIds);
        ((vals ?? []) as { submission_id: string; value: string | null }[]).forEach((v) => { if (v.value) subjects[v.submission_id] = v.value; });
      }
      if (active) {
        setRows(list.map((r) => ({
          ...r,
          formName: subjects[r.id] ?? (r.form_template_id ? formsMap[r.form_template_id] : undefined),
          requesterName: r.submitted_by ? names[r.submitted_by] : undefined,
        })));
        setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [currentUser.employee_id, tab, wholeArchive]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (status === "in_progress" ? !["submitted", "in_progress", "on_hold"].includes(r.status ?? "") : status && r.status !== status) return false;
      // Dates are compared on Dhaka's calendar, as they are written.
      const day = r.submitted_at ? todayInOrg(new Date(r.submitted_at)) : "";
      if (from && day < from) return false;
      if (to && day > to) return false;
      if (q && !`${r.ref_number ?? ""} ${r.legacy_ref ?? ""} ${r.formName ?? ""} ${r.requesterName ?? ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [rows, query, status, from, to]);

  const EXPORT_COLUMNS = [
    { key: "ref_number", label: "Reference" },
    { key: "formName", label: "Form Name" },
    { key: "requesterName", label: "Raised by" },
    { key: "status", label: "Status" },
    { key: "priority", label: "Priority" },
    { key: "submitted", label: "Submitted" },
  ] as const;
  const exportName = `${tab === "mine" ? "my-submissions" : tab === "copied" ? "copied-to-me" : "archive"}-${todayInOrg()}`;
  function handleExportCsv() {
    const csv = toCsv(shown.map((r) => ({ ...r, submitted: fmtDate(r.submitted_at) })), EXPORT_COLUMNS.map((c) => ({ ...c })));
    downloadCsv(`${exportName}.csv`, csv);
  }
  // The same rows, as an Excel workbook.
  async function handleExportExcel() {
    try {
      await downloadSheet(`${exportName}.xlsx`, tab === "mine" ? "My submissions" : tab === "copied" ? "Copied to me" : "Archive",
        EXPORT_COLUMNS.map((c) => ({ ...c })),
        shown.map((r) => ({
          ref_number: r.ref_number ?? null, formName: r.formName ?? null, requesterName: r.requesterName ?? null,
          status: r.status ?? null, priority: r.priority ?? null, submitted: fmtDate(r.submitted_at),
        })));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The workbook could not be made");
    }
  }

  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  async function removeDraft(r: Row) {
    const { error } = await deleteDraft(r.id, currentUser.employee_id);
    if (error) { toast.error(error.message); return; }
    setConfirmDelete(null);
    setRows((rs) => rs.filter((x) => x.id !== r.id));
    toast.success("Draft deleted");
  }

  async function copy(r: Row) {
    if (!r.form_template_id) return;
    const { data, error } = await copySubmission(r.id, currentUser.employee_id);
    if (error) { toast.error(error.message); return; }
    toast.success("Copied — edit it and submit when ready");
    navigate({ to: "/forms/$formId", params: { formId: r.form_template_id }, search: { draft: data as string } });
  }

  const ctl: React.CSSProperties = { height: 36, boxSizing: "border-box", border: "1px solid #EAEAEC", borderRadius: 9, background: "#FFFFFF", fontSize: 13, color: "#0F0F12", padding: "0 8px" };
  const th: React.CSSProperties = { textAlign: "left", fontSize: 12.5, fontWeight: 400, color: "#6B6B76", padding: "10px 16px", background: "#F7F8FA", borderBottom: "1px solid #EEF0F4", whiteSpace: "nowrap" };
  const td = (last: boolean): React.CSSProperties => ({ padding: "13px 16px", borderBottom: last ? 0 : "1px solid #F2F4F7" });
  const small: React.CSSProperties = { height: 30, padding: "0 10px", border: "1px solid #EAEAEC", background: "#FFFFFF", borderRadius: 8, fontSize: 12.5, color: "#27272A", display: "inline-flex", alignItems: "center", gap: 5, cursor: "pointer" };
  const archiveLabel = wholeArchive ? "Archive" : "Archived";

  return (
    <div className="mx-auto flex flex-col" style={{ maxWidth: 1180, padding: "18px 28px 48px", gap: 16 }}>
      <div className="flex flex-wrap items-end justify-between" style={{ gap: 12, padding: "4px 2px 0" }}>
        <div className="flex flex-col" style={{ gap: 4, maxWidth: 680 }}>
          <h1 style={{ margin: 0, fontSize: 15, fontWeight: 500, color: "#0F0F12", letterSpacing: "-0.01em" }}>My Submissions</h1>
          <p style={{ margin: 0, fontSize: 13.5, color: "#6B6B76" }}>What you raised, and what you were copied on.</p>
        </div>
        {shown.length > 0 && (
          <div className="flex flex-wrap" style={{ gap: 8 }}>
            <button type="button" aria-label="Export Excel" onClick={() => void handleExportExcel()} style={{ ...btn }}><Download size={14} />Excel</button>
            <button type="button" aria-label="Export CSV" onClick={handleExportCsv} style={{ ...btn }}><Download size={14} />CSV</button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between" style={{ gap: 10 }}>
        <TabBar label="View" value={tab} onChange={setTab} tabs={[
          { id: "mine", label: "Raised by me", count: tab === "mine" && !loading ? rows.length : NaN },
          { id: "copied", label: "Copied to me", count: tab === "copied" && !loading ? rows.length : NaN },
          { id: "archive", label: archiveLabel, count: tab === "archive" && !loading ? rows.length : !wholeArchive && archivedCount ? archivedCount : NaN },
        ]} />
        <div role="search" className="flex items-center flex-wrap" style={{ gap: 6, flex: "0 1 520px", minWidth: 260 }}>
          <label style={{ flex: 1, minWidth: 180, position: "relative", display: "block" }}>
            <span className="sr-only">Reference, form or person</span>
            <Search size={14} style={{ position: "absolute", left: 10, top: 11, color: "#9A9AA3" }} />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Reference, form or person" aria-label="Search submissions"
                   style={{ ...ctl, width: "100%", padding: "0 10px 0 31px" }} />
          </label>
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status" style={ctl}>
            <option value="">Any status</option>
            {["draft", "in_progress", "on_hold", "completed", "rejected", "cancelled"].map((s) => (
              <option key={s} value={s}>{s === "in_progress" ? "In progress" : s === "on_hold" ? "On hold" : s[0].toUpperCase() + s.slice(1)}</option>
            ))}
          </select>
          <select value={range} onChange={(e) => pickRange(e.target.value)} aria-label="Submitted" style={ctl}>
            <option value="any">Any time</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="month">This month</option>
            <option value="90">Last 3 months</option>
            <option value="year">This year</option>
            <option value="custom">Custom range…</option>
          </select>
          <CuViewChip storeKey="cu-subs-view" />
        </div>
      </div>
      {range === "custom" && (
        <div className="flex items-center justify-end" style={{ gap: 6 }}>
          <DateInput value={from} onChange={(iso) => setFrom(iso)} aria-label="From date" style={{ ...ctl, width: 140 }} />
          <span style={{ fontSize: 12.5, color: "#9A9AA3" }}>to</span>
          <DateInput value={to} onChange={(iso) => setTo(iso)} aria-label="To date" style={{ ...ctl, width: 140 }} />
        </div>
      )}

      {loading ? (
        <div style={{ ...CARD16, padding: "36px 20px", textAlign: "center", fontSize: 13.5, color: "#9A9AA3" }}>Loading…</div>
      ) : shown.length === 0 ? (
        <div style={{ ...CARD16, padding: "36px 20px", textAlign: "center" }}>
          <FileText size={26} style={{ color: "#9A9AA3", margin: "0 auto 10px" }} />
          <div style={{ fontSize: 14, fontWeight: 500, color: "#6B6B76" }}>
            {rows.length ? "Nothing matches those filters" : tab === "mine" ? "No submissions yet" : tab === "copied" ? "Nothing has been copied to you" : "Nothing has been archived"}
          </div>
        </div>
      ) : view === "board" ? (
        <SubmissionsBoard rows={shown} />
      ) : (
        <section aria-label="Submissions" style={{ ...CARD16, overflow: "hidden" }}>
          <div style={{ overflowX: "auto", position: "relative" }}>
            <table style={{ width: "100%", minWidth: 720, borderCollapse: "collapse", fontSize: 13.5, color: "#0F0F12" }} data-testid="submission-rows">
              <thead>
                <tr>
                  <th scope="col" style={th}>Request</th>
                  <th scope="col" style={th}>Submitted</th>
                  <th scope="col" style={th}>Priority</th>
                  <th scope="col" style={th}>Status</th>
                  <th scope="col" style={th}><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r, i) => {
                  const last = i === shown.length - 1;
                  // A draft goes back to its form with everything in it; anything else to its status page.
                  const link = r.status === "draft" && r.form_template_id
                    ? { to: "/forms/$formId" as const, params: { formId: r.form_template_id }, search: { draft: r.id } }
                    : { to: "/status/$submissionId" as const, params: { submissionId: r.id } };
                  return (
                    <tr key={r.id} className="row">
                      <td style={td(last)}>
                        <span className="flex flex-wrap items-baseline" style={{ gap: "4px 10px" }}>
                          <Link {...link} style={{ fontWeight: 500, color: "#0F0F12", textDecoration: "none" }}>{r.formName || "Submission"}</Link>
                          <span style={{ fontSize: 12.5, color: "#9A9AA3", fontVariantNumeric: "tabular-nums" }}>{r.ref_number}</span>
                          {r.flag && <Tag tone="red">{r.flag}</Tag>}
                          {r.archived_at && <Tag>{r.legacy_source ? `From ${r.legacy_source}` : "Archived"}</Tag>}
                        </span>
                        {(tab !== "mine" && r.requesterName) || r.archived_at ? (
                          <span style={{ display: "block", fontSize: 12.5, color: "#6B6B76", marginTop: 2 }}>
                            {tab !== "mine" && r.requesterName ? r.requesterName : ""}
                            {r.archived_at ? `${tab !== "mine" && r.requesterName ? " · " : ""}${r.legacy_ref ? `migrated ${fmtDate(r.archived_at)}` : `archived ${fmtDate(r.archived_at)}`}` : ""}
                          </span>
                        ) : null}
                      </td>
                      <td style={{ ...td(last), whiteSpace: "nowrap", color: "#3F3F46", fontVariantNumeric: "tabular-nums" }}>
                        {fmtDate(r.submitted_at)}{r.legacy_ref ? <span style={{ display: "block", fontSize: 12, color: "#9A9AA3" }}>in {r.legacy_source}</span> : null}
                      </td>
                      <td style={{ ...td(last), whiteSpace: "nowrap" }}>
                        {r.priority === "urgent" ? <Tag tone="red">Urgent</Tag> : r.priority === "high" ? <Tag tone="blue">High</Tag> : <span style={{ fontSize: 12.5, color: "#9A9AA3" }}>Normal</span>}
                      </td>
                      <td style={{ ...td(last), whiteSpace: "nowrap" }}><StatusBadge status={(r.status as never) || "submitted"} size="sm" /></td>
                      <td style={{ ...td(last), textAlign: "right", whiteSpace: "nowrap" }}>
                        <span className="inline-flex items-center justify-end" style={{ gap: 6 }}>
                          {r.status === "draft" && tab === "mine" && (confirmDelete === r.id ? (
                            <>
                              <span style={{ fontSize: 12.5, color: "#3F3F46" }}>Delete this draft?</span>
                              <button type="button" onClick={() => removeDraft(r)} style={{ ...small, border: 0, background: "#B4372D", color: "#FFFFFF" }}>Delete</button>
                              <button type="button" onClick={() => setConfirmDelete(null)} style={small}>Keep</button>
                            </>
                          ) : (
                            <button type="button" onClick={() => setConfirmDelete(r.id)} title="Delete this draft" aria-label="Delete draft" style={{ ...small, color: "#A3352C" }}>
                              <Trash2 size={13} />Delete
                            </button>
                          ))}
                          {!r.legacy_ref && (
                            <button type="button" onClick={() => copy(r)} title="Copy to a new request" style={small}>
                              <Copy size={13} />Copy
                            </button>
                          )}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
