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
import { AlertTriangle, ArrowUpRight, Download, Handshake, Hourglass, LayoutGrid, List, Megaphone, MoreHorizontal, Search, SlidersHorizontal } from "lucide-react";
import { db } from "@/lib/db";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { NOTHING, STATUS_STYLE, TEAMS, attainment, dmy, isoDay, lakh, money, pace, type Achieved, type Campaign } from "@/lib/campaigns";
import { downloadSheet } from "@/lib/sheet-fn";
import { useOutsideClose, BarPct, CARD16, Chip, Section, Stat, Uat } from "@/components/campaigns/Bits";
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
  const [view, setView] = useState<"list" | "grid">("list");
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
                 style={{ border: "1px solid #D3E3F8", borderRadius: 16, background: "#F2F7FE", padding: 18, gap: 10, minWidth: 0 }}>
              <span className="flex items-center justify-between" style={{ gap: 8 }}>
                <span className="inline-flex items-center" style={{ gap: 6, fontSize: 12.5, color: "#2C4F7C" }}>
                  <AlertTriangle size={14} style={{ color: "#D9534A" }} />Needs attention
                </span>
                {attention.length > 1 && (
                  <button type="button" onClick={() => setAttentionOnly(!attentionOnly)} aria-pressed={attentionOnly}
                          style={{ border: 0, background: "transparent", padding: 0, fontSize: 12.5, color: "#2C4F7C", cursor: "pointer", textDecoration: "underline" }}>
                    {attentionOnly ? "Show all campaigns" : `All ${attention.length}`}
                  </button>
                )}
              </span>
              <Link to="/campaigns/$campaignId" params={{ campaignId: top.r.c.id }}
                    style={{ fontSize: 14.5, fontWeight: 500, color: "#0F0F12", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", textDecoration: "none" }}>
                {top.r.c.name}
              </Link>
              <span className="flex flex-wrap" style={{ gap: 6 }}>
                {top.why.map((w) => <Chip key={w.text} tone="blue">{w.text}</Chip>)}
              </span>
            </div>
          ) : (
            <div data-testid="campaign-attention" style={{ ...CARD16, padding: 18, fontSize: 13, color: "#6B6B76" }}>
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
                                   background: sel ? PRIMARY : "transparent", color: sel ? "#FFFFFF" : "#27272A", fontWeight: sel ? 500 : 400 }}>
                    {s === "all" ? "All" : STATUS_STYLE[s].label}
                    <span style={{ fontWeight: 400, fontSize: 12.5, fontVariantNumeric: "tabular-nums", color: sel ? "#D9D9DE" : "#9A9AA3" }}>
                      {s === "all" ? campaigns?.length ?? 0 : (campaigns ?? []).filter((c) => c.status === s).length}
                    </span>
                  </button>
                );
              })}
            </div>
            <div role="search" ref={filtRef as React.RefObject<HTMLDivElement>} className="flex items-center" style={{ gap: 6, flex: "0 1 560px", minWidth: 240, position: "relative" }}>
              <select aria-label="Audience" style={{ ...ctl, flexShrink: 0, color: "#3F3F46" }} value={audience} onChange={(e) => setAudience(e.target.value)}>
                <option value="">Every audience</option>
                {[...new Set((campaigns ?? []).map((c) => c.audience).filter(Boolean))].sort().map((a) => <option key={a!} value={a!}>{a}</option>)}
              </select>
              <label style={{ flex: 1, minWidth: 0, position: "relative", display: "block" }}>
                <span className="sr-only">Find a campaign</span>
                <Search size={14} style={{ position: "absolute", left: 10, top: 11, color: "#9A9AA3" }} />
                <input type="search" aria-label="Find a campaign" placeholder="Find a campaign or partner" value={q} onChange={(e) => setQ(e.target.value)}
                       style={{ ...ctl, width: "100%", padding: "0 10px 0 31px" }} />
              </label>
              <div role="group" aria-label="View" className="flex" style={{ gap: 2, padding: 3, background: "#FFFFFF", border: "1px solid #EAEAEC", borderRadius: 9, flexShrink: 0 }}>
                {(["list", "grid"] as const).map((v) => (
                  <button key={v} type="button" onClick={() => setView(v)} aria-pressed={view === v} aria-label={v === "list" ? "List view" : "Card view"}
                          style={{ width: 30, height: 28, border: 0, borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer",
                                   background: view === v ? "#F1F3F6" : "transparent", color: view === v ? "#0F0F12" : "#9A9AA3" }}>
                    {v === "list" ? <List size={15} /> : <LayoutGrid size={15} />}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => setFiltOpen(!filtOpen)} aria-expanded={filtOpen} aria-label="More filters"
                      style={{ ...ctl, padding: "0 10px", display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer", background: filtersOn ? "#F3F5F8" : "#FFFFFF", color: "#6B6B76", flexShrink: 0 }}>
                <SlidersHorizontal size={14} />Filters{filtersOn ? " ·" : ""}
              </button>
              <button type="button" onClick={exportIt} disabled={busy || !shown.length} name="export-campaigns" title="Export the campaigns shown to Excel"
                      style={{ ...ctl, padding: "0 10px", display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer", color: "#27272A", flexShrink: 0 }}>
                <Download size={14} />{busy ? "Exporting…" : "Excel"}
              </button>
              {filtOpen && (
                <div style={{ position: "absolute", top: 44, right: 0, width: 280, padding: 14, ...CARD16, borderRadius: 12, boxShadow: "0 12px 32px -8px rgba(16,16,24,0.18), 0 2px 6px rgba(16,16,24,0.06)", display: "flex", flexDirection: "column", gap: 10, zIndex: 10 }}>
                  <label className="flex flex-col" style={{ gap: 5 }}>
                    <span style={{ fontSize: 12.5, color: "#6B6B76" }}>Raising team</span>
                    <select aria-label="Raising team" style={{ ...ctl, width: "100%" }} value={team} onChange={(e) => setTeam(e.target.value)}>
                      <option value="">Every team</option>
                      {TEAMS.map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </label>
                  <label className="flex flex-col" style={{ gap: 5 }}>
                    <span style={{ fontSize: 12.5, color: "#6B6B76" }}>Modality</span>
                    <select aria-label="Modality" style={{ ...ctl, width: "100%" }} value={modality} onChange={(e) => setModality(e.target.value)}>
                      <option value="">Every modality</option>
                      {[...new Set((campaigns ?? []).map((c) => c.modality).filter(Boolean))].sort().map((m) => <option key={m!} value={m!}>{m}</option>)}
                    </select>
                  </label>
                  <label className="inline-flex items-center" style={{ gap: 8, fontSize: 13, color: "#0F0F12", cursor: "pointer" }}>
                    <input type="checkbox" checked={exceptionalOnly} onChange={(e) => setExceptionalOnly(e.target.checked)} aria-label="Exceptional only" />
                    Exceptional approvals only
                  </label>
                </div>
              )}
            </div>
          </div>

          {(team || attentionOnly) && (
            <div className="flex flex-wrap items-center" style={{ gap: 8, fontSize: 12.5, color: "#6B6B76" }}>
              {team && <Chip tone="indigo">Team: {team} <button type="button" aria-label="Clear team" onClick={() => setTeam("")} style={{ border: 0, background: "transparent", cursor: "pointer", color: "inherit", padding: 0 }}>×</button></Chip>}
              {attentionOnly && <Chip tone="amber">Needing attention <button type="button" aria-label="Show all" onClick={() => setAttentionOnly(false)} style={{ border: 0, background: "transparent", cursor: "pointer", color: "inherit", padding: 0 }}>×</button></Chip>}
            </div>
          )}

          <section aria-label="Campaigns" data-testid="campaign-list"
                   className={view === "grid" ? "pgrid2 grid" : undefined}
                   style={view === "grid" ? { gap: 16 } : { ...CARD16, padding: "0 20px", overflowX: "auto" }}>
            {view === "list" ? (
              <div style={{ minWidth: 980 }}>
                {cards.map(({ c, got: g, p, a }, i) => {
                  const why = flagged.get(c.id);
                  const warn = !!why;
                  const live = c.status === "ongoing", up = c.status === "upcoming";
                  const s = STATUS_STYLE[c.status];
                  const lp = live && p.projected !== null
                    ? { label: "Pace", value: `${Math.round(p.projected)}%` }
                    : up ? { label: "Starts", value: dmy(c.starts_on).slice(0, 5) }
                    : { label: "Outcome", value: `${Math.round(p.pct)}%` };
                  const extra = (why ?? []).filter((w) => !/spent|On pace|Ends/.test(w.text));
                  return (
                    <div key={c.id} data-campaign={c.name} className="lrow grid items-center"
                         style={{ gap: 20, padding: "20px 0", borderBottom: i < cards.length - 1 ? "1px solid #F1F3F6" : 0,
                                  ...(warn ? { boxShadow: "inset 3px 0 0 #0F0F12", margin: "0 -20px", padding: "20px 20px" } : {}) }}>
                      <span style={{ width: 56, height: 56, borderRadius: 14, display: "flex", alignItems: "center", justifyContent: "center",
                                     ...(live ? { background: "#EFF3F9", color: "#3F6399" } : up ? { background: "#EEF3F8", color: "#5B80B6" } : { background: "#F3F5F8", color: "#9A9AA3" }) }}>
                        <Megaphone size={22} />
                      </span>
                      <span className="flex flex-col min-w-0" style={{ gap: 4 }}>
                        <span className="flex items-center min-w-0 flex-wrap" style={{ gap: 8 }}>
                          <Link to="/campaigns/$campaignId" params={{ campaignId: c.id }} className="truncate"
                                style={{ fontSize: 15.5, fontWeight: 500, letterSpacing: "-0.01em", color: "#0F0F12", textDecoration: "none" }}>{c.name}</Link>
                          {c.exceptional && <span title="Approved on the exceptional route, CXO first" style={{ fontSize: 11.5, color: "#A3335F", background: "#FCEEF4", borderRadius: 5, padding: "0 6px", lineHeight: "20px" }}>Exceptional</span>}
                          {c.partner && <Chip tone="indigo" title="A mobile operator's campaign, from its mail"><Handshake size={11} />{c.partner}</Chip>}
                          {c.partner && <Uat c={c} />}
                        </span>
                        <span className="truncate" style={{ fontSize: 12.5, color: "#6B6B76" }}>
                          {[c.audience, c.team].filter(Boolean).join(" · ")} · {dmy(c.starts_on)} – {dmy(c.ends_on)}
                        </span>
                        <span className="truncate" style={{ fontSize: 12, color: "#9A9AA3" }}>
                          {nameOf(c.requester_id)} · reviewed by {nameOf(c.reviewer_id)}
                          {a.headline !== null && !up && c.status !== "discarded" ? <span style={{ color: a.behind ? "#2C4F7C" : undefined }}> · KPI {pct(a.headline)} of target</span> : null}
                        </span>
                        {extra.length > 0 && <span className="flex flex-wrap" style={{ gap: 6, marginTop: 2 }}>{extra.map((w) => <Chip key={w.text} tone="blue">{w.text}</Chip>)}</span>}
                      </span>
                      <span className="flex flex-col items-start" style={{ gap: 6 }}>
                        <span style={{ fontSize: 12.5, color: "#3F6399", background: "#EFF3F9", borderRadius: 7, padding: "0 9px", lineHeight: "26px", whiteSpace: "nowrap" }}>{c.modality ?? "—"}</span>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, borderRadius: 7, padding: "0 9px", lineHeight: "26px", whiteSpace: "nowrap", background: s.bg, color: s.fg }}>
                          <span style={{ width: 7, height: 7, borderRadius: "50%", background: s.dot, ...(live ? { boxShadow: "0 0 0 3px rgba(47,158,107,0.15)" } : {}) }} />
                          {live ? "Live" : s.label}
                        </span>
                      </span>
                      <Fig label="Spent" value={lakh(g.cost)} unit="lakh" tone={warn && p.pct >= 95 ? "#2C4F7C" : undefined} />
                      <Fig label="Budget" value={lakh(c.budget)} unit="lakh" />
                      <Fig label={lp.label} value={lp.value} tone={warn ? "#2C4F7C" : undefined} />
                      <RowActions c={c} />
                    </div>
                  );
                })}
              </div>
            ) : cards.map(({ c, got: g, p }) => {
              const warn = flagged.has(c.id);
              const live = c.status === "ongoing", up = c.status === "upcoming";
              const s = STATUS_STYLE[c.status];
              return (
                <Link key={c.id} data-campaign={c.name} to="/campaigns/$campaignId" params={{ campaignId: c.id }} className="pcard flex flex-col"
                      style={{ position: "relative", overflow: "hidden", gap: 20, padding: "18px 20px 20px", borderRadius: 16, textDecoration: "none", color: "#1B2230",
                               background: live || up ? "#FFFFFF" : "#FCFDFE", border: "1px solid #E8ECF2", boxShadow: "0 1px 2px rgba(16,16,24,0.04)",
                               ...(warn ? { borderLeft: "3px solid #1B2230", paddingLeft: 18 } : {}) }}>
                  <span className="flex items-center" style={{ gap: 12 }}>
                    <span style={{ fontSize: 12, fontWeight: 500, borderRadius: 7, padding: "0 9px", lineHeight: "26px", whiteSpace: "nowrap", background: "#F3F5F8", color: s.fg }}>{live ? "Live" : s.label}</span>
                    <span className="truncate" style={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: 500, letterSpacing: "-0.01em" }}>{c.name}</span>
                    <span className="parrow" style={{ width: 34, height: 34, borderRadius: "50%", border: "1px solid #EAEAEC", background: "#FFFFFF", color: "#3F3F46", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <ArrowUpRight size={15} />
                    </span>
                  </span>
                  {(c.exceptional || c.partner) && (
                    <span className="flex flex-wrap" style={{ gap: 6, marginTop: -8 }}>
                      {c.exceptional && <Chip tone="pink">Exceptional</Chip>}
                      {c.partner && <Chip tone="indigo"><Handshake size={11} />{c.partner}</Chip>}
                      {c.partner && <Uat c={c} />}
                    </span>
                  )}
                  <span className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: "18px 24px" }}>
                    <span className="flex flex-col" style={{ gap: 3 }}>
                      <span className="flex items-baseline" style={{ gap: 8 }}>
                        <span style={{ fontSize: 15, fontWeight: 500, fontVariantNumeric: "tabular-nums" }}>BDT {lakh(g.cost)} lakh</span>
                        <span style={{ fontSize: 12.5, fontVariantNumeric: "tabular-nums", ...(warn ? { color: "#2C4F7C", fontWeight: 500 } : { color: "#9A9AA3" }) }}>{Math.round(p.pct)}%</span>
                      </span>
                      <span style={{ fontSize: 12.5, color: "#9A9AA3" }}>Spent</span>
                    </span>
                    <span className="flex flex-col" style={{ gap: 3 }}>
                      <span style={{ fontSize: 15, fontWeight: 500, fontVariantNumeric: "tabular-nums" }}>BDT {lakh(c.budget)} lakh</span>
                      <span style={{ fontSize: 12.5, color: "#9A9AA3" }}>Budget</span>
                    </span>
                    <span className="flex flex-col" style={{ gap: 3 }}>
                      <span style={{ fontSize: 15, fontWeight: 500, fontVariantNumeric: "tabular-nums" }}>{dmy(c.starts_on)}</span>
                      <span style={{ fontSize: 12.5, color: "#9A9AA3" }}>Start date</span>
                    </span>
                    <span className="flex flex-col" style={{ gap: 3 }}>
                      <span style={{ fontSize: 15, fontWeight: 500, fontVariantNumeric: "tabular-nums" }}>{dmy(c.ends_on)}</span>
                      <span style={{ fontSize: 12.5, color: "#9A9AA3" }}>End date</span>
                    </span>
                  </span>
                </Link>
              );
            })}
          </section>
          {campaigns && cards.length === 0 && (
            <div style={{ ...CARD16, padding: "32px 20px", textAlign: "center", fontSize: 13.5, color: "#6B6B76" }}>
              <Megaphone size={20} style={{ margin: "0 auto 8px", color: "#9A9AA3" }} />No campaigns here.
            </div>
          )}
          {!campaigns && <div style={{ ...CARD16, padding: 20, color: "#9A9AA3", fontSize: 13 }}>Loading…</div>}
        </div>

        {/* Campaigns not yet decided, and who holds each. */}
        <Section testid="campaign-pipeline" pad={false}
          title={<span className="inline-flex items-center" style={{ gap: 8 }}><Hourglass size={14} style={{ color: "#3F6399" }} />In approval
            <span style={{ color: "#9A9AA3", fontWeight: 400 }}>{pipeline?.length ?? ""}</span>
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
                               borderTop: "1px solid #F2F4F7", textDecoration: "none", color: "inherit" }}>
                      <div className="min-w-0">
                        <div className="flex items-center flex-wrap" style={{ gap: 6 }}>
                          <span style={{ fontSize: 13.5, fontWeight: 500, color: "#0F0F12" }} className="truncate">{x.name}</span>
                          {x.exceptional && <Chip tone="pink" title="On the exceptional route: the CXO approves first">Exceptional</Chip>}
                          {x.partner && <Chip tone="indigo"><Handshake size={11} />{x.partner}</Chip>}
                        </div>
                        <div style={{ fontSize: 12, color: "#6B6B76", marginTop: 2 }} className="truncate">
                          <span style={{ color: "#3F6399" }}>{x.ref}</span>{x.team ? ` · ${x.team}` : ""} · raised by {x.requester} {waited(x.submitted_at)} ago
                        </div>
                      </div>
                      <span className="justify-self-start"><Chip>{x.stage}</Chip></span>
                      <span style={{ fontSize: 13, color: "#27272A", fontVariantNumeric: "tabular-nums" }}>{x.amount ? `BDT ${money(x.amount)}` : "—"}</span>
                      <div style={{ fontSize: 12.5, color: late ? "#B4372D" : "#3F3F46" }}>
                        {x.holders.length ? x.holders.map((h, k) => (
                          <div key={k} className="truncate">
                            {h.asked ? "Asked for more by " : "With "}<span style={{ fontWeight: 500, color: h.overdue ? "#B4372D" : "#0F0F12" }}>{h.name}</span>
                            {h.step ? ` · ${h.step}` : ""} · {waited(h.since)}{h.overdue ? " · overdue" : ""}
                          </div>
                        )) : <span style={{ color: "#9A9AA3" }}>On hold</span>}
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
                      <span style={{ fontSize: 13, color: "#27272A" }}>{k.k === "beneficiaries" ? "Beneficiaries" : k.k === "transactions" ? "Transactions" : "Transaction volume"}</span>
                      <span style={{ fontSize: 12.5, fontWeight: 500, color: "#0F0F12", fontVariantNumeric: "tabular-nums" }}>{pct(k.share)}</span>
                    </div>
                    <Track pct={k.share} mark={runShare} label={`${pct(k.share)} of target; the live campaigns are ${pct(runShare)} through their runs`} />
                    <span style={{ fontSize: 12, color: "#9A9AA3", fontVariantNumeric: "tabular-nums" }}>
                      <span style={{ color: "#3F3F46" }}>{k.k === "volume" ? "BDT " : ""}{money(Math.round(k.actual))}</span> of {money(Math.round(k.target))}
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

const ctl: React.CSSProperties = { height: 36, boxSizing: "border-box", border: "1px solid #EAEAEC", borderRadius: 9, background: "#FFFFFF", fontSize: 13, color: "#0F0F12", padding: "0 8px" };

function Empty({ children }: { children: React.ReactNode }) {
  return <div style={{ padding: "18px 20px", textAlign: "center", fontSize: 13, color: "#9A9AA3" }}>{children}</div>;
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
          style={{ border: "none", borderRadius: 8, background: picked === r.label ? "#F3F5F8" : "transparent", padding: "4px 6px", cursor: "pointer" }}>
          <div className="flex justify-between" style={{ gap: 8, fontSize: 13, marginBottom: 5 }}>
            <span style={{ color: "#0F0F12", fontWeight: picked === r.label ? 500 : 400 }} className="truncate">{r.label}</span>
            <span style={{ color: "#6B6B76", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", fontSize: 12.5 }}>
              <span style={{ color: "#0F0F12" }}>{money(r.spent)}</span> of {money(r.budget)} · {r.n}
            </span>
          </div>
          <div style={{ height: 6, width: `${Math.max(4, (r.budget / max) * 100)}%`, background: "#F1F3F6", borderRadius: 3 }}>
            <div style={{ height: 6, width: `${Math.min(100, r.budget ? (r.spent / r.budget) * 100 : 0)}%`, background: "#7A9AC8", borderRadius: 3 }} />
          </div>
        </button>
      ))}
      <div className="flex items-center" style={{ gap: 12, fontSize: 12, color: "#6B6B76", marginTop: 2 }}>
        <span className="inline-flex items-center" style={{ gap: 6 }}><span style={{ width: 10, height: 6, background: "#7A9AC8", borderRadius: 2, display: "inline-block" }} /> Spent</span>
        <span className="inline-flex items-center" style={{ gap: 6 }}><span style={{ width: 10, height: 6, background: "#F1F3F6", borderRadius: 2, display: "inline-block" }} /> Budget</span>
        <span style={{ marginLeft: "auto" }}>BDT · campaigns</span>
      </div>
    </div>
  );
}

/** Progress to a target, with a mark for where it should be by now. */
function Track({ pct: p, mark, label }: { pct: number; mark: number; label: string }) {
  return (
    <div style={{ position: "relative", height: 5, background: "#F1F3F6", borderRadius: 3 }} title={label} aria-label={label} role="img">
      <div style={{ width: `${Math.min(100, p)}%`, height: 5, background: "#7A9AC8", borderRadius: 3 }} />
      <div style={{ position: "absolute", left: `${Math.min(100, mark)}%`, top: -3, bottom: -3, width: 2, background: "#4A6FA5" }} />
    </div>
  );
}

/** A figure in a list row: its label over the value. */
function Fig({ label, value, unit, tone }: { label: string; value: string; unit?: string; tone?: string }) {
  return (
    <span className="flex flex-col" style={{ gap: 4 }}>
      <span style={{ fontSize: 12.5, color: "#9A9AA3" }}>{label}</span>
      <span style={{ fontSize: 15, fontWeight: 500, fontVariantNumeric: "tabular-nums", color: tone ?? "#0F0F12" }}>
        {value}{unit && <span style={{ fontSize: 12.5, fontWeight: 400, color: "#9A9AA3", marginLeft: 4 }}>{unit}</span>}
      </span>
    </span>
  );
}

/** A row's way in: its report, and the rest under the menu. */
function RowActions({ c }: { c: Campaign }) {
  const [open, setOpen] = useState(false);
  const ref = useOutsideClose(open, () => setOpen(false));
  return (
    <span className="flex items-center justify-end" style={{ gap: 6, position: "relative" }} ref={ref as React.RefObject<HTMLSpanElement>}>
      <Link to="/campaigns/$campaignId" params={{ campaignId: c.id }}
            style={{ height: 34, padding: "0 14px", border: "1px solid #EAEAEC", background: "#FFFFFF", borderRadius: 9, fontSize: 13, color: "#0F0F12", display: "inline-flex", alignItems: "center", whiteSpace: "nowrap", textDecoration: "none" }}>
        View report
      </Link>
      <button type="button" aria-label={`More actions for ${c.name}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}
              style={{ width: 34, height: 34, border: "1px solid #EAEAEC", background: "#FFFFFF", borderRadius: 9, color: "#6B6B76", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
        <MoreHorizontal size={16} />
      </button>
      {open && (
        <span role="menu" style={{ position: "absolute", right: 0, top: 40, minWidth: 190, padding: 5, background: "#FFFFFF", border: "1px solid #E3E8EF", borderRadius: 11, boxShadow: "0 12px 32px -8px rgba(16,16,24,0.18)", display: "flex", flexDirection: "column", gap: 1, zIndex: 10 }}>
          <Link role="menuitem" to="/campaigns/$campaignId" params={{ campaignId: c.id }} className="hover:bg-zinc-50" style={menuItem}>Open the campaign</Link>
          {c.submission_id && <Link role="menuitem" to="/status/$submissionId" params={{ submissionId: c.submission_id }} className="hover:bg-zinc-50" style={menuItem}>Open its NFA</Link>}
          {c.request_id && <Link role="menuitem" to="/status/$submissionId" params={{ submissionId: c.request_id }} className="hover:bg-zinc-50" style={menuItem}>{c.partner ? "Open the partner's ticket" : "Open its request"}</Link>}
        </span>
      )}
    </span>
  );
}
const menuItem: React.CSSProperties = { display: "flex", alignItems: "center", height: 34, padding: "0 12px", borderRadius: 7, fontSize: 13, color: "#27272A", textDecoration: "none", whiteSpace: "nowrap" };
