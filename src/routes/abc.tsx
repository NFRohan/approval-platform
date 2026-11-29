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
import { ClipboardList, FileSearch, FolderSearch, ScrollText, ShieldCheck, FileSpreadsheet, ArrowRight, Clock } from "lucide-react";
import { db } from "@/lib/db";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { listDocuments, type DocumentRow } from "@/lib/attachment-fn";
import { AttachmentLink } from "@/components/AttachmentLink";
import { StatusBadge, type StatusKey } from "@/components/StatusBadge";
import { Card, Page, Pill } from "@/components/admin/kit";
import { fmtDate } from "@/lib/dates";
import { abcAllowed } from "@/components/shell/Sidebar";

export const Route = createFileRoute("/abc")({
  head: () => ({ meta: [{ title: "ABC Portal · Admin Services Portal" }] }),
  component: AbcPortal,
});

type Form = { id: string; name: string; category: string | null; classification: string | null };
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

  // The route each form takes, phase by phase.
  const routeOf = (formId: string): string[] => {
    const phases = new Map<number, Rule[]>();
    for (const r of rules.filter((x) => x.form_template_id === formId)) {
      const k = r.step_index ?? 0;
      phases.set(k, [...(phases.get(k) ?? []), r]);
    }
    return [...phases.entries()].sort((a, b) => a[0] - b[0]).map(([, rs]) => {
      const first = rs[0];
      const named = rs.filter((x) => x.approver_user_id && !["slab_finance", "line_manager"].includes(x.label ?? ""));
      if (named.length > 1) {
        const q = first.quorum && first.quorum < named.length ? `any ${first.quorum} of ${named.length}` : `all ${named.length}`;
        return `${stageName(first)} (${q}: ${named.map((x) => nameOf(x.approver_user_id).split(" ")[0]).join(", ")})`;
      }
      return stageName(first);
    });
  };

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
        <Card><div style={{ fontSize: 13.5, color: "#52525B" }}>The ABC Portal is for Compliance and administrators. To declare a gift, hospitality or a donation, use <Link to="/forms" style={{ color: "#4338CA" }}>Available Forms</Link>.</div></Card>
      </Page>
    );
  }

  if (forms && forms.length === 0) {
    return (
      <Page title="ABC Portal" intro="Anti-bribery and corruption declarations.">
        <Card><div style={{ fontSize: 13.5, color: "#52525B" }}>No published form is marked as an ABC form yet. A form joins the portal when its keywords include <strong>abc</strong> (Form Builder › Form settings › Keywords).</div></Card>
      </Page>
    );
  }

  const stat = (label: string, value: number | string, tone?: string) => (
    <div className="rounded-xl bg-white" style={{ border: "1px solid #E4E4E7", padding: "14px 16px" }}>
      <div style={{ fontSize: 12, color: "#71717A" }}>{label}</div>
      <div style={{ fontSize: 26, fontWeight: 700, color: tone ?? "#18181B", marginTop: 2 }}>{value}</div>
    </div>
  );

  return (
    <Page full title="ABC Portal"
      intro="Anti-bribery and corruption: declare gifts, hospitality, entertainment and donations, settle advances against them, and follow every declaration from accessor clearance to approval, with its documents and history.">
      <div data-testid="abc-portal">
        <div className="grid gap-3 mb-5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }} data-testid="abc-stats">
          {stat("Waiting on you", mine.length, mine.length ? "#B45309" : undefined)}
          {stat("Open declarations", counts.open)}
          {stat("Raised this month", counts.thisMonth)}
          {stat("Approved", counts.approved, "#15803D")}
          {stat("Rejected", counts.rejected, counts.rejected ? "#B91C1C" : undefined)}
        </div>

        {/* Find a declaration: "To track document based on date and/or
            reference number" — by reference, counterparty or any answer,
            raised or decided between two dates. Results open in the tracker. */}
        <form
          className="rounded-xl bg-white mb-5 flex flex-wrap items-end gap-2"
          style={{ border: "1px solid #E4E4E7", padding: "14px 16px" }}
          data-testid="abc-find"
          onSubmit={(e) => {
            e.preventDefault();
            const search: Record<string, string> = {};
            if (tracker) search.open = tracker;
            if (find.q.trim()) search.q = find.q.trim();
            if (find.from) search[find.on === "raised" ? "from" : "dfrom"] = find.from;
            if (find.to) search[find.on === "raised" ? "to" : "dto"] = find.to;
            void navigate({ to: "/trackers", search: search as never });
          }}
        >
          <label className="flex flex-col gap-1" style={{ flex: "1 1 260px" }}>
            <span style={{ fontSize: 12, color: "#71717A" }}>Find a declaration</span>
            <input aria-label="Find a declaration" placeholder="Reference number, counterparty, person or any answer"
                   value={find.q} onChange={(e) => setFind({ ...find, q: e.target.value })}
                   style={{ padding: "8px 10px", fontSize: 13, border: "1px solid #E4E4E7", borderRadius: 6 }} />
          </label>
          <label className="flex flex-col gap-1">
            <span style={{ fontSize: 12, color: "#71717A" }}>Dated by</span>
            <select aria-label="Dated by" value={find.on} onChange={(e) => setFind({ ...find, on: e.target.value as "raised" | "decided" })}
                    style={{ padding: "8px 10px", fontSize: 13, border: "1px solid #E4E4E7", borderRadius: 6, background: "#fff" }}>
              <option value="raised">Raised</option>
              <option value="decided">Approval or rejection</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span style={{ fontSize: 12, color: "#71717A" }}>From</span>
            <input type="date" aria-label="From date" value={find.from} onChange={(e) => setFind({ ...find, from: e.target.value })}
                   style={{ padding: "7px 10px", fontSize: 13, border: "1px solid #E4E4E7", borderRadius: 6 }} />
          </label>
          <label className="flex flex-col gap-1">
            <span style={{ fontSize: 12, color: "#71717A" }}>To</span>
            <input type="date" aria-label="To date" value={find.to} onChange={(e) => setFind({ ...find, to: e.target.value })}
                   style={{ padding: "7px 10px", fontSize: 13, border: "1px solid #E4E4E7", borderRadius: 6 }} />
          </label>
          <button type="submit" className="inline-flex items-center gap-1 rounded-md text-[13px] font-medium"
                  style={{ padding: "8px 14px", background: "var(--color-brand-500)", color: "#fff" }}>
            <FileSearch size={14} /> Find
          </button>
        </form>

        <div className="grid gap-5 mb-5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))", alignItems: "start" }}>
          {/* Awaiting clearance: the accessors' queue */}
          <Card style={{ marginBottom: 0 }} title={<span className="inline-flex items-center gap-2">Awaiting clearance {clearance.length > 0 && <Pill tone="amber">{clearance.length}</Pill>}</span>}
                aside={<span style={{ fontSize: 12, color: "#71717A" }}>Any two accessors clear it for the approver</span>}>
            {clearance.length === 0 ? (
              <div style={{ fontSize: 13, color: "#A1A1AA" }} data-testid="abc-clearance-empty">Nothing is waiting for accessor clearance.</div>
            ) : (
              <div className="flex flex-col" data-testid="abc-clearance">
                {clearance.map((c) => {
                  const f = facts.get(c.sub.id) ?? {};
                  const late = !!c.due && new Date(c.due) < new Date();
                  return (
                    <div key={c.sub.id} className="flex items-start justify-between gap-3 flex-wrap" style={{ padding: "11px 0", borderTop: "1px solid #F4F4F5" }}>
                      <div className="min-w-0" style={{ flex: "1 1 240px" }}>
                        <div style={{ fontSize: 13.5, fontWeight: 500, color: "#18181B" }}>
                          <Link to="/status/$submissionId" params={{ submissionId: c.sub.id }} style={{ color: "#4338CA" }}>{c.sub.ref_number}</Link>
                          {" · "}{nameOf(c.sub.submitted_by)}
                          <span style={{ color: "#A1A1AA", fontWeight: 400 }}>{people.get(c.sub.submitted_by ?? "")?.department ? ` · ${people.get(c.sub.submitted_by ?? "")?.department}` : ""}</span>
                        </div>
                        <div style={{ fontSize: 12, color: "#52525B", marginTop: 2 }}>
                          {[f.kind, f.counterparty, f.value != null ? `BDT ${f.value.toLocaleString("en-IN")}` : null, f.date ? fmtDate(f.date) : null].filter(Boolean).join(" · ") || formName.get(c.sub.form_template_id)}
                        </div>
                        <div className="flex items-center gap-2 flex-wrap" style={{ marginTop: 6 }} data-testid="abc-clearance-progress">
                          <span style={{ fontSize: 12, fontWeight: 600, color: c.cleared.length ? "#15803D" : "#B45309" }}>
                            {c.cleared.length} of {c.need} cleared
                          </span>
                          {c.rows.map((r) => (
                            <Pill key={r.id} tone={r.status === "approved" ? "green" : "zinc"} title={r.status === "approved" ? `Cleared ${fmtDate(r.acted_at)}` : "Not yet"}>
                              {r.status === "approved" ? "✓ " : ""}{nameOf(r.approver_user_id).split(" ")[0]}
                            </Pill>
                          ))}
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1.5">
                        {c.due && (
                          <span className="inline-flex items-center gap-1" style={{ fontSize: 12, color: late ? "#B91C1C" : "#71717A", fontWeight: late ? 600 : 400 }}>
                            <Clock size={12} /> {late ? "Overdue since" : "Due"} {fmtDate(c.due)}
                          </span>
                        )}
                        {c.mineId ? (
                          <Link to="/approvals" search={{ focus: c.sub.id } as never}
                                className="rounded-md text-[12.5px] font-medium"
                                style={{ padding: "5px 11px", background: "var(--color-brand-500)", color: "#fff", textDecoration: "none" }}>
                            Clear it
                          </Link>
                        ) : (
                          <span style={{ fontSize: 12, color: "#A1A1AA" }}>{c.cleared.some((r) => r.approver_user_id === me) ? "You cleared it" : "Not with you"}</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {onTheWay.length > 0 && (
              <div data-testid="abc-on-the-way" style={{ marginTop: 12, paddingTop: 10, borderTop: "1px dashed #E4E4E7", fontSize: 12.5, color: "#52525B" }}>
                <span style={{ fontWeight: 600, color: "#18181B" }}>On the way:</span>{" "}
                {onTheWay.map((o, i) => (
                  <span key={o.sub.id}>
                    {i > 0 && ", "}
                    <Link to="/status/$submissionId" params={{ submissionId: o.sub.id }} style={{ color: "#4338CA" }}>{o.sub.ref_number}</Link>
                    {" "}({nameOf(o.sub.submitted_by).split(" ")[0]}, with {o.withWhom.map((w) => nameOf(w).split(" ")[0]).join(", ")})
                  </span>
                ))}
                <span style={{ color: "#71717A" }}> — still with the line manager; they come to the accessors once approved.</span>
              </div>
            )}
          </Card>

          {/* Repeat counterparties */}
          <Card style={{ marginBottom: 0 }} title="Repeat counterparties"
                aside={<span style={{ fontSize: 12, color: "#71717A" }}>In more than one declaration</span>}>
            {repeats.length === 0 ? (
              <div style={{ fontSize: 13, color: "#A1A1AA" }} data-testid="abc-repeats-empty">No counterparty appears in more than one declaration.</div>
            ) : (
              <div className="flex flex-col" data-testid="abc-repeats">
                {repeats.map((g) => (
                  <Link key={g.name} to="/trackers" search={(tracker ? { open: tracker, q: g.name } : { q: g.name }) as never}
                        className="flex items-center justify-between gap-3"
                        style={{ padding: "10px 0", borderTop: "1px solid #F4F4F5", textDecoration: "none", color: "#18181B" }}>
                    <div className="min-w-0">
                      <div style={{ fontSize: 13.5, fontWeight: 500 }}>{g.name}</div>
                      <div style={{ fontSize: 12, color: "#71717A" }}>
                        {[...new Set(g.subs.map((x) => nameOf(x.submitted_by).split(" ")[0]))].slice(0, 4).join(", ")}
                        {" · latest "}{g.subs[0].ref_number}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div style={{ fontSize: 13.5, fontWeight: 600, color: g.subs.length >= 3 ? "#B91C1C" : "#B45309" }}>{g.subs.length} declarations</div>
                      {g.total > 0 && <div style={{ fontSize: 12, color: "#71717A" }}>BDT {g.total.toLocaleString("en-IN")}</div>}
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* The declarations this person can see */}
        <Card title="Declarations" aside={tracker
          ? <Link to="/trackers" search={{ open: tracker }} style={{ fontSize: 13, color: "#4338CA" }}>Open the ABC tracker →</Link>
          : <Link to="/trackers" style={{ fontSize: 13, color: "#4338CA" }}>Trackers →</Link>}>
          {subs.length === 0 ? (
            <div style={{ fontSize: 13, color: "#A1A1AA" }}>None you can see yet.</div>
          ) : (
            <div className="overflow-x-auto" data-testid="abc-declarations">
              <table className="w-full" style={{ fontSize: 13, borderCollapse: "collapse", minWidth: 620 }}>
                <thead>
                  <tr style={{ textAlign: "left", color: "#71717A", fontSize: 12 }}>
                    <th style={{ padding: "6px 8px", fontWeight: 500 }}>Reference</th>
                    <th style={{ padding: "6px 8px", fontWeight: 500 }}>Form</th>
                    <th style={{ padding: "6px 8px", fontWeight: 500 }}>Raised by</th>
                    <th style={{ padding: "6px 8px", fontWeight: 500 }}>Raised</th>
                    <th style={{ padding: "6px 8px", fontWeight: 500 }}>Status</th>
                    <th style={{ padding: "6px 8px", fontWeight: 500 }}>With</th>
                  </tr>
                </thead>
                <tbody>
                  {subs.slice(0, 12).map((s) => {
                    const at = steps.filter((x) => x.submission_id === s.id);
                    return (
                      <tr key={s.id} style={{ borderTop: "1px solid #F4F4F5" }}>
                        <td style={{ padding: "8px" }}>
                          <Link to="/status/$submissionId" params={{ submissionId: s.id }} style={{ color: "#4338CA", fontFamily: "var(--font-mono, monospace)", fontSize: 12.5 }}>{s.ref_number ?? "—"}</Link>
                        </td>
                        <td style={{ padding: "8px" }}>{formName.get(s.form_template_id)}</td>
                        <td style={{ padding: "8px" }}>
                          {nameOf(s.submitted_by)}
                          <span style={{ color: "#A1A1AA" }}>{people.get(s.submitted_by ?? "")?.department ? ` · ${people.get(s.submitted_by ?? "")?.department}` : ""}</span>
                        </td>
                        <td style={{ padding: "8px", color: "#52525B" }}>{fmtDate(s.submitted_at)}</td>
                        <td style={{ padding: "8px" }}><StatusBadge status={s.status as StatusKey} size="sm" /></td>
                        <td style={{ padding: "8px", color: "#52525B" }}>
                          {at.length ? `${at.map((x) => nameOf(x.approver_user_id).split(" ")[0]).join(", ")} · ${at[0].stage_label ?? at[0].lane_label ?? "approval"}` : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {subs.length > 12 && (
                <div style={{ fontSize: 12.5, color: "#71717A", paddingTop: 10 }}>
                  Showing the latest 12 of {subs.length}. The tracker has all of them, with filters, reminders and Excel export.
                </div>
              )}
            </div>
          )}
        </Card>

        {/* Latest documents */}
        <Card title="Latest documents" aside={<Link to="/documents" style={{ fontSize: 13, color: "#4338CA" }}>Search all documents →</Link>}>
          {docs.length === 0 ? (
            <div style={{ fontSize: 13, color: "#A1A1AA" }}>No documents on ABC declarations you can see.</div>
          ) : (
            <div className="flex flex-col" data-testid="abc-documents">
              {docs.map((d) => (
                <div key={d.id} className="flex items-start justify-between gap-3 flex-wrap" style={{ padding: "9px 0", borderTop: "1px solid #F4F4F5" }}>
                  <div className="min-w-0">
                    <AttachmentLink file={d} />
                    <div style={{ fontSize: 12, color: "#71717A", marginTop: 2 }}>
                      {d.form} · <Link to="/status/$submissionId" params={{ submissionId: d.submission_id }} style={{ color: "#4338CA" }}>{d.ref_number}</Link>
                      {d.version > 1 ? ` · version ${d.version}` : ""}{d.description ? ` · ${d.description}` : ""}
                    </div>
                  </div>
                  <div className="flex gap-1 flex-wrap">{(d.tags ?? []).map((t) => <Pill key={t} tone="brand">#{t}</Pill>)}</div>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* The ABC forms and how each is routed — for reference; people
            declare from Available Forms. */}
        <Card title="Forms and routes" aside={<Link to="/builder" style={{ fontSize: 13, color: "#4338CA" }}>Form Builder →</Link>}>
          <div className="flex flex-col" data-testid="abc-forms">
            {(forms ?? []).map((f) => (
              <div key={f.id} className="flex items-start justify-between gap-3 flex-wrap" style={{ padding: "9px 0", borderTop: "1px solid #F4F4F5" }}>
                <div className="inline-flex items-center gap-2" style={{ fontSize: 13.5, fontWeight: 500, color: "#18181B", minWidth: 220 }}>
                  {f.name} {f.category && <Pill>{f.category}</Pill>}
                </div>
                <div style={{ fontSize: 12.5, color: "#52525B", flex: "1 1 320px", lineHeight: 1.6 }}>
                  {routeOf(f.id).map((r, i) => (
                    <span key={i}>{i > 0 && <span style={{ color: "#A1A1AA" }}> → </span>}{r}</span>
                  ))}
                </div>
                <span style={{ fontSize: 12, color: "#A1A1AA" }}>{subs.filter((x) => x.form_template_id === f.id).length} on record</span>
              </div>
            ))}
          </div>
        </Card>

        {/* Everything else the SOW asks of the portal, one click away */}
        <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }} data-testid="abc-links">
          {[
            { to: "/trackers", search: tracker ? { open: tracker } : {}, Icon: ClipboardList, title: "Tracker", text: "Every declaration, filtered by date, reference or answer; reminders on each; export to Excel." },
            { to: "/documents", Icon: FolderSearch, title: "Documents", text: "Find supporting documents by tag, form, reference, uploader or date, with their earlier versions." },
            { to: "/reports", Icon: FileSpreadsheet, title: "Reports", text: "ABC data by period, division, person or status, as PDF or Excel, on a schedule if needed." },
            { to: "/admin/audit", Icon: ScrollText, title: "Access logs", text: "Who opened, downloaded or changed each document, and every decision on every declaration." },
            { to: "/submissions", Icon: FileSearch, title: "My declarations", text: "What you have declared, where each one is, and the approval record of those approved." },
            { to: "/approvals/delegate", Icon: ShieldCheck, title: "Delegation", text: "On leave? Hand your accessor or approver steps to a colleague for the dates you are away." },
          ].map((l) => (
            <Link key={l.title} to={l.to as never} search={("search" in l ? l.search : undefined) as never}
                  className="rounded-xl bg-white flex gap-3" style={{ border: "1px solid #E4E4E7", padding: 14, textDecoration: "none" }}>
              <l.Icon size={18} style={{ color: "#4338CA", flexShrink: 0, marginTop: 2 }} />
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 600, color: "#18181B" }}>{l.title}</div>
                <div style={{ fontSize: 12, color: "#71717A", marginTop: 2, lineHeight: 1.5 }}>{l.text}</div>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </Page>
  );
}
