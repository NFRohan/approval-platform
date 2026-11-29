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

import { createFileRoute, Link } from "@tanstack/react-router";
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
        ? await db.from("approval_requests").select("id, submission_id, approver_user_id, stage_label, lane_label, deadline_at, status")
            .in("submission_id", openIds).in("status", ["pending", "clarification"])
        : { data: [] };
      if (!live) return;
      setSteps((st ?? []) as Step[]);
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

        {/* The forms, and how each is routed */}
        <Card title="Declare or claim">
          <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }} data-testid="abc-forms">
            {(forms ?? []).map((f) => (
              <div key={f.id} className="rounded-lg flex flex-col" style={{ border: "1px solid #E4E4E7", padding: 14 }}>
                <div className="flex items-start justify-between gap-2">
                  <div style={{ fontSize: 14, fontWeight: 600, color: "#18181B" }}>{f.name}</div>
                  {f.category && <Pill>{f.category}</Pill>}
                </div>
                <div style={{ fontSize: 12, color: "#71717A", marginTop: 8, lineHeight: 1.6, flex: 1 }}>
                  {routeOf(f.id).map((r, i) => (
                    <span key={i}>{i > 0 && <span style={{ color: "#A1A1AA" }}> → </span>}{r}</span>
                  ))}
                </div>
                <div className="flex items-center justify-between mt-3">
                  <span style={{ fontSize: 12, color: "#A1A1AA" }}>
                    {subs.filter((s) => s.form_template_id === f.id).length} on record
                  </span>
                  <Link to="/forms/$formId" params={{ formId: f.id }}
                        className="inline-flex items-center gap-1 rounded-md text-[13px] font-medium"
                        style={{ padding: "6px 12px", background: "var(--color-brand-500)", color: "#fff", textDecoration: "none" }}>
                    Raise <ArrowRight size={13} />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Waiting on me: as an accessor clearing, or as an approver */}
        <Card title="Waiting on you" aside={mine.length ? <Link to="/approvals" style={{ fontSize: 13, color: "#4338CA" }}>Open Pending Approvals →</Link> : undefined}>
          {mine.length === 0 ? (
            <div style={{ fontSize: 13, color: "#A1A1AA" }} data-testid="abc-mine-empty">Nothing waiting on you.</div>
          ) : (
            <div className="flex flex-col" data-testid="abc-mine">
              {mine.map((m) => {
                const s = subById.get(m.submission_id);
                return (
                  <Link key={m.id} to="/approvals" search={{ focus: m.submission_id } as never}
                        className="flex items-center justify-between gap-3 flex-wrap"
                        style={{ padding: "10px 2px", borderTop: "1px solid #F4F4F5", textDecoration: "none", color: "#18181B" }}>
                    <div className="min-w-0">
                      <div style={{ fontSize: 13.5, fontWeight: 500 }}>{formName.get(s?.form_template_id ?? "")} · {s?.ref_number}</div>
                      <div style={{ fontSize: 12, color: "#71717A" }}>
                        From {nameOf(s?.submitted_by ?? null)} · {m.stage_label ?? m.lane_label ?? "Your approval"}
                      </div>
                    </div>
                    {m.deadline_at && (
                      <span className="inline-flex items-center gap-1" style={{ fontSize: 12, color: new Date(m.deadline_at) < new Date() ? "#B91C1C" : "#71717A" }}>
                        <Clock size={12} /> Due {fmtDate(m.deadline_at)}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          )}
        </Card>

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
