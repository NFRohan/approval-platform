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
import { AlertTriangle, Download, Handshake, Hourglass, Megaphone, Search, SlidersHorizontal } from "lucide-react";
import { db } from "@/lib/db";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { NOTHING, STATUS_STYLE, TEAMS, attainment, dmy, isoDay, lakh, money, pace, type Achieved, type Campaign } from "@/lib/campaigns";
import { downloadSheet } from "@/lib/sheet-fn";
import { useOutsideClose, Avatar, BarPct, CARD16, Chip, Ring, Section, Stat, StatusPill, Uat } from "@/components/campaigns/Bits";
import { Page, PRIMARY } from "@/components/admin/kit";

export const Route = createFileRoute("/campaigns/")({
  head: () => ({ meta: [{ title: "Campaigns · Admin Services Portal" }] }),
  component: CampaignsPage,
});

const STATUSES = ["all", "ongoing", "upcoming", "completed", "discontinued", "discarded"] as const;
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
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [filtOpen, setFiltOpen] = useState(false);
  const filtRef = useOutsideClose(filtOpen, () => setFiltOpen(false));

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

  // The worst first: anything red, then the most of its budget spent.
  const worst = [...attention].sort((x, y) =>
    y.why.filter((w) => w.tone === "red").length - x.why.filter((w) => w.tone === "red").length || y.r.p.pct - x.r.p.pct);
  const top = worst[0];
  const flagged = new Map(attention.map((x) => [x.r.c.id, x.why]));
  const cards = attentionOnly ? shown.filter((r) => flagged.has(r.c.id)) : shown;
  const nameOf = (id: string | null) => names[id ?? ""] ?? id ?? "—";
  const filtersOn = !!team || !!modality || exceptionalOnly;

  return (
    <Page full title="Campaigns"
      intro="Every campaign approved through an NFA, partners' included. Requesters are told at 95% of budget.">
      <div className="flex flex-col" style={{ gap: 20 }}>
        <section className="c-top grid" style={{ gap: 12 }} aria-label="Summary" data-testid="campaign-kpis">
          <Stat label="Live campaigns" value={String(live.length)}
            sub={`of ${rows.length} in total · ${rows.filter((r) => r.c.status === "upcoming").length} upcoming`} />
          <Stat label="Budget, live" pre="BDT" value={lakh(liveBudget)} post="lakh"
            sub={`Across ${live.length} campaign${live.length === 1 ? "" : "s"}${liveBen ? ` · BDT ${Math.round(liveSpent / liveBen).toLocaleString("en-US")} a beneficiary` : ""}`} />
          <Stat label="Spent, live" pre="BDT" value={lakh(liveSpent)} post="lakh">
            <BarPct pct={liveBudget ? (liveSpent / liveBudget) * 100 : 0} />
          </Stat>
          {top ? (
            <div data-testid="campaign-attention" className="flex flex-col"
                 style={{ border: "1px solid #F1D9B0", borderRadius: 16, background: "#FFFAF1", padding: 18, gap: 10, minWidth: 0 }}>
              <span className="flex items-center justify-between" style={{ gap: 8 }}>
                <span className="inline-flex items-center" style={{ gap: 6, fontSize: 12.5, color: "#8A5300" }}>
                  <AlertTriangle size={14} />Needs attention
                </span>
                {attention.length > 1 && (
                  <button type="button" onClick={() => setAttentionOnly(!attentionOnly)} aria-pressed={attentionOnly}
                          style={{ border: 0, background: "transparent", padding: 0, fontSize: 12.5, color: "#8A5300", cursor: "pointer", textDecoration: "underline" }}>
                    {attentionOnly ? "Show all campaigns" : `All ${attention.length}`}
                  </button>
                )}
              </span>
              <Link to="/campaigns/$campaignId" params={{ campaignId: top.r.c.id }}
                    style={{ fontSize: 14.5, fontWeight: 500, color: "#1B2230", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", textDecoration: "none" }}>
                {top.r.c.name}
              </Link>
              <span className="flex flex-wrap" style={{ gap: 6 }}>
                {top.why.map((w) => <Chip key={w.text} tone={w.tone}>{w.text}</Chip>)}
              </span>
            </div>
          ) : (
            <div data-testid="campaign-attention" style={{ ...CARD16, padding: 18, fontSize: 13, color: "#5D6878" }}>
              <span style={{ fontSize: 12.5 }}>Needs attention</span>
              <div style={{ marginTop: 10 }}>Every live campaign is within budget, on pace and on target.</div>
            </div>
          )}
        </section>

        <div className="flex flex-col" style={{ gap: 14 }}>
          <div className="flex flex-wrap items-center justify-between" style={{ gap: 10 }}>
            <div role="tablist" aria-label="Status" className="flex"
                 style={{ maxWidth: "100%", gap: 2, padding: 4, ...CARD16, borderRadius: 12, overflowX: "auto" }}>
              {STATUSES.map((s) => {
                const sel = status === s;
                return (
                  <button key={s} type="button" role="tab" aria-selected={sel} onClick={() => setStatus(s)}
                          style={{ display: "inline-flex", alignItems: "center", gap: 7, height: 34, padding: "0 14px", border: 0, borderRadius: 9, fontSize: 14, whiteSpace: "nowrap", cursor: "pointer",
                                   background: sel ? PRIMARY : "transparent", color: sel ? "#FFFFFF" : "#344050", fontWeight: sel ? 500 : 400 }}>
                    {s === "all" ? "All" : STATUS_STYLE[s].label}
                    <span style={{ fontWeight: 400, fontSize: 12.5, fontVariantNumeric: "tabular-nums", color: sel ? "#C9D1DE" : "#8A94A3" }}>
                      {s === "all" ? campaigns?.length ?? 0 : (campaigns ?? []).filter((c) => c.status === s).length}
                    </span>
                  </button>
                );
              })}
            </div>
            <div role="search" ref={filtRef as React.RefObject<HTMLDivElement>} className="flex items-center" style={{ gap: 6, flex: "0 1 560px", minWidth: 240, position: "relative" }}>
              <select aria-label="Audience" style={{ ...ctl, flexShrink: 0, color: "#4A5668" }} value={audience} onChange={(e) => setAudience(e.target.value)}>
                <option value="">Every audience</option>
                {[...new Set((campaigns ?? []).map((c) => c.audience).filter(Boolean))].sort().map((a) => <option key={a!} value={a!}>{a}</option>)}
              </select>
              <label style={{ flex: 1, minWidth: 0, position: "relative", display: "block" }}>
                <span className="sr-only">Find a campaign</span>
                <Search size={14} style={{ position: "absolute", left: 10, top: 11, color: "#8A94A3" }} />
                <input type="search" aria-label="Find a campaign" placeholder="Find a campaign or partner" value={q} onChange={(e) => setQ(e.target.value)}
                       style={{ ...ctl, width: "100%", padding: "0 10px 0 31px" }} />
              </label>
              <button type="button" onClick={() => setFiltOpen(!filtOpen)} aria-expanded={filtOpen} aria-label="More filters"
                      style={{ ...ctl, padding: "0 10px", display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer", background: filtersOn ? "#F3F6FA" : "#FFFFFF", color: "#5D6878", flexShrink: 0 }}>
                <SlidersHorizontal size={14} />Filters{filtersOn ? " ·" : ""}
              </button>
              <button type="button" onClick={exportIt} disabled={busy || !shown.length} name="export-campaigns" title="Export the campaigns shown to Excel"
                      style={{ ...ctl, padding: "0 10px", display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer", color: "#344050", flexShrink: 0 }}>
                <Download size={14} />{busy ? "Exporting…" : "Excel"}
              </button>
              {filtOpen && (
                <div style={{ position: "absolute", top: 44, right: 0, width: 280, padding: 14, ...CARD16, borderRadius: 12, boxShadow: "0 12px 32px -8px rgba(20,30,50,0.18), 0 2px 6px rgba(20,30,50,0.06)", display: "flex", flexDirection: "column", gap: 10, zIndex: 10 }}>
                  <label className="flex flex-col" style={{ gap: 5 }}>
                    <span style={{ fontSize: 12.5, color: "#5D6878" }}>Raising team</span>
                    <select aria-label="Raising team" style={{ ...ctl, width: "100%" }} value={team} onChange={(e) => setTeam(e.target.value)}>
                      <option value="">Every team</option>
                      {TEAMS.map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </label>
                  <label className="flex flex-col" style={{ gap: 5 }}>
                    <span style={{ fontSize: 12.5, color: "#5D6878" }}>Modality</span>
                    <select aria-label="Modality" style={{ ...ctl, width: "100%" }} value={modality} onChange={(e) => setModality(e.target.value)}>
                      <option value="">Every modality</option>
                      {[...new Set((campaigns ?? []).map((c) => c.modality).filter(Boolean))].sort().map((m) => <option key={m!} value={m!}>{m}</option>)}
                    </select>
                  </label>
                  <label className="inline-flex items-center" style={{ gap: 8, fontSize: 13, color: "#1B2230", cursor: "pointer" }}>
                    <input type="checkbox" checked={exceptionalOnly} onChange={(e) => setExceptionalOnly(e.target.checked)} aria-label="Exceptional only" />
                    Exceptional approvals only
                  </label>
                </div>
              )}
            </div>
          </div>

          {(team || attentionOnly) && (
            <div className="flex flex-wrap items-center" style={{ gap: 8, fontSize: 12.5, color: "#5D6878" }}>
              {team && <Chip tone="indigo">Team: {team} <button type="button" aria-label="Clear team" onClick={() => setTeam("")} style={{ border: 0, background: "transparent", cursor: "pointer", color: "inherit", padding: 0 }}>×</button></Chip>}
              {attentionOnly && <Chip tone="amber">Needing attention <button type="button" aria-label="Show all" onClick={() => setAttentionOnly(false)} style={{ border: 0, background: "transparent", cursor: "pointer", color: "inherit", padding: 0 }}>×</button></Chip>}
            </div>
          )}

          <section aria-label="Campaigns" className="cgrid grid" style={{ gap: 14 }} data-testid="campaign-list">
            {cards.map(({ c, got: g, p, a }) => {
              const why = flagged.get(c.id);
              const warn = !!why;
              const ring = warn ? "#E08A3C" : c.status === "ongoing" ? "#6476F2" : c.status === "upcoming" ? "#9AA8F7" : "#B4BDC9";
              const startsIn = Math.max(0, Math.round((new Date(c.starts_on + "T00:00:00Z").getTime() - Date.now()) / 86_400_000));
              const paceLine: { text: string; sub: string; tone: "bad" | "ok" | "muted" } =
                c.status === "ongoing" && p.projected !== null
                  ? { text: `On pace for ${Math.round(p.projected)}%`, sub: `${p.daysLeft} day${p.daysLeft === 1 ? "" : "s"} left`, tone: p.projected > 100 ? "bad" : "ok" }
                  : c.status === "upcoming" ? { text: `Starts ${dmy(c.starts_on)}`, sub: startsIn ? `In ${startsIn} day${startsIn === 1 ? "" : "s"}` : "Today", tone: "muted" }
                  : c.status === "completed" ? { text: `Ended ${dmy(c.ends_on)}`, sub: "Completed", tone: "muted" }
                  : c.status === "discontinued" ? { text: "Stopped early", sub: c.status_note ?? "", tone: "muted" }
                  : { text: "Not launched", sub: c.status_note ?? "", tone: "muted" };
              const time = c.status === "upcoming" || c.status === "discarded" ? 0 : c.status === "ongoing" ? a.timeShare : 100;
              // What the pace line does not already say.
              const extra = (why ?? []).filter((w) => !/spent|On pace|Ends/.test(w.text));
              return (
                <Link key={c.id} to="/campaigns/$campaignId" params={{ campaignId: c.id }} className="ccard flex flex-col"
                      style={{ gap: 16, padding: 18, borderRadius: 16, background: "#FFFFFF", color: "#1B2230", textDecoration: "none",
                               ...(warn ? { border: "1px solid #F1D3A6", boxShadow: "0 0 0 3px rgba(224,138,60,0.08)" } : { border: "1px solid #E3E8EF", boxShadow: "0 1px 2px rgba(30,45,70,0.04)" }) }}>
                  <div className="flex items-start justify-between" style={{ gap: 10 }}>
                    <span className="flex flex-wrap" style={{ gap: 6 }}>
                      <StatusPill status={c.status} />
                      {c.exceptional && <Chip tone="pink" title="Approved on the exceptional route, CXO first">Exceptional</Chip>}
                      {c.partner && <Chip tone="indigo" title="A mobile operator's campaign, from its mail"><Handshake size={11} />{c.partner}</Chip>}
                    </span>
                    <Avatar name={nameOf(c.requester_id)} />
                  </div>
                  <div className="flex flex-col" style={{ gap: 3 }}>
                    <span style={{ fontSize: 15, fontWeight: 500, color: "#1B2230", letterSpacing: "-0.01em" }}>{c.name}</span>
                    <span style={{ fontSize: 12.5, color: "#5D6878" }}>{[c.modality, c.audience, c.team].filter(Boolean).join(" · ")}</span>
                  </div>
                  <div className="flex items-center" style={{ gap: 16 }}>
                    <Ring pct={p.pct} color={ring} warn={warn && p.pct >= 95} />
                    <span className="flex flex-col min-w-0" style={{ gap: 2 }}>
                      <span className="flex items-baseline" style={{ gap: 4, fontVariantNumeric: "tabular-nums" }}>
                        <span style={{ fontSize: 12.5, color: "#5D6878" }}>BDT</span>
                        <span style={{ fontSize: 20, fontWeight: 500, letterSpacing: "-0.02em", color: "#1B2230" }}>{lakh(g.cost)}</span>
                        <span style={{ fontSize: 12.5, color: "#5D6878" }}>lakh</span>
                      </span>
                      <span style={{ fontSize: 12.5, color: "#8A94A3" }}>of {lakh(c.budget)} lakh budget</span>
                    </span>
                  </div>
                  <div className="flex flex-col" style={{ gap: 7, paddingTop: 12, borderTop: "1px solid #F0F3F7", marginTop: "auto" }}>
                    <div className="flex items-baseline justify-between" style={{ gap: 8 }}>
                      <span style={{ fontSize: 13, ...(paceLine.tone === "bad" ? { color: "#B4372D", fontWeight: 500 } : paceLine.tone === "ok" ? { color: "#1B2230", fontWeight: 500 } : { color: "#4A5668" }) }}>{paceLine.text}</span>
                      <span style={{ fontSize: 12.5, color: "#8A94A3", textAlign: "right" }} className="truncate">{paceLine.sub}</span>
                    </div>
                    <span style={{ display: "block", height: 4, borderRadius: 2, background: "#EEF2F6", overflow: "hidden" }}>
                      <span style={{ display: "block", height: "100%", borderRadius: 2, width: `${time}%`, background: c.status === "ongoing" ? "#B4BDC9" : "#D4DBE5" }} />
                    </span>
                    <div className="flex items-baseline justify-between" style={{ gap: 8, fontSize: 12, color: "#8A94A3", fontVariantNumeric: "tabular-nums" }}>
                      <span>{dmy(c.starts_on)} – {dmy(c.ends_on)}</span>
                      {a.headline !== null && c.status !== "upcoming" && c.status !== "discarded" && (
                        <span title="The headline KPI (beneficiaries where set) against its target" style={{ color: a.behind ? "#8A5300" : "#4A5668" }}>KPI {pct(a.headline)} of target</span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center" style={{ gap: "4px 8px", fontSize: 12, color: "#8A94A3" }}>
                      <span className="truncate">{nameOf(c.requester_id)} · reviewed by {nameOf(c.reviewer_id)}</span>
                      {c.partner && <Uat c={c} />}
                    </div>
                    {extra.length > 0 && (
                      <div className="flex flex-wrap" style={{ gap: 6 }}>{extra.map((w) => <Chip key={w.text} tone={w.tone}>{w.text}</Chip>)}</div>
                    )}
                  </div>
                </Link>
              );
            })}
          </section>
          {campaigns && cards.length === 0 && (
            <div style={{ ...CARD16, padding: "32px 20px", textAlign: "center", fontSize: 13.5, color: "#5D6878" }}>
              <Megaphone size={20} style={{ margin: "0 auto 8px", color: "#8A94A3" }} />No campaigns here.
            </div>
          )}
          {!campaigns && <div style={{ ...CARD16, padding: 20, color: "#8A94A3", fontSize: 13 }}>Loading…</div>}
        </div>

        {/* Campaigns not yet decided, and who holds each. */}
        <Section testid="campaign-pipeline" pad={false}
          title={<span className="inline-flex items-center" style={{ gap: 8 }}><Hourglass size={14} style={{ color: "#3A4FC0" }} />In approval
            <span style={{ color: "#8A94A3", fontWeight: 400 }}>{pipeline?.length ?? ""}</span>
            {pipeline && pipeline.some((x) => x.exceptional) && <Chip tone="pink">{pipeline.filter((x) => x.exceptional).length} exceptional</Chip>}</span>}>
          <div style={{ marginTop: 12 }}>
            {pipeline === null ? <Empty>Loading…</Empty> : pipeline.length ? (
              <div style={{ maxHeight: 380, overflowY: "auto" }}>
                {pipeline.map((x) => {
                  const late = x.holders.some((h) => h.overdue);
                  return (
                    <Link key={x.id} to="/status/$submissionId" params={{ submissionId: x.id }}
                      className="grid items-center hover:bg-zinc-50"
                      style={{ gridTemplateColumns: "minmax(0,2.2fr) 84px minmax(0,1fr) minmax(0,2fr)", gap: 12, padding: "12px 20px",
                               borderTop: "1px solid #F0F3F7", textDecoration: "none", color: "inherit" }}>
                      <div className="min-w-0">
                        <div className="flex items-center flex-wrap" style={{ gap: 6 }}>
                          <span style={{ fontSize: 13.5, fontWeight: 500, color: "#1B2230" }} className="truncate">{x.name}</span>
                          {x.exceptional && <Chip tone="pink" title="On the exceptional route: the CXO approves first">Exceptional</Chip>}
                          {x.partner && <Chip tone="indigo"><Handshake size={11} />{x.partner}</Chip>}
                        </div>
                        <div style={{ fontSize: 12, color: "#5D6878", marginTop: 2 }} className="truncate">
                          <span style={{ color: "#3A4FC0" }}>{x.ref}</span>{x.team ? ` · ${x.team}` : ""} · raised by {x.requester} {waited(x.submitted_at)} ago
                        </div>
                      </div>
                      <span className="justify-self-start"><Chip>{x.stage}</Chip></span>
                      <span style={{ fontSize: 13, color: "#344050", fontVariantNumeric: "tabular-nums" }}>{x.amount ? `BDT ${money(x.amount)}` : "—"}</span>
                      <div style={{ fontSize: 12.5, color: late ? "#B4372D" : "#4A5668" }}>
                        {x.holders.length ? x.holders.map((h, k) => (
                          <div key={k} className="truncate">
                            {h.asked ? "Asked for more by " : "With "}<span style={{ fontWeight: 500, color: h.overdue ? "#B4372D" : "#1B2230" }}>{h.name}</span>
                            {h.step ? ` · ${h.step}` : ""} · {waited(h.since)}{h.overdue ? " · overdue" : ""}
                          </div>
                        )) : <span style={{ color: "#8A94A3" }}>On hold</span>}
                      </div>
                    </Link>
                  );
                })}
              </div>
            ) : <Empty>No campaign is waiting for approval.</Empty>}
          </div>
        </Section>

        {/* The portfolio, read across campaigns. */}
        <div className="grid" style={{ gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))" }}>
          <Section title="Budget and spend by raising team" testid="by-team">
            <Spread rows={byTeam} onPick={(t) => { setTeam(t === team || t === "Not recorded" ? "" : t); }} picked={team} />
          </Section>
          <Section title="Budget and spend by audience" testid="by-audience">
            <Spread rows={byAudience} onPick={(x) => setAudience(x === audience || x === "Not recorded" ? "" : x)} picked={audience} />
          </Section>
          <Section title="KPI against target, live campaigns" testid="kpi-live">
            {live.length ? (
              <div className="flex flex-col" style={{ gap: 16 }}>
                {kpiLive.map((k) => (
                  <div key={k.k} className="flex flex-col" style={{ gap: 7 }}>
                    <div className="flex items-baseline justify-between" style={{ gap: 8 }}>
                      <span style={{ fontSize: 13, color: "#344050" }}>{k.k === "beneficiaries" ? "Beneficiaries" : k.k === "transactions" ? "Transactions" : "Transaction volume"}</span>
                      <span style={{ fontSize: 12.5, fontWeight: 500, color: "#1B2230", fontVariantNumeric: "tabular-nums" }}>{pct(k.share)}</span>
                    </div>
                    <Track pct={k.share} mark={runShare} label={`${pct(k.share)} of target; the live campaigns are ${pct(runShare)} through their runs`} />
                    <span style={{ fontSize: 12, color: "#8A94A3", fontVariantNumeric: "tabular-nums" }}>
                      <span style={{ color: "#4A5668" }}>{k.k === "volume" ? "BDT " : ""}{money(Math.round(k.actual))}</span> of {money(Math.round(k.target))}
                    </span>
                  </div>
                ))}
                <div className="flex items-center" style={{ gap: 8, fontSize: 12, color: "#5D6878" }}>
                  <span style={{ width: 2, height: 12, background: "#344462", display: "inline-block" }} />
                  How far through their runs they are ({pct(runShare)}, by budget): a bar short of it is behind.
                </div>
              </div>
            ) : <Empty>No campaign is live.</Empty>}
          </Section>
        </div>
      </div>
    </Page>
  );
}

const ctl: React.CSSProperties = { height: 36, boxSizing: "border-box", border: "1px solid #E3E8EF", borderRadius: 9, background: "#FFFFFF", fontSize: 13, color: "#1B2230", padding: "0 8px" };

function Empty({ children }: { children: React.ReactNode }) {
  return <div style={{ padding: "18px 20px", textAlign: "center", fontSize: 13, color: "#8A94A3" }}>{children}</div>;
}

/** Budget as the track, spending as the fill: one row per team or audience; a click filters the list. */
function Spread({ rows, onPick, picked }: { rows: { label: string; budget: number; spent: number; n: number }[]; onPick: (label: string) => void; picked: string }) {
  if (!rows.length) return <Empty>No campaigns yet.</Empty>;
  const max = Math.max(...rows.map((r) => r.budget), 1);
  return (
    <div className="flex flex-col" style={{ gap: 10 }}>
      {rows.map((r) => (
        <button key={r.label} type="button" onClick={() => onPick(r.label)} aria-pressed={picked === r.label}
          title={`${r.label}: BDT ${r.spent.toLocaleString("en-US")} spent of ${r.budget.toLocaleString("en-US")} (${pct(r.budget ? (r.spent / r.budget) * 100 : 0)}), ${r.n} campaign${r.n === 1 ? "" : "s"}`}
          className="text-left hover:bg-zinc-50"
          style={{ border: "none", borderRadius: 8, background: picked === r.label ? "#F3F6FA" : "transparent", padding: "4px 6px", cursor: "pointer" }}>
          <div className="flex justify-between" style={{ gap: 8, fontSize: 13, marginBottom: 5 }}>
            <span style={{ color: "#1B2230", fontWeight: picked === r.label ? 500 : 400 }} className="truncate">{r.label}</span>
            <span style={{ color: "#5D6878", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", fontSize: 12.5 }}>
              <span style={{ color: "#1B2230" }}>{money(r.spent)}</span> of {money(r.budget)} · {r.n}
            </span>
          </div>
          <div style={{ height: 6, width: `${Math.max(4, (r.budget / max) * 100)}%`, background: "#EEF2F6", borderRadius: 3 }}>
            <div style={{ height: 6, width: `${Math.min(100, r.budget ? (r.spent / r.budget) * 100 : 0)}%`, background: "#6476F2", borderRadius: 3 }} />
          </div>
        </button>
      ))}
      <div className="flex items-center" style={{ gap: 12, fontSize: 12, color: "#5D6878", marginTop: 2 }}>
        <span className="inline-flex items-center" style={{ gap: 6 }}><span style={{ width: 10, height: 6, background: "#6476F2", borderRadius: 2, display: "inline-block" }} /> Spent</span>
        <span className="inline-flex items-center" style={{ gap: 6 }}><span style={{ width: 10, height: 6, background: "#EEF2F6", borderRadius: 2, display: "inline-block" }} /> Budget</span>
        <span style={{ marginLeft: "auto" }}>BDT · campaigns</span>
      </div>
    </div>
  );
}

/** Progress to a target, with a mark for where it should be by now. */
function Track({ pct: p, mark, label }: { pct: number; mark: number; label: string }) {
  return (
    <div style={{ position: "relative", height: 5, background: "#EEF2F6", borderRadius: 3 }} title={label} aria-label={label} role="img">
      <div style={{ width: `${Math.min(100, p)}%`, height: 5, background: "#6476F2", borderRadius: 3 }} />
      <div style={{ position: "absolute", left: `${Math.min(100, mark)}%`, top: -3, bottom: -3, width: 2, background: "#344462" }} />
    </div>
  );
}
