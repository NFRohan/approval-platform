// =====================================================================
// Trackers: /trackers
//
// ABC: "One main tracker and several multiple trackers for various
// filing and application follow-up", with "alerts/reminders for each
// item", real-time status and "export tracker in Excel". The main
// tracker is every request; the others are named, filtered views kept
// for their owner, their department or everyone. Each row says where
// the request is, with whom and since when, and lets the person looking
// set a reminder on it for a day they choose (db/009_sow_gaps.sql).
// =====================================================================

import { DateInput } from "@/components/DateInput";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Bell, Download, Plus, RefreshCw, Search, SlidersHorizontal, Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { fmtDate } from "@/lib/dates";
import { todayInOrg } from "@/lib/workdays";
import { downloadSheet } from "@/lib/sheet-fn";
import { PRIMARY } from "@/components/admin/kit";
import { Modal, Tag, btn, btnDark, field } from "@/components/admin/design";
import { CARD16, useOutsideClose } from "@/components/campaigns/Bits";
import { StatusBadge } from "@/components/StatusBadge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export const Route = createFileRoute("/trackers")({
  // ?open=<tracker id> opens that tracker: the ABC Portal links to its own.
  // ?open=<tracker id> opens that tracker; q, from/to (raised) and
  // dfrom/dto (decided) narrow it — the ABC Portal's search lands here.
  validateSearch: (search: Record<string, unknown>): { open?: string; q?: string; from?: string; to?: string; dfrom?: string; dto?: string } => {
    const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
    return {
      open: typeof search.open === "string" && /^[0-9a-f-]{36}$/i.test(search.open) ? search.open : undefined,
      q: typeof search.q === "string" && search.q.trim() ? search.q.trim().slice(0, 80) : undefined,
      from: day(search.from), to: day(search.to), dfrom: day(search.dfrom), dto: day(search.dto),
    };
  },
  head: () => ({ meta: [{ title: "Trackers · Admin Services Portal" }] }),
  component: TrackersPage,
});

type Filters = {
  forms?: string[]; statuses?: string[]; departments?: string[]; priority?: string;
  flagged?: boolean; overdue?: boolean; from?: string; to?: string; search?: string;
  /** ABC: decided between two dates; an answer exactly; a date answer in a range. */
  decided_from?: string; decided_to?: string; answer?: string;
  answer_field?: string; answer_from?: string; answer_to?: string;
};
type Tracker = {
  id: string; name: string; description: string | null; owner_id: string | null;
  shared_with: "me" | "department" | "everyone"; department: string | null; filters: Filters;
};
type Row = {
  id: string; reference: string | null; form: string; category: string | null; requester: string | null; requester_name: string | null;
  department: string | null; status: string; priority: string; flag: string | null; submitted_at: string | null;
  with_whom: string | null; stage: string | null; waiting_since: string | null; due_at: string | null; overdue: boolean;
  remind_on: string | null; reminder_note: string | null; decided_at: string | null;
};

const MAIN = "main";
const STATUS_SETS: { key: string; label: string; statuses: string[] }[] = [
  { key: "", label: "Any status", statuses: [] },
  { key: "open", label: "Open", statuses: ["submitted", "in_progress", "on_hold"] },
  { key: "completed", label: "Approved", statuses: ["completed"] },
  { key: "rejected", label: "Rejected", statuses: ["rejected"] },
  { key: "cancelled", label: "Cancelled", statuses: ["cancelled"] },
];
const statusKey = (s?: string[]) => STATUS_SETS.find((x) => x.statuses.length && JSON.stringify([...x.statuses].sort()) === JSON.stringify([...(s ?? [])].sort()))?.key ?? "";
const SHARE: Record<Tracker["shared_with"], string> = { me: "Only me", department: "My department", everyone: "Everyone" };
const STATUS_WORD: Record<string, string> = {
  submitted: "Submitted", in_progress: "In progress", on_hold: "On hold", completed: "Approved", rejected: "Rejected", cancelled: "Cancelled",
};

function TrackersPage() {
  const { currentUser, can } = useCurrentUser();
  const [trackers, setTrackers] = useState<Tracker[]>([]);
  const [current, setCurrent] = useState<string>(MAIN);
  const [filters, setFilters] = useState<Filters>({});
  const [rows, setRows] = useState<Row[] | null>(null);
  const [forms, setForms] = useState<string[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [dateFields, setDateFields] = useState<string[]>([]);
  const [saving, setSaving] = useState<null | { name: string; description: string; shared: Tracker["shared_with"] }>(null);
  const [reminding, setReminding] = useState<null | { id: string; on: string; note: string }>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useOutsideClose(moreOpen, () => setMoreOpen(false));

  const { open: openId, q: linkQ, from: linkFrom, to: linkTo, dfrom: linkDfrom, dto: linkDto } = Route.useSearch();
  const tracker = trackers.find((t) => t.id === current) ?? null;
  const mine = !!tracker && (tracker.owner_id === currentUser.employee_id || can("reports.manage"));

  const loadTrackers = useCallback(async () => {
    const { data } = await db.from("trackers").select("id, name, description, owner_id, shared_with, department, filters").order("name");
    setTrackers((data ?? []) as Tracker[]);
  }, []);
  useEffect(() => {
    void loadTrackers();
    void db.from("form_templates").select("name").eq("status", "published").order("name").then(({ data }) =>
      setForms(((data ?? []) as { name: string }[]).map((f) => f.name)));
    void db.from("departments").select("name").order("name").then(({ data }) =>
      setDepartments(((data ?? []) as { name: string }[]).map((d) => d.name)));
    void db.from("form_fields").select("field_name").eq("field_type", "date").then(({ data }) =>
      setDateFields(Array.from(new Set(((data ?? []) as { field_name: string }[]).map((f) => f.field_name))).sort()));
  }, [loadTrackers, currentUser.employee_id]);

  const loadRows = useCallback(async (f: Filters) => {
    setRows(null);
    const { data, error } = await db.rpc("tracker_list", { p_filters: f });
    if (error) { toast.error(error.message); setRows([]); return; }
    setRows((data ?? []) as Row[]);
  }, []);
  useEffect(() => { void loadRows(filters); }, [filters, loadRows]);

  const open = (id: string) => {
    setCurrent(id);
    setFilters(id === MAIN ? {} : { ...(trackers.find((t) => t.id === id)?.filters ?? {}) });
  };

  // Opened from a link to one tracker: show it once the list is in.
  const [openedFromLink, setOpenedFromLink] = useState(false);
  useEffect(() => {
    if (openedFromLink || !openId || !trackers.some((t) => t.id === openId)) return;
    setOpenedFromLink(true);
    open(openId);
    const patch: Partial<Filters> = {};
    if (linkQ) patch.search = linkQ;
    if (linkFrom) patch.from = linkFrom;
    if (linkTo) patch.to = linkTo;
    if (linkDfrom) patch.decided_from = linkDfrom;
    if (linkDto) patch.decided_to = linkDto;
    if (Object.keys(patch).length) setFilters((f) => ({ ...f, ...patch }));
  }, [openId, trackers, openedFromLink, linkQ, linkFrom, linkTo, linkDfrom, linkDto]);

  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));
  const dirty = !!tracker && JSON.stringify(tracker.filters) !== JSON.stringify(filters);

  const save = async (asNew: boolean) => {
    const name = asNew ? saving?.name ?? "" : tracker?.name ?? "";
    const { data, error } = await db.rpc("save_tracker", {
      p_id: asNew ? null : tracker!.id, p_name: name,
      p_description: asNew ? saving?.description ?? null : tracker?.description ?? null,
      p_shared_with: asNew ? saving?.shared ?? "me" : tracker!.shared_with, p_filters: filters,
    });
    if (error) return void toast.error(error.message);
    toast.success(asNew ? `Tracker "${name}" saved` : "Tracker updated");
    setSaving(null);
    await loadTrackers();
    if (asNew) setCurrent(data as string);
  };
  const remove = async () => {
    if (!tracker || !window.confirm(`Remove the tracker "${tracker.name}"? The requests stay as they are.`)) return;
    const { error } = await db.rpc("delete_tracker", { p_id: tracker.id });
    if (error) return void toast.error(error.message);
    toast.success("Tracker removed");
    await loadTrackers();
    open(MAIN);
  };
  const remind = async (id: string, on: string | null, note: string) => {
    const { error } = await db.rpc("set_tracker_reminder", { p_submission: id, p_on: on, p_note: note || null });
    if (error) return void toast.error(error.message);
    toast.success(on ? `You will be reminded on ${fmtDate(on)}` : "Reminder cleared");
    setReminding(null);
    await loadRows(filters);
  };
  const exportExcel = async () => {
    try {
      const list = rows ?? [];
      // One form's requests carry its answers as columns (ABC: "Excel for
      // analysis" — counterparty, declaration type, event date).
      const formsIn = Array.from(new Set(list.map((r) => r.form)));
      let answerCols: { key: string; label: string }[] = [];
      const answers: Record<string, Record<string, string>> = {};
      if (formsIn.length === 1 && list.length) {
        const { data: tpl } = await db.from("form_templates").select("id").eq("name", formsIn[0]).limit(1).maybeSingle();
        if (tpl) {
          const { data: fields } = await db.from("form_fields").select("field_name, field_type, order_index")
            .eq("form_template_id", (tpl as { id: string }).id).order("order_index");
          answerCols = ((fields ?? []) as { field_name: string; field_type: string }[])
            .filter((f) => !["section_header", "file", "gen_employee_name", "signature"].includes(f.field_type))
            .map((f) => ({ key: `a:${f.field_name}`, label: f.field_name }));
          const ids = list.map((r) => r.id);
          for (let i = 0; i < ids.length; i += 200) {
            const { data: vals } = await db.from("submission_values").select("submission_id, field_name, value").in("submission_id", ids.slice(i, i + 200));
            for (const v of (vals ?? []) as { submission_id: string; field_name: string; value: string | null }[]) {
              (answers[v.submission_id] ??= {})[`a:${v.field_name}`] = v.value ?? "";
            }
          }
        }
      }
      await downloadSheet(`${(tracker?.name ?? "main-tracker").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${todayInOrg()}.xlsx`,
        tracker?.name ?? "Main tracker",
        [
          { key: "reference", label: "Reference" }, { key: "form", label: "Form" }, { key: "requester_name", label: "Raised by" },
          { key: "department", label: "Department" }, { key: "status", label: "Status" }, { key: "submitted_at", label: "Raised" },
          { key: "decided_at", label: "Decided" }, { key: "with_whom", label: "With" },
          { key: "stage", label: "Stage" }, { key: "waiting_since", label: "Waiting since" }, { key: "due_at", label: "Due" },
          { key: "priority", label: "Priority" }, { key: "flag", label: "Flag" },
          ...answerCols,
        ],
        list.map((r) => ({
          reference: r.reference, form: r.form, requester_name: r.requester_name, department: r.department,
          status: STATUS_WORD[r.status] ?? r.status, submitted_at: fmtDate(r.submitted_at), decided_at: fmtDate(r.decided_at),
          with_whom: r.with_whom, stage: r.stage,
          waiting_since: fmtDate(r.waiting_since), due_at: fmtDate(r.due_at), priority: r.priority, flag: r.flag,
          ...(answers[r.id] ?? {}),
        })));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The workbook could not be made");
    }
  };

  const counts = useMemo(() => ({
    open: (rows ?? []).filter((r) => ["submitted", "in_progress", "on_hold"].includes(r.status)).length,
    overdue: (rows ?? []).filter((r) => r.overdue).length,
    reminders: (rows ?? []).filter((r) => r.remind_on).length,
  }), [rows]);

  const ctl: React.CSSProperties = { height: 36, boxSizing: "border-box", border: "1px solid #EAEAEC", borderRadius: 9, background: "#FFFFFF", fontSize: 13, color: "#0F0F12", padding: "0 8px" };
  const th: React.CSSProperties = { textAlign: "left", fontSize: 12.5, fontWeight: 400, color: "#6B6B76", padding: "10px 12px", background: "#F7F8FA", borderBottom: "1px solid #EEF0F4", whiteSpace: "nowrap" };
  const td: React.CSSProperties = { padding: "12px 12px", borderBottom: "1px solid #F2F4F7", verticalAlign: "top" };
  const moreOn = !!(filters.priority || filters.from || filters.to || filters.decided_from || filters.decided_to || filters.answer || filters.answer_field || filters.overdue || filters.flagged);
  const stat = (label: string, value: number | string, color?: string, bg?: string) => (
    <div style={{ border: "1px solid #EAEAEC", borderRadius: 14, background: bg ?? "#FFFFFF", padding: "14px 16px", display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={{ fontSize: 12.5, color: "#6B6B76" }}>{label}</span>
      <span style={{ fontSize: 24, lineHeight: 1.1, fontWeight: 500, letterSpacing: "-0.02em", color: color ?? "#0F0F12", fontVariantNumeric: "tabular-nums" }}>{value}</span>
    </div>
  );
  const lbl = (text: string, child: React.ReactNode) => (
    <label className="flex flex-col" style={{ gap: 6 }}><span style={{ fontSize: 13, fontWeight: 500, color: "#0F0F12" }}>{text}</span>{child}</label>
  );

  return (
    <div className="mx-auto flex flex-col" style={{ maxWidth: 1480, padding: "18px 28px 48px", gap: 16 }}>
      <div className="flex flex-wrap items-end justify-between" style={{ gap: 12, padding: "4px 2px 0" }}>
        <div className="flex flex-col" style={{ gap: 4, maxWidth: 680 }}>
          <h1 style={{ margin: 0, fontSize: 15, fontWeight: 500, color: "#0F0F12", letterSpacing: "-0.01em" }}>Trackers</h1>
          <p style={{ margin: 0, fontSize: 13.5, color: "#6B6B76" }}>The main tracker follows every request. Saved trackers are filtered views; set a reminder on any request.</p>
        </div>
        <div className="flex flex-wrap" style={{ gap: 8 }}>
          {tracker && mine && dirty && <button type="button" style={btnDark} onClick={() => void save(false)}>Save changes</button>}
          {tracker && mine && <button type="button" style={{ ...btn, color: "#A3352C" }} onClick={() => void remove()} title="Remove this tracker"><Trash2 size={14} />Remove</button>}
          <button type="button" style={btn} onClick={() => void loadRows(filters)}><RefreshCw size={14} />Refresh</button>
          <button type="button" style={btn} onClick={() => void exportExcel()} disabled={!rows?.length}><Download size={14} />Excel</button>
        </div>
      </div>

      <div className="flex flex-col min-w-0" style={{ gap: 14 }}>
        <div className="flex flex-wrap items-center justify-between" style={{ gap: 10 }}>
          <div role="tablist" aria-label="Trackers" data-testid="tracker-list" className="flex"
               style={{ maxWidth: "100%", gap: 2, padding: 4, ...CARD16, borderRadius: 12, overflowX: "auto" }}>
            {[{ id: MAIN, name: "Main tracker", shared_with: "everyone" as const }, ...trackers].map((t) => {
              const sel = current === t.id;
              return (
                <button key={t.id} type="button" role="tab" aria-selected={sel} onClick={() => open(t.id)}
                        title={t.id === MAIN ? "Every request" : `${SHARE[(t as Tracker).shared_with]}${(t as Tracker).description ? ` · ${(t as Tracker).description}` : ""}`}
                        style={{ display: "inline-flex", alignItems: "center", height: 34, padding: "0 14px", border: 0, borderRadius: 9, fontSize: 14, whiteSpace: "nowrap", cursor: "pointer",
                                 background: sel ? PRIMARY : "transparent", color: sel ? "#FFFFFF" : "#27272A", fontWeight: sel ? 500 : 400 }}>
                  {t.name}
                </button>
              );
            })}
          </div>
          <button type="button" style={btn} onClick={() => setSaving({ name: "", description: "", shared: "me" })}><Plus size={14} />Save this view</button>
        </div>
        {tracker?.description && <p style={{ fontSize: 13, color: "#3F3F46", margin: 0 }}>{tracker.description} <span style={{ color: "#9A9AA3" }}>· {SHARE[tracker.shared_with]}</span></p>}

        <section className="tr-stats grid" aria-label="Summary" style={{ gap: 12 }}>
          {stat("Requests", rows ? rows.length : "…")}
          {stat("Open", counts.open, "#0F0F12")}
          {stat("Overdue", counts.overdue, counts.overdue ? "#B4372D" : undefined, counts.overdue ? "#FFFAFA" : undefined)}
          {stat("With your reminder", counts.reminders)}
        </section>

        <div className="flex flex-wrap items-center" style={{ gap: 8, position: "relative" }} data-testid="tracker-filters" ref={moreRef as React.RefObject<HTMLDivElement>}>
          <label style={{ flex: "1 1 260px", minWidth: 200, position: "relative", display: "block" }}>
            <span className="sr-only">Reference, form, person or any answer</span>
            <Search size={14} style={{ position: "absolute", left: 10, top: 11, color: "#9A9AA3" }} />
            <input type="search" aria-label="Search the tracker" placeholder="Reference, form, person or any answer" value={filters.search ?? ""}
                   onChange={(e) => set({ search: e.target.value || undefined })} style={{ ...ctl, width: "100%", padding: "0 10px 0 31px" }} />
          </label>
          <select aria-label="Form" style={{ ...ctl, maxWidth: 220 }} value={filters.forms?.length === 1 ? filters.forms[0] : ""}
            onChange={(e) => set({ forms: e.target.value ? [e.target.value] : [] })}>
            <option value="">{filters.forms && filters.forms.length > 1 ? `${filters.forms.length} forms` : "Every form"}</option>
            {forms.map((f) => <option key={f}>{f}</option>)}
          </select>
          <select aria-label="Status" style={ctl} value={statusKey(filters.statuses)}
            onChange={(e) => set({ statuses: STATUS_SETS.find((x) => x.key === e.target.value)?.statuses ?? [] })}>
            {STATUS_SETS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          <select aria-label="Department" style={ctl} value={filters.departments?.[0] ?? ""}
            onChange={(e) => set({ departments: e.target.value ? [e.target.value] : [] })}>
            <option value="">Every department</option>
            {departments.map((d) => <option key={d}>{d}</option>)}
          </select>
          <button type="button" aria-expanded={moreOpen} onClick={() => setMoreOpen(!moreOpen)}
                  style={{ ...btn, background: moreOn ? "#F3F5F8" : "#FFFFFF" }}><SlidersHorizontal size={14} />More filters{moreOn ? " ·" : ""}</button>
          {moreOpen && (
            <div data-testid="tracker-more-filters" className="flex flex-col"
                 style={{ position: "absolute", right: 0, top: 46, width: 360, maxWidth: "100%", padding: 16, gap: 12, ...CARD16, borderRadius: 12, boxShadow: "0 12px 32px -8px rgba(16,16,24,0.18), 0 2px 6px rgba(16,16,24,0.06)", zIndex: 10 }}>
              {lbl("Priority", (
                <select aria-label="Priority" style={field} value={filters.priority ?? ""} onChange={(e) => set({ priority: e.target.value || undefined })}>
                  <option value="">Any priority</option><option value="urgent">Urgent</option><option value="high">High</option><option value="normal">Normal</option>
                </select>
              ))}
              <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                {lbl("Raised from", <DateInput aria-label="From" style={field} value={filters.from ?? ""} onChange={(iso) => set({ from: iso || undefined })} />)}
                {lbl("to", <DateInput aria-label="To" style={field} value={filters.to ?? ""} onChange={(iso) => set({ to: iso || undefined })} />)}
              </div>
              <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                {lbl("Decided from", <DateInput aria-label="Decided from" style={field} value={filters.decided_from ?? ""} onChange={(iso) => set({ decided_from: iso || undefined })} />)}
                {lbl("to", <DateInput aria-label="Decided to" style={field} value={filters.decided_to ?? ""} onChange={(iso) => set({ decided_to: iso || undefined })} />)}
              </div>
              {lbl("Answer is exactly", (
                <input aria-label="An answer exactly" placeholder="e.g. a reference number" style={field}
                       value={filters.answer ?? ""} onChange={(e) => set({ answer: e.target.value || undefined })} />
              ))}
              {lbl("Date answer", (
                <select aria-label="Date answer" style={field} value={filters.answer_field ?? ""}
                  onChange={(e) => set({ answer_field: e.target.value || undefined, ...(e.target.value ? {} : { answer_from: undefined, answer_to: undefined }) })}>
                  <option value="">A date answer…</option>
                  {dateFields.map((f) => <option key={f}>{f}</option>)}
                </select>
              ))}
              {filters.answer_field && (
                <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  {lbl("between", <DateInput aria-label="Date answer from" style={field} value={filters.answer_from ?? ""} onChange={(iso) => set({ answer_from: iso || undefined })} />)}
                  {lbl("and", <DateInput aria-label="Date answer to" style={field} value={filters.answer_to ?? ""} onChange={(iso) => set({ answer_to: iso || undefined })} />)}
                </div>
              )}
              <div className="flex" style={{ gap: 16, fontSize: 13, color: "#27272A" }}>
                <label className="flex items-center" style={{ gap: 7 }}>
                  <input type="checkbox" checked={!!filters.overdue} onChange={(e) => set({ overdue: e.target.checked || undefined })} style={{ accentColor: "#1F1F22", margin: 0 }} />Overdue only
                </label>
                <label className="flex items-center" style={{ gap: 7 }}>
                  <input type="checkbox" checked={!!filters.flagged} onChange={(e) => set({ flagged: e.target.checked || undefined })} style={{ accentColor: "#1F1F22", margin: 0 }} />Flagged only
                </label>
              </div>
              <div className="flex justify-between" style={{ gap: 8 }}>
                <button type="button" style={btn} onClick={() => set({ priority: undefined, from: undefined, to: undefined, decided_from: undefined, decided_to: undefined, answer: undefined, answer_field: undefined, answer_from: undefined, answer_to: undefined, overdue: undefined, flagged: undefined })}>Clear</button>
                <button type="button" style={btnDark} onClick={() => setMoreOpen(false)}>Done</button>
              </div>
            </div>
          )}
        </div>

        <section aria-label={tracker?.name ?? "Main tracker"} style={{ ...CARD16, overflow: "hidden" }}>
          <div className="flex items-center justify-between" style={{ gap: 8, padding: "13px 16px", borderBottom: "1px solid #EEF0F4" }}>
            <span style={{ fontSize: 14.5, fontWeight: 500, color: "#0F0F12" }}>{tracker?.name ?? "Main tracker"}</span>
            <span style={{ fontSize: 12.5, color: "#6B6B76" }}>{rows ? `${rows.length} request${rows.length === 1 ? "" : "s"}` : "Loading…"}</span>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", minWidth: 900, borderCollapse: "collapse", fontSize: 13.5, color: "#0F0F12" }} data-testid="tracker-rows">
              <thead>
                <tr>
                  {["Reference", "Form", "Raised by", "Status", "With", "Waiting since", "Due · overdue", "Remind"].map((h) => (
                    <th key={h} scope="col" style={{ ...th, textAlign: h === "Remind" ? "right" : "left" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(rows ?? []).map((r) => (
                  <tr key={r.id} className="row">
                    <td style={{ ...td, whiteSpace: "nowrap", fontWeight: 500 }}>
                      <Link to="/status/$submissionId" params={{ submissionId: r.id }} style={{ color: "#3F3F46", fontVariantNumeric: "tabular-nums", textDecoration: "none" }}>{r.reference ?? "Open"}</Link>
                    </td>
                    <td style={td}>{r.form}</td>
                    <td style={{ ...td, whiteSpace: "nowrap" }} title={r.department ?? undefined}>
                      {r.requester_name ?? r.requester}
                      {r.department && <span style={{ display: "block", fontSize: 12, color: "#9A9AA3" }}>{r.department}</span>}
                    </td>
                    <td style={{ ...td, whiteSpace: "nowrap" }}>
                      <StatusBadge status={r.status as never} size="sm" />
                      {(r.priority !== "normal" || r.flag) && (
                        <span className="flex flex-wrap" style={{ gap: 4, marginTop: 4 }}>
                          {r.priority !== "normal" && <Tag tone={r.priority === "urgent" ? "red" : "blue"}>{r.priority === "urgent" ? "Urgent" : "High"}</Tag>}
                          {r.flag && <Tag tone="amber">{r.flag}</Tag>}
                        </span>
                      )}
                    </td>
                    <td style={{ ...td, color: "#3F3F46", minWidth: 140 }}>
                      {r.with_whom ?? "—"}{r.stage && <span style={{ display: "block", fontSize: 12, color: "#9A9AA3" }}>{r.stage}</span>}
                    </td>
                    <td style={{ ...td, whiteSpace: "nowrap", color: "#6B6B76", fontVariantNumeric: "tabular-nums" }}>{fmtDate(r.waiting_since)}</td>
                    <td style={{ ...td, whiteSpace: "nowrap" }}>
                      {r.due_at ? (r.overdue
                        ? <span style={{ display: "inline-flex", alignItems: "center", height: 24, padding: "0 8px", borderRadius: 6, background: "#FDEEEC", color: "#A3352C", fontSize: 12.5, fontVariantNumeric: "tabular-nums" }}>{fmtDate(r.due_at)} · overdue</span>
                        : <span style={{ color: "#3F3F46", fontVariantNumeric: "tabular-nums" }}>{fmtDate(r.due_at)}</span>) : <span style={{ color: "#9A9AA3" }}>—</span>}
                    </td>
                    <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                      {/* The bell opens a small card under it, like the filters menu:
                          inline, the date, note and Set ran off the right of the table. */}
                      <Popover open={reminding?.id === r.id} onOpenChange={(o) => setReminding(o ? { id: r.id, on: r.remind_on ?? todayInOrg(), note: r.reminder_note ?? "" } : null)}>
                        <PopoverTrigger asChild>
                          <button
                            type="button"
                            title={r.reminder_note ?? "Remind me about this on a day I choose"}
                            aria-label={r.remind_on ? `Remind me — set for ${fmtDate(r.remind_on)}` : "Remind me"}
                            aria-pressed={!!r.remind_on}
                            style={{ height: 32, minWidth: 32, padding: r.remind_on ? "0 9px" : 0, borderRadius: 8, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5, cursor: "pointer", fontSize: 12.5,
                                     ...(r.remind_on ? { border: "1px solid #CFDFF1", background: "#EEF4FB", color: "#3F3F46" } : { border: "1px solid transparent", background: "transparent", color: "#9A9AA3" }) }}
                          >
                            <Bell size={15} />{r.remind_on ? fmtDate(r.remind_on) : null}
                          </button>
                        </PopoverTrigger>
                        <PopoverContent align="end" sideOffset={6} className="p-0"
                          style={{ width: 280, padding: 14, ...CARD16, borderRadius: 12, boxShadow: "0 12px 32px -8px rgba(16,16,24,0.18), 0 2px 6px rgba(16,16,24,0.06)", display: "flex", flexDirection: "column", gap: 10 }}>
                          {reminding?.id === r.id && (
                            <>
                              <div style={{ fontSize: 13.5, fontWeight: 500, color: "#0F0F12" }}>Remind me</div>
                              <label className="flex flex-col" style={{ gap: 5 }}>
                                <span style={{ fontSize: 12.5, color: "#6B6B76" }}>On</span>
                                <DateInput aria-label="Remind me on" min={todayInOrg()} style={{ ...ctl, width: "100%" }}
                                  value={reminding.on} onChange={(iso) => setReminding({ ...reminding, on: iso })} />
                              </label>
                              <label className="flex flex-col" style={{ gap: 5 }}>
                                <span style={{ fontSize: 12.5, color: "#6B6B76" }}>Note <span style={{ color: "#9A9AA3" }}>(optional)</span></span>
                                <input aria-label="Reminder note" placeholder="e.g. Call if still pending" style={{ ...ctl, width: "100%" }}
                                  value={reminding.note} onChange={(e) => setReminding({ ...reminding, note: e.target.value })}
                                  onKeyDown={(e) => { if (e.key === "Enter" && reminding.on) void remind(r.id, reminding.on, reminding.note); }} />
                              </label>
                              <div className="flex items-center" style={{ gap: 6, marginTop: 2 }}>
                                {r.remind_on && <button type="button" style={{ ...btn, height: 32 }} onClick={() => void remind(r.id, null, "")}>Clear</button>}
                                <span style={{ flex: 1 }} />
                                <button type="button" style={{ ...btn, height: 32 }} onClick={() => setReminding(null)}>Cancel</button>
                                <button type="button" style={{ ...btnDark, height: 32, padding: "0 14px" }} disabled={!reminding.on} onClick={() => void remind(r.id, reminding.on, reminding.note)}>Set</button>
                              </div>
                            </>
                          )}
                        </PopoverContent>
                      </Popover>
                    </td>
                  </tr>
                ))}
                {rows && rows.length === 0 && (
                  <tr><td colSpan={8} style={{ padding: "22px 16px", color: "#9A9AA3", textAlign: "center" }}>Nothing matches.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <Modal open={!!saving} onClose={() => setSaving(null)} title="Save this view as a tracker" sub="Keeps the current filters"
        foot={<>
          <button type="button" style={btn} onClick={() => setSaving(null)}>Cancel</button>
          <button type="button" style={{ ...btnDark, opacity: saving?.name.trim() ? 1 : 0.55 }} disabled={!saving?.name.trim()} onClick={() => void save(true)}>Save tracker</button>
        </>}>
        {saving && (
          <>
            {lbl("Name", <input aria-label="Tracker name" style={field} value={saving.name} onChange={(e) => setSaving({ ...saving, name: e.target.value })} placeholder="e.g. Vendor gifts this quarter" />)}
            {lbl("What it is for", <input aria-label="Tracker description" style={field} value={saving.description} onChange={(e) => setSaving({ ...saving, description: e.target.value })} placeholder="Optional" />)}
            {lbl("Shared with", (
              <select aria-label="Shared with" style={field} value={saving.shared} onChange={(e) => setSaving({ ...saving, shared: e.target.value as Tracker["shared_with"] })}>
                <option value="me">Only me</option><option value="department">My department</option><option value="everyone">Everyone</option>
              </select>
            ))}
          </>
        )}
      </Modal>
    </div>
  );
}
