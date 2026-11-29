// =====================================================================
// Campaigns: the portfolio, then the register.
//
// "Reporting: campaign status (completed, discontinued, ongoing,
// upcoming, discarded), KPI section, reporting section, requester,
// reviewer to be reflected in dashboard. Actual against KPI data (incl.
// budget utilization & run rate) should also be captured" and
// exceptional approvals "reflected in dashboards/reports" (SOW v1.1,
// Commercial Campaigns). Each campaign's own page has its numbers; this
// one reads them across campaigns — by raising team and by audience,
// KPI against target, what needs somebody's attention — and lists them,
// partners' campaigns with their UAT, exportable to Excel.
// =====================================================================

import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Download, Handshake, Hourglass, Megaphone, Search, Sparkles } from "lucide-react";
import { db } from "@/lib/db";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { NOTHING, STATUS_STYLE, TEAMS, attainment, dmy, isoDay, money, pace, type Achieved, type Campaign } from "@/lib/campaigns";
import { downloadSheet } from "@/lib/sheet-fn";
import { Bar, Tile, Uat } from "@/components/campaigns/Bits";
import { Page } from "@/components/admin/kit";
import { control } from "@/components/reports/ReportParts";

export const Route = createFileRoute("/campaigns/")({
  head: () => ({ meta: [{ title: "Campaigns · Admin Services Portal" }] }),
  component: CampaignsPage,
});

const STATUSES = ["all", "ongoing", "upcoming", "completed", "discontinued", "discarded"] as const;
const SERIES = "#2a78d6";
const pct = (n: number) => `${Math.round(n)}%`;

type Holder = { name: string; step: string | null; since: string; due: string | null; overdue: boolean; asked: boolean };
type InApproval = {
  id: string; ref: string; form: string; stage: "Request" | "NFA" | "Extension"; name: string; partner: string | null;
  team: string | null; audience: string | null; amount: number | null; exceptional: boolean; requester: string;
  submitted_at: string; holders: Holder[];
};

/** "3 days", "5 h": how long something has waited. */
const waited = (since: unknown) => {
  const h = Math.max(0, (Date.now() - new Date(since as string).getTime()) / 3_600_000);
  return h < 24 ? `${Math.max(1, Math.round(h))} h` : `${Math.round(h / 24)} day${Math.round(h / 24) === 1 ? "" : "s"}`;
};

type Row = { c: Campaign; got: Achieved; p: ReturnType<typeof pace>; a: ReturnType<typeof attainment> };

function CampaignsPage() {
  const { currentUser } = useCurrentUser();
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  const [got, setGot] = useState<Record<string, Achieved>>({});
  const [names, setNames] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<(typeof STATUSES)[number]>("all");
  const [audience, setAudience] = useState("");
  const [team, setTeam] = useState("");
  const [modality, setModality] = useState("");
  const [exceptionalOnly, setExceptionalOnly] = useState(false);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [pipeline, setPipeline] = useState<InApproval[] | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const [{ data: cs }, { data: acts }, { data: emps }, pipe] = await Promise.all([
        db.from("campaigns").select("*").order("starts_on", { ascending: false }),
        db.from("campaign_actuals").select("campaign_id, cost, beneficiaries, transactions, volume").limit(20000),
        db.from("employees").select("employee_id, name"),
        db.rpc("campaign_pipeline", {}),
      ]);
      if (!alive) return;
      // Refused for anybody the page is not for; then there is nothing to show.
      setPipeline(pipe.error ? [] : ((pipe.data ?? []) as InApproval[]));
      const sums: Record<string, Achieved> = {};
      ((acts ?? []) as { campaign_id: string; cost: number; beneficiaries: number | null; transactions: number | null; volume: number | null }[])
        .forEach((x) => {
          const s = (sums[x.campaign_id] ??= { ...NOTHING });
          s.cost += Number(x.cost); s.beneficiaries += Number(x.beneficiaries ?? 0);
          s.transactions += Number(x.transactions ?? 0); s.volume += Number(x.volume ?? 0);
        });
      setGot(sums);
      setNames(Object.fromEntries(((emps ?? []) as { employee_id: string; name: string }[]).map((e) => [e.employee_id, e.name])));
      setCampaigns(((cs ?? []) as Campaign[]).map((c) => ({ ...c, budget: Number(c.budget) })));
    })();
    return () => { alive = false; };
  }, [currentUser.employee_id]);

  const rows: Row[] = useMemo(() => (campaigns ?? []).map((c) => {
    const g = got[c.id] ?? NOTHING;
    return { c, got: g, p: pace(c, g.cost), a: attainment(c, g) };
  }), [campaigns, got]);

  const shown = rows.filter(({ c }) =>
    (status === "all" || c.status === status) && (!audience || c.audience === audience) && (!team || c.team === team)
    && (!modality || c.modality === modality) && (!exceptionalOnly || c.exceptional)
    && (!q || `${c.name} ${c.partner ?? ""}`.toLowerCase().includes(q.toLowerCase())));

  // ---- the portfolio -------------------------------------------------
  const live = rows.filter((r) => r.c.status === "ongoing");
  const liveBudget = live.reduce((s, r) => s + r.c.budget, 0);
  const liveSpent = live.reduce((s, r) => s + r.got.cost, 0);
  const liveBen = live.reduce((s, r) => s + r.got.beneficiaries, 0);
  const exceptional = rows.filter((r) => r.c.exceptional && r.c.status !== "discarded");
  const partners = rows.filter((r) => r.c.partner && r.c.status !== "discarded");

  // KPI across the live ones: achieved over target, and how far through
  // their runs they are, weighted by budget.
  const kpiLive = (["beneficiaries", "transactions", "volume"] as const).map((k) => {
    const withTarget = live.filter((r) => r.c.kpi[k]);
    const target = withTarget.reduce((s, r) => s + r.c.kpi[k], 0);
    const actual = withTarget.reduce((s, r) => s + r.got[k], 0);
    return { k, target, actual, share: target ? (actual / target) * 100 : 0 };
  });
  const runShare = liveBudget ? live.reduce((s, r) => s + r.a.timeShare * r.c.budget, 0) / liveBudget : 0;

  const attention = live.flatMap((r) => {
    const why: { tone: "red" | "amber"; text: string }[] = [];
    if (r.p.pct >= 100) why.push({ tone: "red", text: `Over budget: ${pct(r.p.pct)} spent` });
    else if (r.p.pct >= 95) why.push({ tone: "amber", text: `${pct(r.p.pct)} of budget spent` });
    else if ((r.p.projected ?? 0) > 100) why.push({ tone: "amber", text: `On pace for ${pct(r.p.projected!)} of budget` });
    if (r.a.behind) why.push({ tone: "amber", text: `Behind on KPI: ${pct(r.a.headline!)} of target, ${pct(r.a.timeShare)} through` });
    if (r.p.daysLeft <= 7) why.push({ tone: "amber", text: r.p.daysLeft === 0 ? "Ends today" : `Ends in ${r.p.daysLeft} day${r.p.daysLeft === 1 ? "" : "s"}` });
    if (r.c.partner && r.c.uat_result === "failed") why.push({ tone: "red", text: "UAT failed" });
    if (r.c.partner && !r.c.uat_result) why.push({ tone: "amber", text: "Live without a UAT result" });
    return why.length ? [{ r, why }] : [];
  });

  const by = (key: (c: Campaign) => string | null, order?: readonly string[]) => {
    const m = new Map<string, { budget: number; spent: number; n: number }>();
    rows.filter((r) => r.c.status !== "discarded").forEach((r) => {
      const k = key(r.c) ?? "Not recorded";
      const e = m.get(k) ?? { budget: 0, spent: 0, n: 0 };
      e.budget += r.c.budget; e.spent += r.got.cost; e.n += 1; m.set(k, e);
    });
    return [...m.entries()].map(([label, v]) => ({ label, ...v }))
      .sort((x, y) => order ? (order.indexOf(x.label) + 99 * +(order.indexOf(x.label) < 0)) - (order.indexOf(y.label) + 99 * +(order.indexOf(y.label) < 0)) : y.budget - x.budget);
  };
  const byTeam = by((c) => c.team, TEAMS);
  const byAudience = by((c) => c.audience);

  const exportIt = async () => {
    setBusy(true);
    try {
      await downloadSheet(`campaigns-${new Date().toISOString().slice(0, 10)}.xlsx`, "Campaigns", [
        { key: "name", label: "Campaign" }, { key: "status", label: "Status" }, { key: "team", label: "Raising team" },
        { key: "partner", label: "Partner" }, { key: "audience", label: "Audience" }, { key: "modality", label: "Modality" },
        { key: "exceptional", label: "Exceptional" }, { key: "starts", label: "Starts", type: "date" }, { key: "ends", label: "Ends", type: "date" },
        { key: "budget", label: "Budget (BDT)", type: "money" }, { key: "spent", label: "Spent (BDT)", type: "money" },
        { key: "used", label: "Budget used %", type: "number" }, { key: "run_rate", label: "Run rate (BDT/day)", type: "money" },
        { key: "projected", label: "On pace for %", type: "number" },
        { key: "ben_target", label: "Beneficiaries target", type: "number" }, { key: "ben", label: "Beneficiaries", type: "number" },
        { key: "tx_target", label: "Transactions target", type: "number" }, { key: "tx", label: "Transactions", type: "number" },
        { key: "vol_target", label: "Volume target (BDT)", type: "money" }, { key: "vol", label: "Volume (BDT)", type: "money" },
        { key: "requester", label: "Requester" }, { key: "reviewer", label: "Reviewer" },
        { key: "cost_center", label: "Cost center" }, { key: "gl_code", label: "GL code" }, { key: "product", label: "Product" },
        { key: "uat", label: "UAT" },
      ], shown.map(({ c, got: g, p }) => ({
        name: c.name, status: STATUS_STYLE[c.status].label, team: c.team, partner: c.partner, audience: c.audience, modality: c.modality,
        exceptional: c.exceptional ? "Yes" : "No", starts: c.starts_on, ends: c.ends_on,
        budget: c.budget, spent: g.cost, used: Math.round(p.pct * 10) / 10, run_rate: Math.round(p.runRate),
        projected: p.projected === null ? null : Math.round(p.projected),
        ben_target: c.kpi.beneficiaries ?? null, ben: g.beneficiaries, tx_target: c.kpi.transactions ?? null, tx: g.transactions,
        vol_target: c.kpi.volume ?? null, vol: g.volume,
        requester: names[c.requester_id ?? ""] ?? c.requester_id, reviewer: names[c.reviewer_id ?? ""] ?? c.reviewer_id,
        cost_center: c.cost_center, gl_code: c.gl_code, product: c.product,
        uat: c.partner ? (c.uat_result ? `${c.uat_result === "passed" ? "Passed" : "Failed"} ${dmy(isoDay(c.uat_at))}` : "Awaiting") : null,
      })));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not export");
    } finally { setBusy(false); }
  };

  return (
    <Page wide title="Campaigns"
      intro="Every campaign approved through an NFA, partners' included: what each team and audience has been given and spent, how the live ones are doing against their targets, and what needs attention. Requesters are told at 95% of budget.">
      <div className="grid gap-3 mb-4 grid-cols-2 md:grid-cols-3 2xl:grid-cols-6" data-testid="campaign-kpis">
        <Tile label="Live campaigns" value={String(live.length)} sub={`${rows.filter((r) => r.c.status === "upcoming").length} upcoming`} />
        <Tile label="Budget, live" value={`BDT ${money(liveBudget)}`} />
        <Tile label="Spent, live" value={`BDT ${money(liveSpent)}`} sub={liveBudget ? `${pct((liveSpent / liveBudget) * 100)} of budget` : undefined} />
        <Tile label="Cost per beneficiary" value={liveBen ? `BDT ${Math.round(liveSpent / liveBen).toLocaleString("en-US")}` : "—"} sub="live campaigns" />
        <Tile label="Exceptional approvals" value={String(exceptional.length)} sub={`${exceptional.filter((r) => r.c.status === "ongoing").length} live · CXO first`} />
        <Tile label="Partner campaigns" value={String(partners.length)} sub={`${partners.filter((r) => r.c.uat_result === "passed").length} UAT passed`} />
      </div>

      <div className="grid gap-4 mb-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}>
        <Panel title="Budget and spend by raising team" testid="by-team">
          <Spread rows={byTeam} onPick={(t) => { setTeam(t === team || t === "Not recorded" ? "" : t); }} picked={team} />
        </Panel>
        <Panel title="Budget and spend by audience" testid="by-audience">
          <Spread rows={byAudience} onPick={(a) => setAudience(a === audience || a === "Not recorded" ? "" : a)} picked={audience} />
        </Panel>
        <Panel title="KPI against target, live campaigns" testid="kpi-live">
          {live.length ? (
            <div className="flex flex-col gap-3.5">
              {kpiLive.map((k) => (
                <div key={k.k}>
                  <div className="flex justify-between" style={{ fontSize: 12.5, marginBottom: 4 }}>
                    <span style={{ color: "#344050" }}>{k.k === "beneficiaries" ? "Beneficiaries" : k.k === "transactions" ? "Transactions" : "Transaction volume"}</span>
                    <span style={{ color: "#5D6878", fontVariantNumeric: "tabular-nums" }}>
                      <strong style={{ color: "#1B2230" }}>{k.k === "volume" ? "BDT " : ""}{money(Math.round(k.actual))}</strong> of {money(Math.round(k.target))}
                      <span style={{ marginLeft: 6 }}>({pct(k.share)})</span>
                    </span>
                  </div>
                  <Track pct={k.share} mark={runShare} label={`${pct(k.share)} of target; the live campaigns are ${pct(runShare)} through their runs`} />
                </div>
              ))}
              <div className="flex items-center gap-2" style={{ fontSize: 11.5, color: "#5D6878" }}>
                <span style={{ width: 2, height: 12, background: "#1B2230", display: "inline-block" }} />
                How far through their runs they are ({pct(runShare)}, by budget): a bar short of it is behind.
              </div>
            </div>
          ) : <Empty>No campaign is live.</Empty>}
        </Panel>
      </div>

      <Panel title={<span className="inline-flex items-center gap-2"><AlertTriangle size={14} style={{ color: "#B45309" }} /> Needs attention <span style={{ color: "#8A94A3", fontWeight: 500 }}>{attention.length}</span></span>} testid="campaign-attention" style={{ marginBottom: 16 }}>
        {attention.length ? attention.map(({ r, why }, i) => (
          <Link key={r.c.id} to="/campaigns/$campaignId" params={{ campaignId: r.c.id }} className="flex items-center gap-3 flex-wrap hover:bg-zinc-50"
            style={{ padding: "9px 4px", borderTop: i ? "1px solid #F0F3F7" : undefined, textDecoration: "none", color: "inherit" }}>
            <span style={{ fontSize: 13.5, fontWeight: 500, color: "#1B2230", minWidth: 220, flex: "1 1 220px" }} className="truncate">{r.c.name}</span>
            <span style={{ fontSize: 12, color: "#5D6878", minWidth: 150 }}>{r.c.team ?? "—"}{r.c.partner ? ` · ${r.c.partner}` : ""}</span>
            <span className="flex gap-1.5 flex-wrap" style={{ flex: "2 1 300px" }}>
              {why.map((w) => (
                <span key={w.text} className="rounded-full" style={{ padding: "2px 9px", fontSize: 11.5, fontWeight: 500,
                  background: w.tone === "red" ? "#FEF2F2" : "#FFFBEB", color: w.tone === "red" ? "#B91C1C" : "#92400E",
                  border: `1px solid ${w.tone === "red" ? "#FECACA" : "#FDE68A"}` }}>{w.text}</span>
              ))}
            </span>
          </Link>
        )) : <Empty>Every live campaign is within budget, on pace and on target.</Empty>}
      </Panel>

      <Panel title={<span className="inline-flex items-center gap-2"><Hourglass size={14} style={{ color: "#3A4FC0" }} /> In approval <span style={{ color: "#8A94A3", fontWeight: 500 }}>{pipeline?.length ?? ""}</span>
          {pipeline && pipeline.some((p) => p.exceptional) && <span style={{ fontSize: 12, fontWeight: 500, color: "#BE185D" }}>· {pipeline.filter((p) => p.exceptional).length} exceptional</span>}</span>}
        testid="campaign-pipeline" style={{ marginBottom: 16 }}>
        {pipeline === null ? <Empty>Loading…</Empty> : pipeline.length ? (
          <div style={{ maxHeight: 360, overflowY: "auto" }}>
            {pipeline.map((p, i) => {
              const late = p.holders.some((h) => h.overdue);
              return (
                <Link key={p.id} to="/status/$submissionId" params={{ submissionId: p.id }}
                  className="grid items-center gap-3 hover:bg-zinc-50"
                  style={{ gridTemplateColumns: "minmax(0,2.2fr) 84px minmax(0,1fr) minmax(0,2fr)", padding: "10px 4px",
                           borderTop: i ? "1px solid #F0F3F7" : undefined, textDecoration: "none", color: "inherit" }}>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span style={{ fontSize: 13.5, fontWeight: 500, color: "#1B2230" }} className="truncate">{p.name}</span>
                      {p.exceptional && (
                        <span className="inline-flex items-center gap-1 rounded-full" title="On the exceptional route: the CXO approves first"
                          style={{ padding: "1px 7px", fontSize: 10.5, fontWeight: 500, background: "#FDF2F8", color: "#BE185D", border: "1px solid #FBCFE8" }}>
                          <Sparkles size={10} /> Exceptional
                        </span>
                      )}
                      {p.partner && (
                        <span className="inline-flex items-center gap-1 rounded-full"
                          style={{ padding: "1px 7px", fontSize: 10.5, fontWeight: 500, background: "#EEF1FD", color: "#3A4FC0", border: "1px solid #D3DAF7" }}>
                          <Handshake size={10} /> {p.partner}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 11.5, color: "#5D6878", marginTop: 2 }} className="truncate">
                      {p.ref}{p.team ? ` · ${p.team}` : ""} · raised by {p.requester} {waited(p.submitted_at)} ago
                    </div>
                  </div>
                  <span className="rounded-full justify-self-start" style={{ padding: "2px 9px", fontSize: 11.5, fontWeight: 500, background: "#F0F3F7", color: "#344050", border: "1px solid #E3E8EF" }}>{p.stage}</span>
                  <span style={{ fontSize: 12.5, color: "#344050", fontVariantNumeric: "tabular-nums" }}>{p.amount ? `BDT ${money(p.amount)}` : "—"}</span>
                  <div style={{ fontSize: 12, color: late ? "#B91C1C" : "#4A5668" }}>
                    {p.holders.length ? p.holders.map((h, k) => (
                      <div key={k} className="truncate">
                        {h.asked ? "Asked for more by " : "With "}<strong style={{ color: h.overdue ? "#B91C1C" : "#1B2230" }}>{h.name}</strong>
                        {h.step ? ` · ${h.step}` : ""} · {waited(h.since)}{h.overdue ? " · overdue" : ""}
                      </div>
                    )) : <span style={{ color: "#8A94A3" }}>On hold</span>}
                  </div>
                </Link>
              );
            })}
          </div>
        ) : <Empty>No campaign is waiting for approval.</Empty>}
      </Panel>

      <div className="flex items-center gap-2 flex-wrap mb-3">
        <div className="inline-flex rounded-md flex-wrap" style={{ border: "1px solid #E3E8EF", background: "#fff", padding: 2 }} role="group" aria-label="Status">
          {STATUSES.map((s) => (
            <button key={s} type="button" onClick={() => setStatus(s)} aria-pressed={status === s}
              style={{ padding: "5px 10px", fontSize: 12.5, borderRadius: 5, border: "none", cursor: "pointer",
                background: status === s ? "#1B2230" : "transparent", color: status === s ? "#fff" : "#4A5668", fontWeight: 500 }}>
              {s === "all" ? "All" : STATUS_STYLE[s].label}
              <span style={{ opacity: 0.6, marginLeft: 5 }}>{s === "all" ? campaigns?.length ?? 0 : (campaigns ?? []).filter((c) => c.status === s).length}</span>
            </button>
          ))}
        </div>
        <select aria-label="Raising team" style={control} value={team} onChange={(e) => setTeam(e.target.value)}>
          <option value="">Every team</option>
          {TEAMS.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select aria-label="Audience" style={control} value={audience} onChange={(e) => setAudience(e.target.value)}>
          <option value="">Every audience</option>
          {[...new Set((campaigns ?? []).map((c) => c.audience).filter(Boolean))].sort().map((a) => <option key={a!} value={a!}>{a}</option>)}
        </select>
        <select aria-label="Modality" style={control} value={modality} onChange={(e) => setModality(e.target.value)}>
          <option value="">Every modality</option>
          {[...new Set((campaigns ?? []).map((c) => c.modality).filter(Boolean))].sort().map((m) => <option key={m!} value={m!}>{m}</option>)}
        </select>
        <label className="inline-flex items-center gap-1.5" style={{ ...control, padding: "0 10px", cursor: "pointer" }}>
          <input type="checkbox" checked={exceptionalOnly} onChange={(e) => setExceptionalOnly(e.target.checked)} aria-label="Exceptional only" />
          Exceptional only
        </label>
        <span className="inline-flex items-center gap-1" style={{ ...control, padding: "0 8px", marginLeft: "auto" }}>
          <Search size={13} style={{ color: "#8A94A3" }} />
          <input aria-label="Find a campaign" placeholder="Find a campaign or partner" value={q} onChange={(e) => setQ(e.target.value)}
            style={{ border: "none", outline: "none", padding: "6px 0", fontSize: 12.5, width: 190, background: "transparent" }} />
        </span>
        <button type="button" onClick={exportIt} disabled={busy || !shown.length} name="export-campaigns" className="inline-flex items-center gap-1.5"
          style={{ ...control, padding: "0 10px", cursor: "pointer", fontWeight: 500 }}>
          <Download size={13} /> {busy ? "Exporting…" : "Excel"}
        </button>
      </div>

      <div className="rounded-xl bg-white" style={{ border: "1px solid #E3E8EF" }} data-testid="campaign-list">
        {shown.map(({ c, got: g, p, a }, i) => {
          const st = STATUS_STYLE[c.status];
          const over95 = p.pct >= 95;
          return (
            <Link key={c.id} to="/campaigns/$campaignId" params={{ campaignId: c.id }}
              className="grid items-center gap-4 hover:bg-zinc-50"
              style={{ gridTemplateColumns: "minmax(0,2.4fr) 110px minmax(0,1.5fr) minmax(0,1fr) minmax(0,1fr)", padding: "14px 16px",
                       borderTop: i ? "1px solid #F0F3F7" : undefined, textDecoration: "none", color: "inherit" }}>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span style={{ fontSize: 14, fontWeight: 500, color: "#1B2230" }} className="truncate">{c.name}</span>
                  {c.exceptional && (
                    <span className="inline-flex items-center gap-1 rounded-full" title="Approved on the exceptional route, CXO first"
                      style={{ padding: "1px 7px", fontSize: 10.5, fontWeight: 500, background: "#FDF2F8", color: "#BE185D", border: "1px solid #FBCFE8" }}>
                      <Sparkles size={10} /> Exceptional
                    </span>
                  )}
                  {c.partner && (
                    <span className="inline-flex items-center gap-1 rounded-full" title="A mobile operator's campaign, from its mail"
                      style={{ padding: "1px 7px", fontSize: 10.5, fontWeight: 500, background: "#EEF1FD", color: "#3A4FC0", border: "1px solid #D3DAF7" }}>
                      <Handshake size={10} /> {c.partner}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 12, color: "#5D6878", marginTop: 2 }} className="truncate">
                  {c.team ?? "—"} · {c.modality} · {c.audience} · {dmy(c.starts_on)} – {dmy(c.ends_on)}
                </div>
                <div style={{ fontSize: 11.5, color: "#8A94A3", marginTop: 1 }} className="truncate">
                  {names[c.requester_id ?? ""] ?? c.requester_id ?? "—"} · reviewed by {names[c.reviewer_id ?? ""] ?? "—"}
                </div>
              </div>
              <span className="rounded-full justify-self-start" style={{ padding: "2px 9px", fontSize: 11.5, fontWeight: 500, background: st.bg, color: st.fg, border: `1px solid ${st.bd}` }}>{st.label}</span>
              <div>
                <div className="flex justify-between" style={{ fontSize: 11.5, color: "#4A5668", marginBottom: 4 }}>
                  <span>BDT {money(g.cost)} of {money(c.budget)}</span>
                  <span style={{ fontWeight: 500, color: over95 ? "#B45309" : "#344050" }} className="inline-flex items-center gap-1">
                    {over95 && <AlertTriangle size={11} />}{Math.round(p.pct)}%
                  </span>
                </div>
                <Bar pct={p.pct} />
              </div>
              <div style={{ fontSize: 12, color: "#4A5668" }}>
                {a.headline !== null && c.status !== "upcoming" && c.status !== "discarded" ? (
                  <span title="The headline KPI (beneficiaries where set) against its target">
                    KPI <strong style={{ color: a.behind ? "#B45309" : "#1B2230" }}>{pct(a.headline)}</strong> of target
                    {a.behind && <><br /><span style={{ color: "#B45309" }}>behind, {pct(a.timeShare)} through</span></>}
                  </span>
                ) : <span style={{ color: "#8A94A3" }}>—</span>}
                {c.partner && <div style={{ marginTop: 3 }}><Uat c={c} /></div>}
              </div>
              <div style={{ fontSize: 12, color: "#5D6878", textAlign: "right" }}>
                {c.status === "ongoing" && p.projected !== null ? (
                  <span style={{ color: p.projected > 100 ? "#B91C1C" : "#4A5668" }}>
                    On pace for <strong>{Math.round(p.projected)}%</strong><br />{p.daysLeft} days left
                  </span>
                ) : c.status === "upcoming" ? <>Starts {dmy(c.starts_on)}</> : c.status_note ?? <>Ended {dmy(c.ends_on)}</>}
              </div>
            </Link>
          );
        })}
        {campaigns && shown.length === 0 && (
          <div className="flex flex-col items-center" style={{ padding: "48px 20px", color: "#8A94A3", fontSize: 13 }}>
            <Megaphone size={22} style={{ marginBottom: 8 }} /> No campaigns match.
          </div>
        )}
        {!campaigns && <div style={{ padding: 20, color: "#8A94A3", fontSize: 13 }}>Loading…</div>}
      </div>
    </Page>
  );
}

function Panel({ title, testid, children, style }: { title: React.ReactNode; testid?: string; children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <section className="rounded-xl bg-white" style={{ border: "1px solid #E3E8EF", padding: "14px 16px", ...style }} data-testid={testid}>
      <div style={{ fontSize: 13, fontWeight: 500, color: "#1B2230", marginBottom: 12 }}>{title}</div>
      {children}
    </section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div style={{ padding: "18px 0", textAlign: "center", fontSize: 12.5, color: "#8A94A3" }}>{children}</div>;
}

/** Budget as the track, spending as the fill: one row per team or audience; a click filters the list. */
function Spread({ rows, onPick, picked }: { rows: { label: string; budget: number; spent: number; n: number }[]; onPick: (label: string) => void; picked: string }) {
  if (!rows.length) return <Empty>No campaigns yet.</Empty>;
  const max = Math.max(...rows.map((r) => r.budget), 1);
  return (
    <div className="flex flex-col gap-2.5">
      {rows.map((r) => (
        <button key={r.label} type="button" onClick={() => onPick(r.label)} aria-pressed={picked === r.label}
          title={`${r.label}: BDT ${r.spent.toLocaleString("en-US")} spent of ${r.budget.toLocaleString("en-US")} (${pct(r.budget ? (r.spent / r.budget) * 100 : 0)}), ${r.n} campaign${r.n === 1 ? "" : "s"}`}
          className="text-left rounded-md hover:bg-zinc-50"
          style={{ border: "none", background: picked === r.label ? "#F0F3F7" : "transparent", padding: "3px 4px", cursor: "pointer" }}>
          <div className="flex justify-between gap-2" style={{ fontSize: 12.5, marginBottom: 4 }}>
            <span style={{ color: "#1B2230", fontWeight: picked === r.label ? 600 : 500 }} className="truncate">{r.label}</span>
            <span style={{ color: "#5D6878", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
              <strong style={{ color: "#1B2230" }}>{money(r.spent)}</strong> of {money(r.budget)} · {r.n}
            </span>
          </div>
          <div style={{ height: 8, width: `${Math.max(4, (r.budget / max) * 100)}%`, background: "#E3E8EF", borderRadius: 4 }}>
            <div style={{ height: 8, width: `${Math.min(100, r.budget ? (r.spent / r.budget) * 100 : 0)}%`, background: SERIES, borderRadius: 4 }} />
          </div>
        </button>
      ))}
      <div className="flex items-center gap-3" style={{ fontSize: 11.5, color: "#5D6878", marginTop: 2 }}>
        <span className="inline-flex items-center gap-1.5"><span style={{ width: 10, height: 8, background: SERIES, borderRadius: 2, display: "inline-block" }} /> Spent</span>
        <span className="inline-flex items-center gap-1.5"><span style={{ width: 10, height: 8, background: "#E3E8EF", borderRadius: 2, display: "inline-block" }} /> Budget</span>
        <span style={{ marginLeft: "auto" }}>BDT · campaigns</span>
      </div>
    </div>
  );
}

/** Progress to a target, with a mark for where it should be by now. */
function Track({ pct: p, mark, label }: { pct: number; mark: number; label: string }) {
  return (
    <div style={{ position: "relative", height: 8, background: "#F1F1F3", borderRadius: 4 }} title={label} aria-label={label} role="img">
      <div style={{ width: `${Math.min(100, p)}%`, height: 8, background: SERIES, borderRadius: 4 }} />
      <div style={{ position: "absolute", left: `${Math.min(100, mark)}%`, top: -3, bottom: -3, width: 2, background: "#1B2230" }} />
    </div>
  );
}
