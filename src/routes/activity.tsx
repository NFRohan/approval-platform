import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { actionWords, entityWord, plainDetail } from "@/lib/activity-words";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { CalendarDays, Download, FileText, Megaphone, Search, Settings, Truck, User } from "lucide-react";
import { db } from "@/lib/db";
import { fmtDateTime } from "@/lib/dates";
import { todayInOrg } from "@/lib/workdays";
import { downloadSheet } from "@/lib/sheet-fn";

export const Route = createFileRoute("/activity")({
  // Global search sends a person here — it is the only page that can
  // answer "what has this person been doing".
  validateSearch: (search: Record<string, unknown>): { actor?: string } => ({
    actor: typeof search.actor === "string" ? search.actor : undefined,
  }),
  head: () => ({ meta: [{ title: "Activity Log · Admin Services Portal" }] }),
  component: ActivityPage,
});

type LogRow = {
  id: string; actor_id: string | null; action: string; entity_type: string; entity_id: string; detail: string | null; created_at: string;
  actorName?: string;
  /** What the entry is about, by its own name: a request's reference and form, a form, a notice. */
  subject?: { label: string; sub?: string; to?: string };
};

/** One change inside a configuration entry: added, removed or changed, and what. */
type Change = { sign: "+" | "−" | "~"; text: string; noun: string; time: string };

/** One card on the timeline: an entry, or a save's worth of changes to one form. */
type Item = { key: string; rows: LogRow[]; at: string; kind: string; changes: Change[] };

const PAGE = 200;
const TABS: { id: string; label: string; types: string[] }[] = [
  { id: "all", label: "All", types: [] },
  { id: "requests", label: "Requests", types: ["form_submission"] },
  { id: "movement", label: "Movement Orders", types: ["movement_order"] },
  { id: "notices", label: "Notices", types: ["notice"] },
  { id: "configuration", label: "Configuration", types: ["form_template"] },
];
const NOUN: Record<string, [string, string]> = {
  fields: ["field", "fields"], "approval rules": ["approver", "approvers"], "money slabs": ["money band", "money bands"],
  "notification rules": ["notification", "notifications"], form: ["form", "form"],
};

const dhakaDay = (iso: string) => todayInOrg(new Date(iso));
const dhakaTime = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" });

/** A configuration entry's detail, as its changes: "Leave Application — fields: 2 added: Reason · Handover note". */
function changesOf(r: LogRow): Change[] {
  const m = /^.*? — (form|fields|approval rules|money slabs|notification rules): (.*)$/s.exec(r.detail ?? "");
  const time = dhakaTime(r.created_at);
  if (!m) return [];
  const [, what, rest] = m;
  const [one, many] = NOUN[what] ?? [what, what];
  const named = /^(\d+) (added|removed): (.*)$/s.exec(rest);
  if (named) {
    const sign = named[2] === "added" ? "+" : "−";
    return named[3].split(" · ").filter(Boolean).map((t) => ({ sign, text: t, noun: one, time }));
  }
  const counted = /^(\d+) (added|removed)$/.exec(rest);
  if (counted) return [{ sign: counted[2] === "added" ? "+" : "−", text: `${counted[1]} ${Number(counted[1]) === 1 ? one : many} ${counted[2]}`, noun: "", time }];
  if (what === "form") {
    if (rest === "created") return [{ sign: "+", text: "Form created", noun: "", time }];
    return [{ sign: "~", text: rest.charAt(0).toUpperCase() + rest.slice(1), noun: "form", time }];
  }
  // An update: "Leave type (is required) · Reason (field name)".
  return rest.split(" · ").map((t) => {
    const u = /^(.*) \((.*)\)$/.exec(t);
    return { sign: "~" as const, text: u ? `${u[1]} — ${u[2]}` : t, noun: one, time };
  });
}

function ActivityPage() {
  const { actor } = Route.useSearch();
  const navigate = useNavigate();
  const [rows, setRows] = useState<LogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [tab, setTab] = useState("all");
  const [person, setPerson] = useState("");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});

  // A page of the log, newest first; before a time for the earlier pages.
  const fetchPage = useCallback(async (before: string | null) => {
    let query = db.from("activity_log").select("*").order("created_at", { ascending: false });
    if (actor) query = query.eq("actor_id", actor);
    if (before) query = query.lt("created_at", before);
    const { data } = await query.limit(PAGE);
    const list = (data ?? []) as LogRow[];
    const actorIds = Array.from(new Set(list.map((r) => r.actor_id).filter(Boolean) as string[]));
    const ids = (t: string) => Array.from(new Set(list.filter((r) => r.entity_type === t).map((r) => r.entity_id)));
    const [emps, subs, forms, notices, moves] = await Promise.all([
      actorIds.length ? db.from("employees").select("employee_id, name").in("employee_id", actorIds) : Promise.resolve({ data: [] }),
      ids("form_submission").length ? db.from("form_submissions").select("id, ref_number, form_template_id").in("id", ids("form_submission")) : Promise.resolve({ data: [] }),
      ids("form_template").length ? db.from("form_templates").select("id, name").in("id", ids("form_template")) : Promise.resolve({ data: [] }),
      ids("notice").length ? db.from("notices").select("id, title").in("id", ids("notice")) : Promise.resolve({ data: [] }),
      ids("movement_order").length ? db.from("movement_orders").select("id, ref_number, item_name").in("id", ids("movement_order")) : Promise.resolve({ data: [] }),
    ]);
    const nameOf = new Map(((emps.data ?? []) as { employee_id: string; name: string }[]).map((e) => [e.employee_id, e.name]));
    const subRows = (subs.data ?? []) as { id: string; ref_number: string | null; form_template_id: string }[];
    const formIds = Array.from(new Set(subRows.map((x) => x.form_template_id)));
    const { data: subForms } = formIds.length ? await db.from("form_templates").select("id, name").in("id", formIds) : { data: [] };
    const formName = new Map([...((subForms ?? []) as { id: string; name: string }[]), ...((forms.data ?? []) as { id: string; name: string }[])].map((f) => [f.id, f.name]));
    const subById = new Map(subRows.map((x) => [x.id, x]));
    const noticeById = new Map(((notices.data ?? []) as { id: string; title: string }[]).map((n) => [n.id, n.title]));
    const moveById = new Map(((moves.data ?? []) as { id: string; ref_number: string | null; item_name: string | null }[]).map((m) => [m.id, m]));
    for (const r of list) {
      if (r.actor_id) r.actorName = nameOf.get(r.actor_id);
      if (r.entity_type === "form_submission") {
        const x = subById.get(r.entity_id);
        if (x) r.subject = { label: x.ref_number ?? "a request", sub: formName.get(x.form_template_id), to: `/status/${x.id}` };
      } else if (r.entity_type === "form_template") {
        // A form's name as it is now, else the name its entry was written with.
        const named = formName.get(r.entity_id) ?? /^(.*?) — /.exec(r.detail ?? "")?.[1];
        if (named) r.subject = { label: named, to: formName.has(r.entity_id) ? `/builder?templateId=${r.entity_id}` : undefined };
      } else if (r.entity_type === "notice" && noticeById.get(r.entity_id)) {
        r.subject = { label: noticeById.get(r.entity_id)!, to: `/notices/${r.entity_id}` };
      } else if (r.entity_type === "movement_order" && moveById.get(r.entity_id)) {
        const m = moveById.get(r.entity_id)!;
        r.subject = { label: m.ref_number ?? "a movement order", sub: m.item_name ?? undefined };
      }
    }
    return list;
  }, [actor]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void fetchPage(null).then((list) => { if (active) { setRows(list); setMore(list.length === PAGE); setLoading(false); } });
    return () => { active = false; };
  }, [fetchPage]);

  const loadEarlier = async () => {
    const last = rows[rows.length - 1];
    if (!last) return;
    const list = await fetchPage(last.created_at);
    setRows((r) => [...r, ...list]);
    setMore(list.length === PAGE);
  };

  // The rows as cards: one save's changes to one form (same person, same
  // form, within two minutes) are one card; everything else is its own.
  const items = useMemo(() => {
    const out: Item[] = [];
    for (const r of rows) {
      const prev = out[out.length - 1];
      const isCfg = r.entity_type === "form_template" && (r.action === "configuration_changed" || r.action === "created");
      if (isCfg && prev && prev.kind === "form_template" && prev.rows[0].entity_id === r.entity_id && prev.rows[0].actor_id === r.actor_id
          && Math.abs(new Date(prev.rows[prev.rows.length - 1].created_at).getTime() - new Date(r.created_at).getTime()) <= 120_000) {
        prev.rows.push(r);
        prev.changes.push(...changesOf(r));
        continue;
      }
      out.push({ key: r.id, rows: [r], at: r.created_at, kind: r.entity_type, changes: isCfg ? changesOf(r) : [] });
    }
    return out;
  }, [rows]);

  const people = useMemo(() => {
    const m = new Map<string, string>();
    rows.forEach((r) => { if (r.actor_id) m.set(r.actor_id, r.actorName ?? r.actor_id); });
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [rows]);

  const matches = (it: Item) => {
    const r = it.rows[0];
    if (person && r.actor_id !== person) return false;
    const s = q.trim().toLowerCase();
    if (!s) return true;
    return it.rows.some((x) => `${x.actorName ?? ""} ${x.actor_id ?? ""} ${actionWords(x.action)} ${x.detail ?? ""} ${x.subject?.label ?? ""} ${x.subject?.sub ?? ""}`.toLowerCase().includes(s));
  };
  const inTab = (it: Item, id: string) => { const t = TABS.find((x) => x.id === id)!; return !t.types.length || t.types.includes(it.kind); };
  const filtered = items.filter(matches);
  const shown = filtered.filter((it) => inTab(it, tab));
  const count = (id: string) => filtered.filter((it) => inTab(it, id)).reduce((n, it) => n + it.rows.length, 0);

  // By day, newest first.
  const days = useMemo(() => {
    const m = new Map<string, Item[]>();
    shown.forEach((it) => { const d = dhakaDay(it.at); m.set(d, [...(m.get(d) ?? []), it]); });
    return [...m.entries()];
  }, [shown]);
  const today = todayInOrg();
  const yesterday = todayInOrg(new Date(Date.now() - 86_400_000));
  const dayName = (d: string) => d === today ? "Today" : d === yesterday ? "Yesterday" : new Date(d + "T00:00:00+06:00").toLocaleDateString("en-GB", { weekday: "long", timeZone: "Asia/Dhaka" });
  const dayLong = (d: string) => new Date(d + "T00:00:00+06:00").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Dhaka" });
  const actorName = rows.find((r) => r.actor_id === actor)?.actorName ?? actor;

  async function exportIt() {
    try {
      const list = shown.flatMap((it) => it.rows);
      await downloadSheet(`activity-${todayInOrg()}.xlsx`, "Activity log", [
        { key: "when", label: "When" }, { key: "who", label: "Who" }, { key: "action", label: "Action" },
        { key: "about", label: "About" }, { key: "what", label: "What changed" }, { key: "kind", label: "Kind" },
      ], list.map((r) => ({
        when: fmtDateTime(r.created_at), who: r.actorName ?? r.actor_id, action: actionWords(r.action),
        about: r.subject ? `${r.subject.label}${r.subject.sub ? ` · ${r.subject.sub}` : ""}` : "",
        what: plainDetail(r.action, r.detail) ?? "", kind: entityWord(r.entity_type),
      })));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The workbook could not be made");
    }
  }

  const ctl: React.CSSProperties = { height: 36, boxSizing: "border-box", border: "1px solid #EAEAEC", borderRadius: 9, background: "#FFFFFF", fontSize: 13, color: "#0F0F12" };

  return (
    <div className="mx-auto flex flex-col" style={{ maxWidth: 980, padding: "18px 28px 48px", gap: 16 }}>
      <div className="flex flex-wrap items-end justify-between" style={{ gap: 12, padding: "4px 2px 0" }}>
        <div className="flex flex-col" style={{ gap: 4 }}>
          <h1 style={{ margin: 0, fontSize: 15, fontWeight: 500, color: "#0F0F12", letterSpacing: "-0.01em" }}>Activity Log</h1>
          <p style={{ margin: 0, fontSize: 13.5, color: "#6B6B76" }}>Every approval, rejection and change across the portal.</p>
        </div>
        <button type="button" onClick={() => void exportIt()} disabled={!shown.length}
                style={{ ...ctl, display: "inline-flex", alignItems: "center", gap: 7, padding: "0 14px", fontSize: 13.5, color: "#27272A", cursor: shown.length ? "pointer" : "default" }}>
          <Download size={14} />Export
        </button>
      </div>

      {actor && (
        <div className="flex items-center" style={{ gap: 12, padding: "10px 14px", background: "#EFF3F9", border: "1px solid #DCE5F2", borderRadius: 12 }}>
          <span style={{ fontSize: 13, color: "#34557F" }}>Showing only what <span style={{ fontWeight: 500 }}>{actorName}</span> did.</span>
          <button type="button" onClick={() => navigate({ to: "/activity", search: (prev) => ({ ...prev, actor: undefined }) })}
                  style={{ marginLeft: "auto", height: 30, padding: "0 12px", fontSize: 12.5, color: "#34557F", border: "1px solid #DCE5F2", background: "#FFFFFF", borderRadius: 8, cursor: "pointer" }}>
            Show everyone
          </button>
        </div>
      )}

      <div role="tablist" aria-label="Category" className="flex self-start" style={{ maxWidth: "100%", gap: 2, padding: 4, background: "#EDF0F5", borderRadius: 12, overflowX: "auto" }}>
        {TABS.map((t) => {
          const sel = tab === t.id;
          return (
            <button key={t.id} type="button" role="tab" aria-selected={sel} onClick={() => setTab(t.id)} className="utab"
                    style={{ display: "inline-flex", alignItems: "center", height: 34, padding: "0 12px", border: 0, borderRadius: 9, fontSize: 14, whiteSpace: "nowrap", cursor: "pointer",
                             ...(sel ? { background: "#FFFFFF", color: "#1B2230", fontWeight: 500, boxShadow: "0 1px 2px rgba(16,16,24,0.10), 0 0 0 1px rgba(16,16,24,0.04)" } : { background: "transparent", color: "#6B6B76" }) }}>
              {t.label}
              <span style={{ marginLeft: 7, fontSize: 11.5, fontWeight: 500, borderRadius: 9, padding: "0 6px", lineHeight: "18px", fontVariantNumeric: "tabular-nums",
                             ...(sel ? { background: "#EEF2FF", color: "#3F6399" } : { background: "rgba(255,255,255,0.7)", color: "#9A9AA3" }) }}>{count(t.id)}</span>
            </button>
          );
        })}
      </div>

      <div role="search" className="flex flex-wrap" style={{ gap: 8 }}>
        <label style={{ flex: "1 1 260px", minWidth: 0, position: "relative", display: "block" }}>
          <span className="sr-only">Search activity</span>
          <Search size={14} style={{ position: "absolute", left: 12, top: 11, color: "#9A9AA3" }} />
          <input type="search" placeholder="Search by person, form, reference or change" value={q} onChange={(e) => setQ(e.target.value)}
                 style={{ ...ctl, width: "100%", padding: "0 12px 0 34px" }} />
        </label>
        <select aria-label="Person" value={person} onChange={(e) => setPerson(e.target.value)} style={{ ...ctl, padding: "0 10px", color: "#3F3F46", maxWidth: 240 }}>
          <option value="">Anyone</option>
          {people.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </div>

      <section aria-label="Activity" className="flex flex-col" style={{ gap: 6 }} data-testid="activity-items">
        {loading ? (
          <Empty>Loading…</Empty>
        ) : days.length === 0 ? (
          <Empty>{rows.length ? "Nothing matches." : "No activity recorded yet."}</Empty>
        ) : days.map(([d, list]) => (
          <div key={d} className="flex flex-col" style={{ gap: 6, marginBottom: 10 }}>
            <div className="tl-row grid items-center" style={{ gap: "0 14px", padding: "6px 0 10px" }}>
              <span />
              <span className="flex justify-center">
                <span style={{ width: 26, height: 26, borderRadius: "50%", background: "#FFFFFF", border: "1px solid #EAEAEC", display: "flex", alignItems: "center", justifyContent: "center", color: "#6B6B76" }}>
                  <CalendarDays size={12} />
                </span>
              </span>
              <span className="flex items-center" style={{ gap: 8 }}>
                <span style={{ fontSize: 13.5, fontWeight: 500, color: "#0F0F12" }}>{dayName(d)}</span>
                <span style={{ fontSize: 12.5, color: "#9A9AA3" }}>{dayLong(d)}</span>
                <span style={{ marginLeft: "auto", fontSize: 12, color: "#3F3F46", background: "#F1F3F6", borderRadius: 6, padding: "0 7px", lineHeight: "20px" }}>
                  {list.reduce((n, it) => n + it.rows.length, 0)}
                </span>
              </span>
            </div>
            <ol className="flex flex-col" style={{ listStyle: "none", margin: 0, padding: 0, gap: 10 }}>
              {list.map((it) => <Entry key={it.key} it={it} open={!!open[it.key]} onToggle={() => setOpen((o) => ({ ...o, [it.key]: !o[it.key] }))} />)}
            </ol>
          </div>
        ))}
        {!loading && more && !q && !person && (
          <button type="button" onClick={() => void loadEarlier()} className="self-center"
                  style={{ ...ctl, padding: "0 16px", fontSize: 13, color: "#27272A", cursor: "pointer", marginTop: 4 }}>
            Show earlier activity
          </button>
        )}
      </section>
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div style={{ border: "1px solid #E3E8EF", borderRadius: 16, background: "#FFFFFF", boxShadow: "0 1px 2px rgba(16,16,24,0.04)", padding: "40px 0", textAlign: "center", fontSize: 13.5, color: "#8A94A3" }}>{children}</div>;
}

function Entry({ it, open, onToggle }: { it: Item; open: boolean; onToggle: () => void }) {
  const r = it.rows[0];
  const isCfg = it.kind === "form_template";
  const isAccount = !["form_submission", "movement_order", "notice", "form_template"].includes(it.kind);
  const tone = isCfg ? { dot: "#7A9AC8", bg: "#EEF3F8", fg: "#5B80B6" }
    : /reject|cancel/.test(r.action) ? { dot: "#D9534A", bg: "#FDEEEC", fg: "#A3352C" }
    : { dot: "#5B80B6", bg: "#EFF3F9", fg: "#3F6399" };
  const Icon = isCfg ? Settings : it.kind === "form_submission" ? FileText : it.kind === "notice" ? Megaphone : it.kind === "movement_order" ? Truck : User;
  const detail = plainDetail(r.action, r.detail);
  const added = it.changes.filter((c) => c.sign === "+").length;
  const removed = it.changes.filter((c) => c.sign === "−").length;
  const changed = it.changes.filter((c) => c.sign === "~").length;
  const created = it.changes.some((c) => c.text === "Form created");
  const summary = [added ? `${added} added` : "", removed ? `${removed} removed` : "", changed ? `${changed} changed` : ""].filter(Boolean).join(", ");

  // The sentence: who did what to what.
  let verb: string;
  if (isCfg) verb = created ? "created" : r.action === "created" && r.detail?.startsWith("Copied from") ? `copied ${r.detail.slice(12)} as` : "changed";
  else if (isAccount) verb = detail ?? actionWords(r.action);
  else verb = actionWords(r.action).toLowerCase();
  const actor = r.actorName ?? r.actor_id;

  return (
    <li className="tl-row grid items-start" style={{ position: "relative", gap: "0 14px" }} data-count={it.rows.length}>
      <span style={{ fontSize: 12.5, color: "#9A9AA3", textAlign: "right", paddingTop: 18, fontVariantNumeric: "tabular-nums" }}>{dhakaTime(it.at)}</span>
      <span className="flex justify-center" style={{ position: "relative", alignSelf: "stretch" }}>
        <span style={{ position: "absolute", top: -10, bottom: -10, width: 1, background: "#EAEAEC" }} />
        <span style={{ position: "relative", marginTop: 20, width: 9, height: 9, borderRadius: "50%", boxShadow: "0 0 0 4px #F2F4F7", background: tone.dot }} />
      </span>
      <div className="flex flex-col min-w-0" style={{ border: "1px solid #E8ECF2", borderRadius: 14, background: "#FFFFFF", boxShadow: "0 1px 2px rgba(16,16,24,0.04)", padding: "14px 16px", gap: 8 }}>
        <div className="flex items-center" style={{ gap: 10 }}>
          <span style={{ width: 28, height: 28, flexShrink: 0, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", background: tone.bg, color: tone.fg }}>
            <Icon size={14} />
          </span>
          <span className="min-w-0" style={{ flex: 1, fontSize: 13.5, color: "#3F3F46", lineHeight: 1.5 }}>
            {actor && <span style={{ color: "#0F0F12", fontWeight: 500 }}>{actor} </span>}
            {actor ? verb : verb.charAt(0).toUpperCase() + verb.slice(1)}
            {r.subject && (
              <>
                {" "}
                {r.subject.to
                  ? <Link to={r.subject.to as never} style={{ color: "#3F6399", fontWeight: 500, borderBottom: "1px solid #D3DEEF", textDecoration: "none" }}>{r.subject.label}</Link>
                  : <span style={{ color: "#0F0F12", fontWeight: 500 }}>{r.subject.label}</span>}
                {r.subject.sub && <span style={{ color: "#6B6B76" }}> · {r.subject.sub}</span>}
              </>
            )}
          </span>
          <span style={{ fontSize: 12, color: "#3F3F46", background: "#F3F5F8", borderRadius: 6, padding: "0 8px", lineHeight: "22px", whiteSpace: "nowrap" }}>
            {isCfg ? "Configuration" : entityWord(r.entity_type)}
          </span>
        </div>
        {!isCfg && !isAccount && detail && detail.toLowerCase() !== actionWords(r.action).toLowerCase() && (
          <div style={{ paddingLeft: 38, fontSize: 12.5, color: "#6B6B76", lineHeight: 1.5 }}>{detail}</div>
        )}
        {isCfg && it.changes.length > 0 && (
          <div className="flex items-center flex-wrap" style={{ gap: 10, paddingLeft: 38 }}>
            <span style={{ fontSize: 12.5, color: "#6B6B76" }}>{summary || `${it.changes.length} change${it.changes.length === 1 ? "" : "s"}`}</span>
            <button type="button" onClick={onToggle} aria-expanded={open} className="hover:bg-[#F1F3F6]"
                    style={{ height: 24, padding: "0 8px", border: 0, background: "transparent", borderRadius: 6, fontSize: 12.5, color: "#3F6399", cursor: "pointer" }}>
              {open ? "Hide" : `Show ${it.changes.length} change${it.changes.length === 1 ? "" : "s"}`}
            </button>
          </div>
        )}
        {isCfg && open && (
          <ol style={{ listStyle: "none", margin: "0 0 0 38px", padding: "4px 0", border: "1px solid #F1F3F6", borderRadius: 10, background: "#F7F8FA" }}>
            {it.changes.map((c, i) => (
              <li key={i} className="flex items-center" style={{ gap: 10, padding: "7px 12px", fontSize: 13, color: "#27272A" }}>
                <span style={{ width: 20, height: 20, borderRadius: 6, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 500, flexShrink: 0,
                               ...(c.sign === "+" ? { background: "#EAF6EF", color: "#1F6B47" } : c.sign === "−" ? { background: "#FDEEEC", color: "#A3352C" } : { background: "#F3F5F8", color: "#6B6B76" }) }}>
                  {c.sign === "~" ? "•" : c.sign}
                </span>
                <span className="min-w-0">{c.text}{c.noun && <span style={{ color: "#9A9AA3" }}> · {c.noun}</span>}</span>
                <span style={{ marginLeft: "auto", fontSize: 12, color: "#9A9AA3", fontVariantNumeric: "tabular-nums" }}>{c.time}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </li>
  );
}
