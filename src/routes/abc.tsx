// =====================================================================
// The ABC Portal.
//
// SOW v1.1, §2.1 "ABC Portal": the Gift, Hospitality & Entertainment and
// Political & Charitable Donation declarations, and Advance Adjustment
// after them; accessors (any two clear before the approver), approvers
// by financial threshold, documents with tags and versions, trackers,
// export, date and reference search, access logs, mobile.
//
// All of that was built, but spread over Available Forms, Pending
// Approvals, Trackers, Documents and the Audit Centre — there was no one
// place that was the portal. This is it: the forms and how each is
// routed, what is waiting on you as an accessor or approver, the
// declarations you can see, their latest documents, and the way to the
// tracker, search, export and logs.
//
// The ABC forms are the published ones keyed "abc" (Form settings ›
// Keywords), so a form added later, or renamed, joins by its keyword.
// =====================================================================

import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { AlertCircle, ArrowRight, Check, ClipboardList, Clock, FileSearch, FileSpreadsheet, FolderSearch, MoreHorizontal, ScrollText, Search, Settings2, SlidersHorizontal } from "lucide-react";
import { db } from "@/lib/db";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { listDocuments, type DocumentRow } from "@/lib/attachment-fn";
import { StatusBadge, type StatusKey } from "@/components/StatusBadge";
import { CARD, Card, Page, PRIMARY } from "@/components/admin/kit";
import { fmtDate } from "@/lib/dates";
import { abcAllowed } from "@/components/shell/Sidebar";
import { useOutsideClose } from "@/components/campaigns/Bits";

export const Route = createFileRoute("/abc")({
  head: () => ({ meta: [{ title: "ABC Portal · Admin Services Portal" }] }),
  component: AbcPortal,
});

type Form = { id: string; name: string; category: string | null; classification: string | null; owner_department: string | null };
type Rule = { form_template_id: string; step_index: number | null; label: string | null; stage_label: string | null; approver_user_id: string | null; quorum: number | null };
type Sub = { id: string; ref_number: string | null; form_template_id: string; submitted_by: string | null; status: string; submitted_at: string | null; flag: string | null };
type Step = { id: string; submission_id: string; approver_user_id: string; stage_label: string | null; lane_label: string | null; deadline_at: string | null; status: string };
type Person = { employee_id: string; name: string; department: string | null };
type Phase = { submission_id: string; approver_user_id: string; step_index: number | null; status: string; quorum: number | null; deadline_at: string | null; acted_at: string | null; created_at: string | null; stage_label: string | null; lane_label: string | null; id: string };
/** What a declaration is about, read from its own answers. */
type Facts = { counterparty?: string; value?: number; kind?: string; date?: string };

// "Northgate Logistics Ltd." and "northgate logistics" are one party.
function partyKey(v: string): string {
  return v.toLowerCase().replace(/[.,]/g, " ").replace(/\b(ltd|limited|plc|inc|co|company|pvt|private)\b/g, " ").replace(/\s+/g, " ").trim();
}

const OPEN = new Set(["submitted", "in_progress", "on_hold"]);

// How a rule reads to a person.
function stageName(r: Rule): string {
  if (r.stage_label) return r.stage_label;
  switch (r.label) {
    case "line_manager": return "Line manager";
    case "skip_level": return "Manager's manager";
    case "department_head": return "Head of department";
    case "hrbp": return "HR business partner";
    case "cxo": return "CXO";
    case "slab_finance": return "Finance, by amount";
    default: return "Approver";
  }
}

function AbcPortal() {
  const { currentUser } = useCurrentUser();
  const me = currentUser.employee_id;
  const [forms, setForms] = useState<Form[] | null>(null);
  const [rules, setRules] = useState<Rule[]>([]);
  const [subs, setSubs] = useState<Sub[]>([]);
  const [steps, setSteps] = useState<Step[]>([]);
  const [mine, setMine] = useState<Step[]>([]);
  const [people, setPeople] = useState<Map<string, Person>>(new Map());
  const [docs, setDocs] = useState<DocumentRow[]>([]);
  const [tracker, setTracker] = useState<string | null>(null);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [phases, setPhases] = useState<Phase[]>([]);
  const [facts, setFacts] = useState<Map<string, Facts>>(new Map());
  const [find, setFind] = useState<{ q: string; on: "raised" | "decided"; from: string; to: string }>({ q: "", on: "raised", from: "", to: "" });
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>("clear");
  const [filt, setFilt] = useState(false);
  const filtRef = useOutsideClose(filt, () => setFilt(false));

  useEffect(() => {
    let live = true;
    void (async () => {
      const { data: f } = await db.from("form_templates").select("id, name, category, classification, keywords, owner_department")
        .eq("status", "published").order("name");
      const abc = ((f ?? []) as (Form & { keywords: string[] | null; owner_department: string | null })[])
        .filter((x) => (x.keywords ?? []).some((k) => k.trim().toLowerCase() === "abc"));
      if (!live) return;
      const ok = abcAllowed(currentUser, { abcDepartments: abc.map((x) => x.owner_department ?? "").filter(Boolean) });
      setAllowed(ok);
      if (!ok) return;
      setForms(abc);
      const ids = abc.map((x) => x.id);
      if (!ids.length) return;

      const [{ data: r }, { data: s }, { data: pend }, { data: t }] = await Promise.all([
        db.from("approval_rules").select("form_template_id, step_index, label, stage_label, approver_user_id, quorum").in("form_template_id", ids).order("step_index"),
        db.from("form_submissions").select("id, ref_number, form_template_id, submitted_by, status, submitted_at, flag")
          .in("form_template_id", ids).neq("status", "draft").order("submitted_at", { ascending: false }).limit(500),
        db.from("approval_requests").select("id, submission_id, approver_user_id, stage_label, lane_label, deadline_at, status")
          .eq("approver_user_id", me).in("status", ["pending", "clarification"]),
        db.from("trackers").select("id, name, filters").order("name"),
      ]);
      if (!live) return;
      const list = (s ?? []) as Sub[];
      setRules((r ?? []) as Rule[]);
      setSubs(list);
      const subIds = new Set(list.map((x) => x.id));
      setMine(((pend ?? []) as Step[]).filter((p) => subIds.has(p.submission_id)));

      // The tracker kept for these forms, if there is one.
      const names = new Set(abc.map((x) => x.name));
      const tr = ((t ?? []) as { id: string; name: string; filters: { forms?: string[] } | null }[])
        .find((x) => (x.filters?.forms ?? []).some((n) => names.has(n)));
      setTracker(tr?.id ?? null);

      // Who each open one is with, and the people named on the page.
      const openIds = list.filter((x) => OPEN.has(x.status)).slice(0, 200).map((x) => x.id);
      const { data: st } = openIds.length
        ? await db.from("approval_requests").select("id, submission_id, approver_user_id, stage_label, lane_label, deadline_at, status, step_index, quorum, acted_at, created_at")
            .in("submission_id", openIds).in("status", ["pending", "clarification", "approved", "waiting"])
        : { data: [] };
      if (!live) return;
      setPhases((st ?? []) as Phase[]);
      setSteps(((st ?? []) as Step[]).filter((x) => x.status === "pending" || x.status === "clarification"));

      // Each declaration's counterparty, value, type and date: the form's
      // first plain text, money, choice and date questions.
      const { data: ff } = await db.from("form_fields").select("form_template_id, field_name, field_type, order_index").in("form_template_id", ids).order("order_index");
      const pick = new Map<string, { counterparty?: string; value?: string; kind?: string; date?: string }>();
      for (const fld of (ff ?? []) as { form_template_id: string; field_name: string; field_type: string }[]) {
        const m = pick.get(fld.form_template_id) ?? {};
        if (fld.field_type === "text" && !m.counterparty && !/reference/i.test(fld.field_name)) m.counterparty = fld.field_name;
        if (fld.field_type === "money" && !m.value) m.value = fld.field_name;
        if (fld.field_type === "select" && !m.kind) m.kind = fld.field_name;
        if (fld.field_type === "date" && !m.date) m.date = fld.field_name;
        pick.set(fld.form_template_id, m);
      }
      const wanted = new Set([...pick.values()].flatMap((m) => Object.values(m)).filter(Boolean) as string[]);
      const all: { submission_id: string; field_name: string; value: string | null }[] = [];
      const subList = list.map((x) => x.id);
      for (let i = 0; i < subList.length && wanted.size; i += 200) {
        const { data: v } = await db.from("submission_values").select("submission_id, field_name, value")
          .in("submission_id", subList.slice(i, i + 200)).in("field_name", [...wanted]);
        all.push(...((v ?? []) as typeof all));
      }
      if (!live) return;
      const formOf = new Map(list.map((x) => [x.id, x.form_template_id]));
      const fx = new Map<string, Facts>();
      for (const v of all) {
        const m = pick.get(formOf.get(v.submission_id) ?? "") ?? {};
        const f = fx.get(v.submission_id) ?? {};
        const val = (v.value ?? "").trim();
        if (!val) continue;
        if (v.field_name === m.counterparty) f.counterparty = val;
        if (v.field_name === m.value && !Number.isNaN(Number(val.replace(/,/g, "")))) f.value = Number(val.replace(/,/g, ""));
        if (v.field_name === m.kind) f.kind = val;
        if (v.field_name === m.date) f.date = val;
        fx.set(v.submission_id, f);
      }
      setFacts(fx);
      const who = new Set<string>();
      list.slice(0, 50).forEach((x) => x.submitted_by && who.add(x.submitted_by));
      ((st ?? []) as Step[]).forEach((x) => who.add(x.approver_user_id));
      ((r ?? []) as Rule[]).forEach((x) => x.approver_user_id && who.add(x.approver_user_id));
      if (who.size) {
        const { data: p } = await db.from("employees").select("employee_id, name, department").in("employee_id", [...who]);
        if (live) setPeople(new Map(((p ?? []) as Person[]).map((x) => [x.employee_id, x])));
      }

      // The latest documents on them, newest first.
      const docLists = await Promise.all(abc.map((x) => listDocuments({ data: { form: x.name, versions: "current" } }).catch(() => null)));
      if (!live) return;
      setDocs(docLists.flatMap((d) => d?.rows ?? []).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 8));
    })();
    return () => { live = false; };
  }, [me, currentUser.department, currentUser.permissions.join(",")]);

  const formName = useMemo(() => new Map((forms ?? []).map((f) => [f.id, f.name])), [forms]);
  const nameOf = (id: string | null) => (id ? people.get(id)?.name ?? id : "—");
  const subById = useMemo(() => new Map(subs.map((s) => [s.id, s])), [subs]);

  // The route each form takes, phase by phase; a phase of several named
  // people (the accessors) says how many of them must clear it, and who.
  type RouteStep = { name: string; need?: number; of?: number; who?: string[] };
  const routeOf = (formId: string): RouteStep[] => {
    const phases = new Map<number, Rule[]>();
    for (const r of rules.filter((x) => x.form_template_id === formId)) {
      const k = r.step_index ?? 0;
      phases.set(k, [...(phases.get(k) ?? []), r]);
    }
    return [...phases.entries()].sort((a, b) => a[0] - b[0]).map(([, rs]) => {
      const first = rs[0];
      const named = rs.filter((x) => x.approver_user_id && !["slab_finance", "line_manager"].includes(x.label ?? ""));
      if (named.length > 1) {
        return {
          name: stageName(first),
          need: first.quorum && first.quorum < named.length ? first.quorum : named.length,
          of: named.length,
          who: named.map((x) => nameOf(x.approver_user_id).split(" ")[0]).sort((a, b) => a.localeCompare(b)),
        };
      }
      return { name: stageName(first) };
    });
  };
  // The accessor groups across the ABC forms, said once.
  const groups = useMemo(() => {
    const seen = new Map<string, RouteStep>();
    for (const f of forms ?? []) for (const st of routeOf(f.id)) if (st.who) seen.set(`${st.name}|${st.need}|${st.who.join(",")}`, st);
    return [...seen.values()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forms, rules, people]);

  const counts = useMemo(() => {
    const c = { open: 0, approved: 0, rejected: 0, thisMonth: 0 };
    const month = new Date().toISOString().slice(0, 7);
    for (const s of subs) {
      if (OPEN.has(s.status)) c.open++;
      else if (s.status === "completed") c.approved++;
      else if (s.status === "rejected") c.rejected++;
      if (String(s.submitted_at ?? "").startsWith(month) || (s.submitted_at && new Date(s.submitted_at).toISOString().startsWith(month))) c.thisMonth++;
    }
    return c;
  }, [subs]);

  // Awaiting clearance: declarations whose live phase is the accessors'
  // (several people, any N of them) — "Any two Accessors will give
  // clearance to proceed for approver" (SOW v1.1, ABC Portal).
  const clearance = useMemo(() => {
    const bySub = new Map<string, Phase[]>();
    for (const p of phases) bySub.set(p.submission_id, [...(bySub.get(p.submission_id) ?? []), p]);
    const out: { sub: Sub; rows: Phase[]; cleared: Phase[]; need: number; since: string | null; due: string | null; mineId: string | null }[] = [];
    for (const [sid, rows] of bySub) {
      const sub = subById.get(sid);
      if (!sub || !OPEN.has(sub.status)) continue;
      const live = rows.filter((r) => r.status === "pending" || r.status === "clarification");
      if (!live.length) continue;
      const step = Math.min(...live.map((r) => r.step_index ?? 0));
      const phase = rows.filter((r) => (r.step_index ?? 0) === step && r.status !== "waiting");
      if (phase.length < 2) continue;
      const cleared = phase.filter((r) => r.status === "approved");
      const need = phase[0].quorum ?? phase.length;
      const open = phase.filter((r) => r.status === "pending" || r.status === "clarification");
      const since = phase.map((r) => String(r.created_at ?? "")).filter(Boolean).sort()[0] ?? null;
      const due = open.map((r) => String(r.deadline_at ?? "")).filter(Boolean).sort()[0] ?? null;
      const mineRow = open.find((r) => r.approver_user_id === me);
      out.push({ sub, rows: phase, cleared, need, since, due, mineId: mineRow?.id ?? null });
    }
    // Soonest due first, then oldest.
    return out.sort((a, b) => String(a.due ?? "9").localeCompare(String(b.due ?? "9")) || String(a.since ?? "").localeCompare(String(b.since ?? "")));
  }, [phases, subById, me]);

  // On the way: declarations still with an earlier step (the line manager)
  // whose route comes to the accessors next. They are in nobody's
  // clearance queue yet, which read as "missing".
  const onTheWay = useMemo(() => {
    const bySub = new Map<string, Phase[]>();
    for (const p of phases) bySub.set(p.submission_id, [...(bySub.get(p.submission_id) ?? []), p]);
    const out: { sub: Sub; withWhom: string[] }[] = [];
    for (const [sid, rows] of bySub) {
      const sub = subById.get(sid);
      if (!sub || !OPEN.has(sub.status)) continue;
      const live = rows.filter((r) => r.status === "pending" || r.status === "clarification");
      if (!live.length) continue;
      const step = Math.min(...live.map((r) => r.step_index ?? 0));
      if (rows.filter((r) => (r.step_index ?? 0) === step).length > 1) continue; // at clearance already
      const groupAhead = [...new Set(rows.filter((r) => (r.step_index ?? 0) > step).map((r) => r.step_index ?? 0))]
        .some((k) => rows.filter((r) => (r.step_index ?? 0) === k).length > 1);
      if (groupAhead) out.push({ sub, withWhom: live.filter((r) => (r.step_index ?? 0) === step).map((r) => r.approver_user_id) });
    }
    return out;
  }, [phases, subById]);

  // Repeat counterparties: "Same vendor/person may appear in different ABC
  // cases ... Tagging enables quick retrieval of all related records."
  const repeats = useMemo(() => {
    const groups = new Map<string, { name: string; subs: Sub[]; total: number; spellings: Map<string, number> }>();
    for (const s of subs) {
      const f = facts.get(s.id);
      if (!f?.counterparty) continue;
      const k = partyKey(f.counterparty);
      if (!k) continue;
      const g = groups.get(k) ?? { name: f.counterparty, subs: [], total: 0, spellings: new Map<string, number>() };
      g.spellings.set(f.counterparty, (g.spellings.get(f.counterparty) ?? 0) + 1);
      g.subs.push(s);
      g.total += f.value ?? 0;
      groups.set(k, g);
    }
    // Named the way most declarations spell it, not shouted in capitals.
    for (const g of groups.values()) {
      g.name = [...g.spellings.entries()].sort((a, b) =>
        Number(a[0] === a[0].toUpperCase()) - Number(b[0] === b[0].toUpperCase()) || b[1] - a[1])[0][0];
    }
    return [...groups.values()].filter((g) => g.subs.length > 1).sort((a, b) => b.subs.length - a.subs.length || b.total - a.total).slice(0, 8);
  }, [subs, facts]);

  if (allowed === false) {
    return (
      <Page title="ABC Portal">
        <Card><div style={{ fontSize: 13.5, color: "#3F3F46" }}>The ABC Portal is for Compliance and administrators. To declare a gift, hospitality or a donation, use <Link to="/forms" style={{ color: "#3F3F46" }}>Available Forms</Link>.</div></Card>
      </Page>
    );
  }

  if (forms && forms.length === 0) {
    return (
      <Page title="ABC Portal" intro="Anti-bribery and corruption declarations.">
        <Card><div style={{ fontSize: 13.5, color: "#3F3F46" }}>No published form is marked as an ABC form yet. A form joins the portal when its keywords include <strong>abc</strong> (Form Builder › Form settings › Keywords).</div></Card>
      </Page>
    );
  }

  const stat = (label: string, value: number | string, dot?: string, tone?: string) => (
    <div style={{ ...CARD, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
      <span style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12.5, color: "#6B6B76" }}>
        {dot && <span style={{ width: 7, height: 7, borderRadius: "50%", background: dot }} />}{label}
      </span>
      <span style={{ fontSize: 26, lineHeight: 1.1, fontWeight: 500, letterSpacing: "-0.02em", color: tone ?? "#0F0F12", fontVariantNumeric: "tabular-nums" }}>{value}</span>
    </div>
  );

  const words = ["none", "one", "two", "three", "four", "five", "six"];
  const accessorLine = groups.map((g) => `Any ${g.need === g.of ? "" : (words[g.need ?? 0] ?? g.need) + " of "}${g.who!.join(", ")} clear it`).join(" · ");
  const open = (id: string) => void navigate({ to: "/status/$submissionId", params: { submissionId: id } });
  const trackerSearch = (q?: string) => ({ ...(tracker ? { open: tracker } : {}), ...(q ? { q } : {}) });

  const TABS: { id: Tab; label: string; count: number }[] = [
    { id: "clear", label: "Awaiting clearance", count: clearance.length },
    { id: "decl", label: "Declarations", count: subs.length },
    { id: "docs", label: "Latest documents", count: docs.length },
    { id: "cp", label: "Repeat counterparties", count: repeats.length },
    { id: "forms", label: "Forms and routes", count: (forms ?? []).length },
  ];

  const findGo = (e: React.FormEvent) => {
    e.preventDefault();
    const search: Record<string, string> = {};
    if (tracker) search.open = tracker;
    if (find.q.trim()) search.q = find.q.trim();
    if (find.from) search[find.on === "raised" ? "from" : "dfrom"] = find.from;
    if (find.to) search[find.on === "raised" ? "to" : "dto"] = find.to;
    void navigate({ to: "/trackers", search: search as never });
  };

  return (
    <Page full title="ABC Portal"
      intro="Gift, hospitality and donation declarations, from clearance to approval.">
      <div data-testid="abc-portal" className="flex flex-col" style={{ gap: 16 }}>
        <section className="abc-stats grid" style={{ gap: 12 }} aria-label="Summary" data-testid="abc-stats">
          {stat("Waiting on you", mine.length, mine.length ? "#A87A5C" : undefined, mine.length ? "#74543F" : undefined)}
          {stat("Open declarations", counts.open)}
          {stat("Raised this month", counts.thisMonth)}
          {stat("Approved", counts.approved, "#527B60", "#3D5C47")}
          {stat("Rejected", counts.rejected, "#D9534A", counts.rejected ? "#B4372D" : undefined)}
        </section>

        <div className="flex flex-col" style={{ gap: 12 }}>
          <div className="flex flex-wrap items-center justify-between" style={{ gap: 10 }}>
            <div role="tablist" aria-label="Sections" className="flex"
                 style={{ maxWidth: "100%", gap: 2, padding: 4, ...CARD, borderRadius: 12, overflowX: "auto" }}>
              {TABS.map((t) => {
                const sel = t.id === tab;
                return (
                  <button key={t.id} type="button" role="tab" aria-selected={sel} onClick={() => setTab(t.id)}
                          style={{ display: "inline-flex", alignItems: "center", gap: 7, height: 34, padding: "0 14px", border: 0, borderRadius: 9, fontSize: 14, whiteSpace: "nowrap", cursor: "pointer",
                                   background: sel ? PRIMARY : "transparent", color: sel ? "#FFFFFF" : "#3F3F46", fontWeight: sel ? 500 : 400 }}>
                    {t.label}
                    <span style={{ fontWeight: 400, fontSize: 12.5, fontVariantNumeric: "tabular-nums", color: sel ? "#B9C1CE" : "#9A9AA3" }}>{t.count}</span>
                  </button>
                );
              })}
            </div>

            {/* Find a declaration: "To track document based on date and/or
                reference number" — by reference, counterparty or any answer,
                raised or decided between two dates. Results open in the tracker. */}
            <form role="search" ref={filtRef as React.RefObject<HTMLFormElement>} onSubmit={findGo} data-testid="abc-find" className="flex items-center"
                  style={{ gap: 6, position: "relative", flex: "0 1 380px", minWidth: 260 }}>
              <label style={{ flex: 1, minWidth: 0, position: "relative", display: "block" }}>
                <span className="sr-only">Find a declaration</span>
                <Search size={14} style={{ position: "absolute", left: 10, top: 10, color: "#9A9AA3" }} />
                <input type="search" aria-label="Find a declaration" placeholder="Find a declaration"
                       title="Reference number, counterparty, person or any answer"
                       value={find.q} onChange={(e) => setFind({ ...find, q: e.target.value })}
                       style={{ height: 34, boxSizing: "border-box", width: "100%", padding: "0 10px 0 31px", border: "1px solid #EAEAEC", borderRadius: 8, background: "#FFFFFF", fontSize: 13, color: "#0F0F12" }} />
              </label>
              <button type="button" aria-label="Date filters" aria-expanded={filt} onClick={() => setFilt(!filt)}
                      style={{ height: 34, padding: "0 10px", border: "1px solid #EAEAEC", background: filt || find.from || find.to ? "#F3F5F8" : "#FFFFFF", borderRadius: 8, fontSize: 13, color: "#6B6B76", display: "inline-flex", alignItems: "center", gap: 6 }}>
                <SlidersHorizontal size={14} />Filters
              </button>
              <Tools tracker={trackerSearch()} />
              {/* right: 40 keeps the dates under Filters, past the tools menu button (34 + 6). */}
              {filt && (
                <div style={{ position: "absolute", top: 42, right: 40, width: 280, padding: 14, ...CARD, borderRadius: 12, boxShadow: "0 12px 32px -8px rgba(16,16,24,0.18), 0 2px 6px rgba(16,16,24,0.06)", display: "flex", flexDirection: "column", gap: 10, zIndex: 10 }}>
                  <label className="flex flex-col" style={{ gap: 5 }}>
                    <span style={{ fontSize: 12.5, color: "#6B6B76" }}>Dated by</span>
                    <select aria-label="Dated by" value={find.on} onChange={(e) => setFind({ ...find, on: e.target.value as "raised" | "decided" })} style={ctl}>
                      <option value="raised">Raised</option>
                      <option value="decided">Approval or rejection</option>
                    </select>
                  </label>
                  <div className="grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
                    <label className="flex flex-col" style={{ gap: 5 }}>
                      <span style={{ fontSize: 12.5, color: "#6B6B76" }}>From</span>
                      <input type="date" aria-label="From date" value={find.from} onChange={(e) => setFind({ ...find, from: e.target.value })} style={ctl} />
                    </label>
                    <label className="flex flex-col" style={{ gap: 5 }}>
                      <span style={{ fontSize: 12.5, color: "#6B6B76" }}>To</span>
                      <input type="date" aria-label="To date" value={find.to} onChange={(e) => setFind({ ...find, to: e.target.value })} style={ctl} />
                    </label>
                  </div>
                  <button type="submit" style={{ height: 34, border: 0, background: PRIMARY, borderRadius: 8, fontSize: 13, fontWeight: 500, color: "#FFFFFF", cursor: "pointer" }}>Find</button>
                </div>
              )}
            </form>
          </div>

          {/* Awaiting clearance: the accessors' queue */}
          {tab === "clear" && (
            <Panel foot={<>
              <div className="flex flex-wrap items-center" style={{ gap: 8 }} data-testid="abc-on-the-way">
                {onTheWay.length > 0 && <span style={{ fontSize: 12.5, color: "#6B6B76" }} title="Still with the line manager; they come to the accessors once approved">On the way</span>}
                {onTheWay.map((o) => (
                  <Link key={o.sub.id} to="/status/$submissionId" params={{ submissionId: o.sub.id }}
                        title={`Raised by ${nameOf(o.sub.submitted_by)}`}
                        style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 26, padding: "0 9px", border: "1px solid #EAEAEC", borderRadius: 7, background: "#FFFFFF", fontSize: 12.5, textDecoration: "none" }}>
                    <span style={{ color: "#3F3F46", fontVariantNumeric: "tabular-nums" }}>{o.sub.ref_number}</span>
                    <span style={{ color: "#6B6B76" }}>with {o.withWhom.map((w) => nameOf(w).split(" ")[0]).join(", ")}</span>
                  </Link>
                ))}
              </div>
              {accessorLine && <span style={{ fontSize: 12.5, color: "#6B6B76" }}>{accessorLine}</span>}
            </>}>
              {clearance.length === 0 ? (
                <Empty testid="abc-clearance-empty">Nothing is waiting for accessor clearance.</Empty>
              ) : (
                <Table min={860} head={["Reference", "Raised by", "Type", "Counterparty", ["Amount", "right"], "Cleared", "Due", ""]} testid="abc-clearance">
                  {clearance.map((c, i) => {
                    const f = facts.get(c.sub.id) ?? {};
                    const late = !!c.due && new Date(c.due) < new Date();
                    const last = i === clearance.length - 1;
                    return (
                      <tr key={c.sub.id} className="row" onClick={() => open(c.sub.id)} style={{ cursor: "pointer" }}>
                        <Td tight last={last} strong><Ref id={c.sub.id} ref_number={c.sub.ref_number} /></Td>
                        <Td tight last={last}><span title={people.get(c.sub.submitted_by ?? "")?.department ?? undefined}>{nameOf(c.sub.submitted_by)}</span></Td>
                        <Td tight wrap last={last}><span style={{ color: "#6B6B76" }}>{f.kind ?? formName.get(c.sub.form_template_id)}</span></Td>
                        <Td tight wrap last={last}>{f.counterparty ?? "—"}</Td>
                        <Td tight last={last} right><span style={{ fontVariantNumeric: "tabular-nums" }}>{f.value != null ? `BDT ${f.value.toLocaleString("en-IN")}` : "—"}</span></Td>
                        <Td tight last={last}>
                          <span className="inline-flex items-center" style={{ gap: 8 }} data-testid="abc-clearance-progress"
                                title={`${c.cleared.length} of ${c.need} cleared`}>
                            <span style={{ color: c.cleared.length ? "#3F3F46" : "#74543F", fontVariantNumeric: "tabular-nums" }}>
                              {c.cleared.length}/{c.need}<span className="sr-only"> cleared</span>
                            </span>
                            {c.cleared.map((r) => (
                              <span key={r.id} title={`Cleared ${fmtDate(r.acted_at)}`}
                                    style={{ display: "inline-flex", alignItems: "center", gap: 4, height: 24, padding: "0 8px", borderRadius: 6, border: "1px solid #EAEAEC", fontSize: 12.5 }}>
                                <Check size={11} strokeWidth={2.6} color="#527B60" aria-label="cleared" />{nameOf(r.approver_user_id).split(" ")[0]}
                              </span>
                            ))}
                          </span>
                        </Td>
                        <Td tight last={last}>
                          {c.due ? (
                            <span className="inline-flex items-center" style={{ gap: 5, color: late ? "#B4372D" : "#3F3F46" }}>
                              {late ? <AlertCircle size={13} /> : <Clock size={13} />}{late ? "Overdue" : "Due"} {fmtDate(c.due)}
                            </span>
                          ) : <span style={{ color: "#9A9AA3" }}>—</span>}
                        </Td>
                        <Td tight last={last} right>
                          {c.mineId ? (
                            <Link to="/approvals" search={{ focus: c.sub.id } as never} onClick={(e) => e.stopPropagation()}
                                  style={{ display: "inline-flex", alignItems: "center", height: 28, padding: "0 11px", borderRadius: 8, background: PRIMARY, color: "#fff", fontSize: 12.5, fontWeight: 500, textDecoration: "none" }}>
                              Clear it
                            </Link>
                          ) : c.cleared.some((r) => r.approver_user_id === me) ? (
                            <span style={{ fontSize: 12.5, color: "#9A9AA3" }}>You cleared it</span>
                          ) : null}
                        </Td>
                      </tr>
                    );
                  })}
                </Table>
              )}
            </Panel>
          )}

          {/* The declarations this person can see */}
          {tab === "decl" && (
            <Panel foot={<>
              <span style={{ fontSize: 12.5, color: "#6B6B76" }}>
                {subs.length > 12 ? `Latest 12 of ${subs.length} declarations; the tracker has all of them, with filters, reminders and Excel export` : `${subs.length} declarations`}
              </span>
            </>}>
              {subs.length === 0 ? <Empty>None you can see yet.</Empty> : (
                <Table min={900} head={["Reference", "Form", "Raised by", "Raised", "Status", "Stage", "With"]} testid="abc-declarations">
                  {subs.slice(0, 12).map((s, i, arr) => {
                    const at = steps.filter((x) => x.submission_id === s.id);
                    const last = i === arr.length - 1;
                    return (
                      <tr key={s.id} className="row" onClick={() => open(s.id)} style={{ cursor: "pointer" }}>
                        <Td last={last} strong><Ref id={s.id} ref_number={s.ref_number} /></Td>
                        <Td last={last}>{formName.get(s.form_template_id)}</Td>
                        <Td last={last}>
                          {nameOf(s.submitted_by)}
                          {people.get(s.submitted_by ?? "")?.department && <span style={{ color: "#9A9AA3" }}> · {people.get(s.submitted_by ?? "")?.department}</span>}
                        </Td>
                        <Td last={last}><span style={{ color: "#6B6B76", fontVariantNumeric: "tabular-nums" }}>{fmtDate(s.submitted_at)}</span></Td>
                        <Td last={last}><StatusBadge status={s.status as StatusKey} size="sm" /></Td>
                        <Td last={last}><span style={{ color: "#6B6B76" }}>{at.length ? at[0].stage_label ?? at[0].lane_label ?? "Approval" : "—"}</span></Td>
                        <Td last={last}>{at.length ? at.map((x) => nameOf(x.approver_user_id).split(" ")[0]).join(", ") : <span style={{ color: "#6B6B76" }}>—</span>}</Td>
                      </tr>
                    );
                  })}
                </Table>
              )}
            </Panel>
          )}

          {/* Latest documents */}
          {tab === "docs" && (
            <Panel foot={<>
              <span style={{ fontSize: 12.5, color: "#6B6B76" }}>{docs.length} most recent files</span>
            </>}>
              {docs.length === 0 ? <Empty>No documents on ABC declarations you can see.</Empty> : (
                <Table min={900} head={["File", "Size", "Form", "Reference", "Tags"]} testid="abc-documents">
                  {docs.map((d, i) => {
                    const last = i === docs.length - 1;
                    const ext = (d.file_name.split(".").pop() ?? "").toUpperCase().slice(0, 4);
                    const red = ext === "PDF";
                    return (
                      <tr key={d.id} className="row">
                        <Td last={last} strong>
                          {/* A download, not a page: it names who opened it for the access log. */}
                          <a href={`/files/${d.id}?by=${encodeURIComponent(me)}`} download={d.file_name} title={d.description ?? undefined}
                             style={{ display: "inline-flex", alignItems: "center", gap: 10, color: "#0F0F12", maxWidth: 380, textDecoration: "none" }}>
                            <span style={{ width: 28, height: 28, borderRadius: 7, background: red ? "#FDF2F1" : "#EEF4FB", color: red ? "#B4372D" : "#3F3F46", fontSize: 10, fontWeight: 500, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{ext || "FILE"}</span>
                            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{d.file_name}</span>
                          </a>
                        </Td>
                        <Td last={last}><span style={{ color: "#6B6B76" }}>{d.version > 1 ? `v${d.version} · ` : ""}{fileSize(d.size_bytes)}</span></Td>
                        <Td last={last}><span style={{ color: "#6B6B76" }}>{d.form}</span></Td>
                        <Td last={last}><Ref id={d.submission_id} ref_number={d.ref_number} /></Td>
                        <Td last={last}>
                          <span className="inline-flex" style={{ gap: 4 }}>
                            {(d.tags ?? []).map((t) => (
                              <Link key={t} to="/documents" search={{ tag: t } as never}
                                    style={{ display: "inline-flex", alignItems: "center", height: 24, padding: "0 8px", borderRadius: 6, background: "#F3F5F8", fontSize: 12.5, color: "#3F3F46", textDecoration: "none" }}>#{t}</Link>
                            ))}
                          </span>
                        </Td>
                      </tr>
                    );
                  })}
                </Table>
              )}
            </Panel>
          )}

          {/* Repeat counterparties: "Same vendor/person may appear in
              different ABC cases ... Tagging enables quick retrieval of all
              related records." Each opens the tracker searched for it. */}
          {tab === "cp" && (
            <Panel foot={<span style={{ fontSize: 12.5, color: "#6B6B76" }}>Counterparties in more than one declaration</span>}>
              {repeats.length === 0 ? <Empty testid="abc-repeats-empty">No counterparty appears in more than one declaration.</Empty> : (
                <Table min={760} head={["Counterparty", "People", "Latest", "Declarations", ["Total", "right"]]} testid="abc-repeats">
                  {repeats.map((g, i) => {
                    const last = i === repeats.length - 1;
                    const many = g.subs.length >= 3;
                    return (
                      <tr key={g.name} className="row" style={{ cursor: "pointer" }}
                          onClick={() => void navigate({ to: "/trackers", search: trackerSearch(g.name) as never })}>
                        <Td last={last} strong>
                          <Link to="/trackers" search={trackerSearch(g.name) as never} onClick={(e) => e.stopPropagation()} style={{ color: "#0F0F12", textDecoration: "none" }}>{g.name}</Link>
                        </Td>
                        <Td last={last}><span style={{ color: "#6B6B76" }}>{[...new Set(g.subs.map((x) => nameOf(x.submitted_by).split(" ")[0]))].slice(0, 4).join(", ")}</span></Td>
                        <Td last={last}><span onClick={(e) => e.stopPropagation()}><Ref id={g.subs[0].id} ref_number={g.subs[0].ref_number} /></span></Td>
                        <Td last={last}>
                          <span style={{ display: "inline-flex", alignItems: "center", height: 24, padding: "0 8px", borderRadius: 6, background: many ? "#FDEEEC" : "#F8F3EF", fontSize: 12.5, color: many ? "#A3352C" : "#74543F" }}>{g.subs.length} declarations</span>
                        </Td>
                        <Td last={last} right><span style={{ fontVariantNumeric: "tabular-nums" }}>{g.total > 0 ? `BDT ${g.total.toLocaleString("en-IN")}` : "—"}</span></Td>
                      </tr>
                    );
                  })}
                </Table>
              )}
            </Panel>
          )}

          {/* The ABC forms and how each is routed — for reference; people
              declare from Available Forms. */}
          {tab === "forms" && (
            <Panel foot={<>
              <span style={{ fontSize: 12.5, color: "#6B6B76" }}>
                {groups.map((g) => `${g.name}: ${g.need === g.of ? "all" : `any ${g.need}`} of ${g.who!.join(", ")}`).join(" · ")}
              </span>
            </>}>
              <Table min={760} head={["Form", "Team", "Route", ["On record", "right"]]} testid="abc-forms">
                {(forms ?? []).map((f, i, arr) => {
                  const last = i === arr.length - 1;
                  return (
                    <tr key={f.id} className="row">
                      <Td last={last} strong>{f.name}</Td>
                      <Td last={last}><span style={{ color: "#6B6B76" }}>{f.owner_department ?? f.category ?? "—"}</span></Td>
                      <Td last={last}>
                        <span className="inline-flex items-center flex-wrap" style={{ gap: 6 }}>
                          {routeOf(f.id).map((r, j) => (
                            <span key={j} className="inline-flex items-center" style={{ gap: 6 }}>
                              {j > 0 && <ArrowRight size={12} color="#B9B9C0" />}
                              <span title={r.who ? `${r.need === r.of ? "All" : `Any ${r.need}`} of ${r.who.join(", ")}` : undefined}
                                    style={{ display: "inline-flex", alignItems: "center", height: 24, padding: "0 8px", borderRadius: 6, background: "#F2F4F7", border: "1px solid #EEF0F4", fontSize: 12.5, color: "#27272A" }}>
                                {r.name}{r.who && <span style={{ color: "#9A9AA3" }}>&nbsp;· {r.need === r.of ? "all" : `any ${r.need}`} of {r.of}</span>}
                              </span>
                            </span>
                          ))}
                        </span>
                      </Td>
                      <Td last={last} right><span style={{ fontVariantNumeric: "tabular-nums" }}>{subs.filter((x) => x.form_template_id === f.id).length}</span></Td>
                    </tr>
                  );
                })}
              </Table>
            </Panel>
          )}
        </div>

      </div>
    </Page>
  );
}

type Tab = "clear" | "decl" | "docs" | "cp" | "forms";

const ctl: React.CSSProperties = { height: 34, boxSizing: "border-box", padding: "0 10px", border: "1px solid #EAEAEC", borderRadius: 8, background: "#FFFFFF", fontSize: 13, color: "#0F0F12", width: "100%" };

function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// One tab's card: its table, and a footer line with where to go next.
function Panel({ children, foot }: { children: React.ReactNode; foot?: React.ReactNode }) {
  return (
    <section role="tabpanel" style={{ ...CARD, overflow: "hidden" }}>
      {children}
      {foot && (
        <div className="flex flex-wrap items-center justify-between" style={{ gap: "8px 16px", padding: "11px 16px", borderTop: "1px solid #EEF0F4", background: "#F7F8FA" }}>
          {foot}
        </div>
      )}
    </section>
  );
}

function Table({ head, children, min, testid }: { head: (string | [string, "right"])[]; children: React.ReactNode; min: number; testid: string }) {
  return (
    <div style={{ overflowX: "auto", position: "relative" }} data-testid={testid}>
      <table style={{ width: "100%", minWidth: min, borderCollapse: "collapse", fontSize: 13.5, color: "#0F0F12" }}>
        <thead>
          <tr>
            {head.map((h, i) => {
              const [label, align] = Array.isArray(h) ? h : [h, "left"];
              return (
                <th key={i} scope="col" style={{ textAlign: align as "left" | "right", fontSize: 12.5, fontWeight: 400, color: "#6B6B76", padding: "10px 16px", background: "#F7F8FA", borderBottom: "1px solid #EEF0F4", whiteSpace: "nowrap" }}>{label}</th>
              );
            })}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function Td({ children, last, strong, right, wrap, tight }: { children?: React.ReactNode; last?: boolean; strong?: boolean; right?: boolean; wrap?: boolean; tight?: boolean }) {
  return (
    <td style={{ padding: tight ? "13px 12px" : "13px 16px", whiteSpace: wrap ? "normal" : "nowrap", minWidth: wrap ? 120 : undefined, borderBottom: last ? 0 : "1px solid #F2F4F7", fontWeight: strong ? 500 : 400, textAlign: right ? "right" : "left" }}>{children}</td>
  );
}

function Ref({ id, ref_number }: { id: string; ref_number: string | null }) {
  return (
    <Link to="/status/$submissionId" params={{ submissionId: id }} onClick={(e) => e.stopPropagation()}
          style={{ color: "#3F3F46", fontVariantNumeric: "tabular-nums", textDecoration: "none" }}>{ref_number ?? "—"}</Link>
  );
}

/**
 * Everything else the SOW asks of the portal (tracker, documents, reports,
 * access logs, one's own declarations, the forms' routes), one click away.
 * The design drops the row of link tiles and the tabs' "Open tracker" style
 * footer links, so they live under this menu beside Filters.
 */
function Tools({ tracker }: { tracker: object }) {
  const [open, setOpen] = useState(false);
  const ref = useOutsideClose(open, () => setOpen(false));
  const links: { to: string; search?: object; Icon: typeof ClipboardList; title: string }[] = [
    { to: "/trackers", search: tracker, Icon: ClipboardList, title: "Open tracker" },
    { to: "/documents", Icon: FolderSearch, title: "Search all documents" },
    { to: "/reports", Icon: FileSpreadsheet, title: "Reports" },
    { to: "/admin/audit", Icon: ScrollText, title: "Access logs" },
    { to: "/submissions", Icon: FileSearch, title: "My declarations" },
    { to: "/builder", Icon: Settings2, title: "Open Form Builder" },
  ];
  return (
    <span ref={ref as React.RefObject<HTMLSpanElement>} style={{ position: "relative", flexShrink: 0 }}>
      <button type="button" aria-label="ABC tools" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}
              style={{ width: 34, height: 34, border: "1px solid #EAEAEC", background: open ? "#F3F5F8" : "#FFFFFF", borderRadius: 8, color: "#6B6B76", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
        <MoreHorizontal size={16} />
      </button>
      {open && (
        <nav role="menu" aria-label="ABC tools" data-testid="abc-links"
             style={{ position: "absolute", left: 0, top: 40, minWidth: 210, padding: 5, background: "#FFFFFF", border: "1px solid #EAEAEC", borderRadius: 11, boxShadow: "0 12px 32px -8px rgba(16,16,24,0.18)", display: "flex", flexDirection: "column", gap: 1, zIndex: 10 }}>
          {links.map((l) => (
            <Link key={l.title} to={l.to as never} search={l.search as never} className="hover:bg-zinc-50"
                  style={{ display: "flex", alignItems: "center", gap: 9, height: 34, padding: "0 12px", borderRadius: 7, fontSize: 13, color: "#27272A", textDecoration: "none", whiteSpace: "nowrap" }}>
              <l.Icon size={14} color="#6B6B76" />{l.title}
            </Link>
          ))}
        </nav>
      )}
    </span>
  );
}

function Empty({ children, testid }: { children: React.ReactNode; testid?: string }) {
  return <div data-testid={testid} style={{ padding: "22px 16px", fontSize: 13, color: "#9A9AA3" }}>{children}</div>;
}
