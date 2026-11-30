import { createFileRoute, Link } from "@tanstack/react-router";
import { setCrumbLabel } from "@/lib/crumb";
import { DateInput } from "@/components/DateInput";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Area, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, ArrowLeft, CalendarPlus, CheckCircle2, ChevronRight, Circle, FileSpreadsheet, Handshake, PauseCircle, Plus, Ticket, XCircle } from "lucide-react";
import { db } from "@/lib/db";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { dmy, isoDay, lakh, money, pace, type Campaign } from "@/lib/campaigns";
import { parseCsv } from "@/lib/hr-file";
import { Avatar, BarPct, CARD16, Chip, Section, Stat, StatusPill } from "@/components/campaigns/Bits";
import { PRIMARY } from "@/components/admin/kit";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

export const Route = createFileRoute("/campaigns/$campaignId")({
  head: () => ({ meta: [{ title: "Campaign · Admin Services Portal" }] }),
  component: CampaignPage,
});

type Actual = { id: string; on_date: string; cost: number; beneficiaries: number | null; transactions: number | null; volume: number | null; note: string | null; recorded_by: string | null };
type Coupon = { code: string; wallet: string | null; amount: number | null; issued_at: string | null; redeemed_at: string | null; redeemed_via: string | null };
type Extension = { id: string; submission_id: string | null; new_ends_on: string; added_budget: number; business_case: string | null; status: string; requested_by: string | null; created_at: string };

const SPENT = "#6476F2";
const DAY = 86_400_000;
const at = (iso: string) => new Date(iso.slice(0, 10) + "T00:00:00Z").getTime();

function CampaignPage() {
  const { campaignId } = Route.useParams();
  const { currentUser, can } = useCurrentUser();
  const [c, setC] = useState<Campaign | null>(null);
  const [actuals, setActuals] = useState<Actual[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [exts, setExts] = useState<Extension[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [nfaRef, setNfaRef] = useState<string | null>(null);
  const [ticket, setTicket] = useState<{ ref_number: string; submitted_at: string } | null>(null);
  const [panel, setPanel] = useState<"none" | "actuals" | "extend" | "status" | "coupons">("none");
  const [allActuals, setAllActuals] = useState(false);

  const load = useCallback(async () => {
    const [{ data: cs }, { data: acts }, { data: cps }, { data: xs }, { data: emps }] = await Promise.all([
      db.from("campaigns").select("*").eq("id", campaignId).maybeSingle(),
      db.from("campaign_actuals").select("*").eq("campaign_id", campaignId).order("on_date"),
      db.from("campaign_coupons").select("code, wallet, amount, issued_at, redeemed_at, redeemed_via").eq("campaign_id", campaignId).limit(5000),
      db.from("campaign_extensions").select("*").eq("campaign_id", campaignId).order("created_at", { ascending: false }),
      db.from("employees").select("employee_id, name"),
    ]);
    const camp = cs as Campaign | null;
    if (camp) camp.budget = Number(camp.budget);
    setC(camp);
    if (camp) setCrumbLabel(`/campaigns/${camp.id}`, camp.name);
    setActuals(((acts ?? []) as Actual[]).map((a) => ({ ...a, on_date: isoDay(a.on_date) ?? String(a.on_date), cost: Number(a.cost), volume: a.volume === null ? null : Number(a.volume) })));
    setCoupons((cps ?? []) as Coupon[]);
    setExts((xs ?? []) as Extension[]);
    setNames(Object.fromEntries(((emps ?? []) as { employee_id: string; name: string }[]).map((e) => [e.employee_id, e.name])));
    if (camp?.submission_id) {
      const { data: s } = await db.from("form_submissions").select("ref_number").eq("id", camp.submission_id).maybeSingle();
      setNfaRef((s as { ref_number: string } | null)?.ref_number ?? null);
    }
    // A partner's campaign: the ticket its operator's mail became.
    if (camp?.partner && camp.request_id) {
      const { data: t } = await db.from("form_submissions").select("ref_number, submitted_at").eq("id", camp.request_id).maybeSingle();
      setTicket((t as { ref_number: string; submitted_at: string } | null) ?? null);
    }
  }, [campaignId]);
  useEffect(() => { void load(); }, [load, currentUser.employee_id]);

  const spent = actuals.reduce((s, a) => s + a.cost, 0);
  const totals = useMemo(() => ({
    beneficiaries: actuals.reduce((s, a) => s + (a.beneficiaries ?? 0), 0),
    transactions: actuals.reduce((s, a) => s + (a.transactions ?? 0), 0),
    volume: actuals.reduce((s, a) => s + (a.volume ?? 0), 0),
  }), [actuals]);

  if (!c) return <div className="mx-auto" style={{ maxWidth: 1280, padding: 28, color: "#8A94A3", fontSize: 13 }}>Loading…</div>;

  const p = pace(c, spent);
  const mine = currentUser.employee_id === c.requester_id || currentUser.employee_id === c.reviewer_id || can("reports.manage");
  const live = c.status === "ongoing" || c.status === "upcoming";
  const pending = exts.find((x) => x.status === "pending");
  const nameOf = (id: string | null) => names[id ?? ""] ?? id ?? "—";
  const done = async () => { setPanel("none"); await load(); };

  // Spending to date, and for a running campaign where its rate takes it by the last day.
  let run = 0;
  const burn: { t: number; spent?: number; projected?: number }[] = actuals.map((a) => ({ t: at(a.on_date), spent: (run += a.cost) }));
  const projectedEnd = p.projected !== null ? (p.projected / 100) * c.budget : null;
  if (projectedEnd !== null && burn.length) {
    burn[burn.length - 1].projected = burn[burn.length - 1].spent;
    burn.push({ t: at(c.ends_on), projected: projectedEnd });
  }
  const t0 = at(c.starts_on), t1 = at(c.ends_on);
  const timeShare = c.status === "upcoming" || c.status === "discarded" ? 0 : c.status === "ongoing" ? (p.elapsed / p.length) * 100 : 100;

  const kpis: { key: string; label: string; target: number | undefined; actual: number; fmt: (n: number) => string }[] = [
    { key: "beneficiaries", label: "Beneficiaries", target: c.kpi.beneficiaries, actual: totals.beneficiaries, fmt: (n) => money(Math.round(n)) },
    { key: "transactions", label: "Transactions", target: c.kpi.transactions, actual: totals.transactions, fmt: (n) => money(Math.round(n)) },
    { key: "volume", label: "Transaction volume", target: c.kpi.volume, actual: totals.volume, fmt: (n) => `BDT ${money(Math.round(n))}` },
    { key: "total_cost", label: "Cost", target: c.kpi.total_cost ?? c.budget, actual: spent, fmt: (n) => `BDT ${money(Math.round(n))}` },
  ];
  const latest = [...actuals].reverse();
  const shownActuals = allActuals ? latest : latest.slice(0, 5);

  const btn: React.CSSProperties = { display: "inline-flex", alignItems: "center", gap: 7, height: 36, padding: "0 14px", border: "1px solid #E3E8EF", background: "#FFFFFF", borderRadius: 9, fontSize: 13.5, color: "#344050", cursor: "pointer" };

  return (
    <div className="mx-auto flex flex-col" style={{ maxWidth: 1480, padding: "14px 28px 48px", gap: 18 }}>
      <Link to="/campaigns" className="inline-flex items-center" style={{ gap: 6, alignSelf: "flex-start", fontSize: 13, color: "#5D6878", padding: "4px 2px", textDecoration: "none" }}>
        <ArrowLeft size={14} /> Campaigns
      </Link>

      <div className="flex flex-wrap items-start justify-between" style={{ gap: 14 }}>
        <div className="flex flex-col min-w-0" style={{ gap: 6 }}>
          <div className="flex flex-wrap items-center" style={{ gap: 10 }}>
            <h1 style={{ margin: 0, fontSize: 15, fontWeight: 500, color: "#1B2230" }} data-testid="campaign-name">{c.name}</h1>
            <StatusPill status={c.status} small />
            {c.exceptional && <Chip tone="pink" title="Approved on the exceptional route, CXO first">Exceptional approval</Chip>}
            {c.partner && <Chip tone="indigo"><Handshake size={11} />{c.partner}</Chip>}
          </div>
          <span style={{ fontSize: 13, color: "#5D6878" }}>
            {c.team ? <>{c.team} · </> : null}{c.modality} · {c.partner ? `${c.partner} customers` : `${c.audience ?? ""}s`} · {c.product ? <>{c.product} · </> : null}{dmy(c.starts_on)} – {dmy(c.ends_on)}
            {nfaRef && c.submission_id && <> · NFA <Link to="/status/$submissionId" params={{ submissionId: c.submission_id }} style={{ color: "#3A4FC0" }}>{nfaRef}</Link></>}
            {" · "}Requested by <span style={{ color: "#1B2230" }}>{nameOf(c.requester_id)}</span>
            {" · "}reviewed by <span style={{ color: "#1B2230" }}>{nameOf(c.reviewer_id)}</span>
          </span>
        </div>
        {mine && (
          <div className="flex flex-wrap" style={{ gap: 8 }}>
            {live && !pending && <button type="button" name="extend" style={btn} onClick={() => setPanel("extend")}><CalendarPlus size={14} />Extend</button>}
            {c.coupon && <button type="button" style={btn} onClick={() => setPanel("coupons")}><Ticket size={14} />Import coupons</button>}
            {live && <button type="button" style={btn} onClick={() => setPanel("status")}><PauseCircle size={14} />Status</button>}
            {c.status !== "upcoming" && c.status !== "discarded" && (
              <button type="button" name="record-actuals" aria-haspopup="dialog" onClick={() => setPanel("actuals")}
                      style={{ ...btn, border: 0, background: PRIMARY, color: "#FFFFFF", fontWeight: 500, padding: "0 16px", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.12)" }}>
                <Plus size={14} />Record actuals
              </button>
            )}
          </div>
        )}
      </div>

      {p.pct >= 95 && (
        <Banner tone={p.pct >= 100 ? "red" : "amber"}>
          <span style={{ fontWeight: 500, color: "#1B2230" }}>{Math.round(p.pct * 10) / 10}% of the budget is spent.</span>
          {c.alerted["95"] && ` ${nameOf(c.requester_id) === "—" ? "The requester" : nameOf(c.requester_id)} was told on ${dmy(isoDay(c.alerted["95"]))}.`}
        </Banner>
      )}
      {c.status_note && <Banner tone="zinc">{c.status_note}</Banner>}
      {pending && (
        <Banner tone="amber">
          An extension to <span style={{ fontWeight: 500, color: "#1B2230" }}>{dmy(pending.new_ends_on)}</span>{pending.added_budget ? <> with BDT {money(Number(pending.added_budget))} more</> : null} is waiting for approval.{" "}
          {pending.submission_id && <Link to="/status/$submissionId" params={{ submissionId: pending.submission_id }} style={{ color: "#8A5300", fontWeight: 500 }}>See its approvals</Link>}
        </Banner>
      )}

      <section className="d-top grid" style={{ gap: 12 }} aria-label="Summary" data-testid="campaign-budget">
        <Stat label="Spent" pre="BDT" value={lakh(spent)} post={`of ${lakh(c.budget)} lakh`}>
          <BarPct pct={p.pct} color={p.pct >= 100 ? "#D9534A" : p.pct >= 95 ? "#E08A3C" : SPENT} />
        </Stat>
        <Stat label="Run rate" pre="BDT" value={Math.round(p.runRate).toLocaleString("en-US")} post="/ day"
              sub={`Average over ${p.elapsed} day${p.elapsed === 1 ? "" : "s"} of ${p.length}`} />
        {c.status === "ongoing" && p.projected !== null ? (
          <Stat label="Projected" value={`${Math.round(p.projected)}%`} tone={p.projected > 100 ? "#B4372D" : undefined}
                sub={`BDT ${lakh(projectedEnd ?? 0)} lakh by ${dmy(c.ends_on).slice(0, 5)}`} />
        ) : (
          <Stat label="Budget used" value={`${Math.round(p.pct)}%`} tone={p.pct > 100 ? "#B4372D" : undefined}
                sub={c.status === "upcoming" ? `Starts ${dmy(c.starts_on)}` : `Ended ${dmy(c.ends_on)}`} />
        )}
        <Stat label="Time left" value={String(c.status === "upcoming" ? p.length : p.daysLeft)} post="days"
              sub={c.status === "upcoming" ? "Not started yet" : undefined}>
          {c.status !== "upcoming" && <BarPct pct={timeShare} color="#B4BDC9" />}
        </Stat>
      </section>

      <div className="d-mid grid" style={{ gap: 16 }}>
        <Section title="Spending" aside={
          <span className="flex flex-wrap" style={{ gap: 14 }}>
            <Legend line={`2px solid ${SPENT}`}>Spent</Legend>
            {projectedEnd !== null && <Legend line="2px dotted #D9534A">Projected</Legend>}
            <Legend line="2px dashed #8A94A3">Budget</Legend>
          </span>}>
          {actuals.length ? (
            <ResponsiveContainer width="100%" height={250}>
              <ComposedChart data={burn} margin={{ top: 10, right: 12, bottom: 0, left: 0 }}>
                <defs>
                  <linearGradient id="spentFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor={SPENT} stopOpacity={0.16} /><stop offset="1" stopColor={SPENT} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="t" type="number" scale="time" domain={[t0, t1]} ticks={[t0, t0 + (t1 - t0) / 2, t1]}
                       tickFormatter={(v: number) => { const d = new Date(v); return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`; }}
                       tick={{ fontSize: 11, fill: "#9AA3B2" }} axisLine={false} tickLine={false} />
                <YAxis domain={[0, Math.max(c.budget, spent, projectedEnd ?? 0) * 1.08]} ticks={[0, c.budget]} tickFormatter={(v: number) => (v / 1e5).toFixed(0)}
                       tick={{ fontSize: 11, fill: "#9AA3B2" }} axisLine={false} tickLine={false} width={34} />
                <ReferenceLine y={0} stroke="#F0F3F7" />
                <ReferenceLine y={c.budget} stroke="#344462" strokeDasharray="4 4" strokeOpacity={0.6} />
                <Tooltip cursor={{ stroke: "#CFD7E2" }} content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const pt = payload[0].payload as { t: number; spent?: number; projected?: number };
                  const v = pt.spent ?? pt.projected ?? 0;
                  return (
                    <div style={{ background: "#fff", border: "1px solid #E3E8EF", borderRadius: 10, padding: "8px 10px", fontSize: 12, boxShadow: "0 4px 12px rgba(0,0,0,.08)" }}>
                      <div style={{ fontWeight: 500 }}>{dmy(new Date(pt.t).toISOString().slice(0, 10))}</div>
                      <div>{pt.spent !== undefined ? "Spent to date" : "Projected"}: <span style={{ fontWeight: 500 }}>BDT {Math.round(v).toLocaleString("en-US")}</span></div>
                      <div style={{ color: "#5D6878" }}>{Math.round((v / c.budget) * 1000) / 10}% of budget</div>
                    </div>
                  );
                }} />
                <Area type="linear" dataKey="spent" stroke={SPENT} strokeWidth={2.4} fill="url(#spentFill)" dot={false} activeDot={{ r: 4, stroke: "#fff", strokeWidth: 2 }} isAnimationActive={false} connectNulls={false} />
                <Line type="linear" dataKey="projected" stroke="#D9534A" strokeWidth={2} strokeDasharray="2 5" strokeLinecap="round" dot={false} isAnimationActive={false} connectNulls />
              </ComposedChart>
            </ResponsiveContainer>
          ) : <div style={{ padding: "40px 0", textAlign: "center", fontSize: 13, color: "#8A94A3" }}>Nothing spent yet.</div>}
        </Section>

        <Section title="KPIs">
          <div className="flex flex-col" style={{ gap: 18, paddingTop: 2 }} data-testid="campaign-kpi">
            {kpis.map((k) => {
              const share = k.target ? (k.actual / k.target) * 100 : 0;
              const cost = k.key === "total_cost";
              const warnCost = cost && share >= 95;
              return (
                <div key={k.key} className="flex flex-col" style={{ gap: 7 }}>
                  <div className="flex items-baseline justify-between" style={{ gap: 8 }}>
                    <span style={{ fontSize: 13, color: "#344050" }}>{k.label}</span>
                    <span style={{ fontSize: 12.5, fontWeight: 500, color: warnCost ? "#B4372D" : "#1B2230", fontVariantNumeric: "tabular-nums" }}>{k.target ? `${Math.round(share)}%` : "—"}</span>
                  </div>
                  <span style={{ display: "block", height: 5, borderRadius: 3, background: "#EEF2F6", overflow: "hidden" }}>
                    <span style={{ display: "block", height: "100%", width: `${Math.min(100, share)}%`, borderRadius: 3, background: warnCost ? (share >= 100 ? "#D9534A" : "#E08A3C") : SPENT }} />
                  </span>
                  <span style={{ fontSize: 12, color: "#8A94A3", fontVariantNumeric: "tabular-nums" }}>
                    <span style={{ color: "#4A5668" }}>{k.fmt(k.actual)}</span> of {k.target ? k.fmt(k.target) : "no target set"}
                  </span>
                </div>
              );
            })}
          </div>
        </Section>
      </div>

      {(c.partner || c.so_configured_at) && <GoLive c={c} ticket={ticket} nfaRef={nfaRef} names={names} />}

      <div className="flex flex-wrap items-start" style={{ gap: 16 }}>
        <Section title="Actuals" pad={false} style={{ flex: "1.9 1 520px" }}
          aside={actuals.length > 5 ? (
            <button type="button" onClick={() => setAllActuals(!allActuals)} className="inline-flex items-center"
                    style={{ gap: 4, fontSize: 12.5, color: "#3A4FC0", border: 0, background: "transparent", cursor: "pointer", padding: 0 }}>
              {allActuals ? "Show the latest 5" : `View all ${actuals.length}`}<ChevronRight size={13} />
            </button>) : undefined}>
          <div style={{ overflowX: "auto", marginTop: 12, maxHeight: allActuals ? 420 : undefined, overflowY: allActuals ? "auto" : undefined }}>
            <table style={{ width: "100%", minWidth: 560, borderCollapse: "collapse", fontSize: 13.5, color: "#1B2230" }} data-testid="campaign-actuals">
              <thead><tr>
                <th style={th}>Date</th><th style={{ ...th, textAlign: "right" }}>Cost (BDT)</th><th style={{ ...th, textAlign: "right" }}>Beneficiaries</th>
                <th style={{ ...th, textAlign: "right" }}>Transactions</th><th style={th}>Recorded by</th>
              </tr></thead>
              <tbody>
                {shownActuals.map((a, i) => {
                  const last = i === shownActuals.length - 1;
                  return (
                    <tr key={a.id} className="row">
                      <td style={{ ...td(last), fontWeight: 500 }}>{dmy(a.on_date)}</td>
                      <td style={{ ...td(last), textAlign: "right" }}>{a.cost.toLocaleString("en-US")}</td>
                      <td style={{ ...td(last), textAlign: "right" }}>{a.beneficiaries?.toLocaleString("en-US") ?? "—"}</td>
                      <td style={{ ...td(last), textAlign: "right" }}>{a.transactions?.toLocaleString("en-US") ?? "—"}</td>
                      <td style={td(last)}>
                        <span className="inline-flex items-center" style={{ gap: 7, color: "#4A5668" }} title={a.note ?? undefined}>
                          <Avatar name={nameOf(a.recorded_by)} size={22} />{nameOf(a.recorded_by)}{a.note ? <span style={{ color: "#8A94A3" }}> · {a.note}</span> : null}
                        </span>
                      </td>
                    </tr>
                  );
                })}
                {!actuals.length && <tr><td colSpan={5} style={{ ...td(true), color: "#8A94A3" }}>Nothing recorded yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </Section>

        <Section title="Reporting details" pad={false} style={{ flex: "1 1 300px" }}>
          <div className="grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8, padding: "14px 20px" }}>
            {([["Modality", c.modality], ["Product", c.product], ["Beneficiary", c.beneficiary], ["Cost center", c.cost_center], ["GL code", c.gl_code]] as const).map(([k, v]) => (
              <div key={k} className="flex flex-col" style={{ gap: 3, padding: "12px 14px", borderRadius: 12, background: "#F6F8FB" }}>
                <span style={{ fontSize: 12, color: "#5D6878" }}>{k}</span>
                <span style={{ fontSize: 13.5, fontWeight: 500, color: "#1B2230" }}>{v ?? "—"}</span>
              </div>
            ))}
          </div>
          <div className="flex flex-col" style={{ padding: "0 20px 20px", gap: 8 }}>
            <span style={{ fontSize: 12.5, color: "#5D6878" }}>
              {c.wallets.length ? "Wallet-wise budget" : "No wallet-wise budget"}{c.reviewer_id ? ` · reviewed by ${nameOf(c.reviewer_id)}` : ""}
            </span>
            {c.wallets.map((w) => (
              <div key={w.wallet} className="flex items-center justify-between" style={{ gap: 12, padding: "12px 14px", borderRadius: 12, border: "1px solid #E3E8EF" }}>
                <span style={{ fontSize: 13, color: "#1B2230" }}>{w.wallet}</span>
                <span style={{ fontSize: 13.5, fontWeight: 500, color: "#1B2230", fontVariantNumeric: "tabular-nums" }}>BDT {Number(w.budget).toLocaleString("en-US")}</span>
              </div>
            ))}
          </div>
        </Section>
      </div>

      {c.coupon && <Coupons coupons={coupons} />}

      {exts.length > 0 && (
        <Section title="Extensions">
          {exts.map((x, i) => (
            <div key={x.id} className="flex items-center flex-wrap" style={{ gap: 12, fontSize: 13, padding: "10px 0", borderTop: i ? "1px solid #F0F3F7" : undefined }}>
              <Chip tone={x.status === "approved" ? "green" : x.status === "rejected" ? "red" : "amber"}>{x.status}</Chip>
              <span>To <span style={{ fontWeight: 500 }}>{dmy(x.new_ends_on)}</span>{Number(x.added_budget) ? <>, BDT {money(Number(x.added_budget))} more</> : null}</span>
              <span style={{ color: "#5D6878", flex: 1, minWidth: 200 }} className="truncate">{x.business_case}</span>
              {x.submission_id && <Link to="/status/$submissionId" params={{ submissionId: x.submission_id }} style={{ color: "#3A4FC0", fontSize: 12.5 }}>Approvals</Link>}
            </div>
          ))}
        </Section>
      )}

      <Modal open={panel === "actuals"} onClose={() => setPanel("none")} title="Record actuals" sub={c.name}><ActualsForm campaign={c} onDone={done} onCancel={() => setPanel("none")} /></Modal>
      <Modal open={panel === "extend"} onClose={() => setPanel("none")} title="Extend this campaign" sub={c.name}><ExtendForm campaign={c} onDone={done} onCancel={() => setPanel("none")} /></Modal>
      <Modal open={panel === "status"} onClose={() => setPanel("none")} title="Change its status" sub={c.name}><StatusForm campaign={c} onDone={done} onCancel={() => setPanel("none")} /></Modal>
      <Modal open={panel === "coupons"} onClose={() => setPanel("none")} title="Import coupon records" sub={c.name}><CouponImport campaign={c} onDone={done} /></Modal>
    </div>
  );
}

const th: React.CSSProperties = { textAlign: "left", fontSize: 12.5, fontWeight: 400, color: "#5D6878", padding: "10px 18px", background: "#FBFCFD", borderBottom: "1px solid #EDF1F5", whiteSpace: "nowrap" };
const td = (last: boolean): React.CSSProperties => ({ padding: "12px 18px", borderBottom: last ? 0 : "1px solid #F0F3F7", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" });

function Legend({ line, children }: { line: string; children: React.ReactNode }) {
  return <span className="inline-flex items-center" style={{ gap: 6, fontSize: 12, color: "#5D6878" }}><span style={{ width: 14, height: 0, borderTop: line }} />{children}</span>;
}

function Banner({ tone, children }: { tone: "amber" | "red" | "zinc"; children: React.ReactNode }) {
  const t = { amber: ["#F1D9B0", "#FFFAF1", "#6B4A12", "#C27C1A"], red: ["#F3C9C4", "#FFF6F5", "#7A2A22", "#B4372D"], zinc: ["#E3E8EF", "#FBFCFD", "#4A5668", "#8A94A3"] }[tone];
  return (
    <div className="flex items-center" style={{ gap: 10, padding: "11px 16px", border: `1px solid ${t[0]}`, borderRadius: 12, background: t[1], fontSize: 13, color: t[2] }}>
      <AlertTriangle size={15} style={{ color: t[3], flexShrink: 0 }} />
      <span>{children}</span>
    </div>
  );
}

function Modal({ open, onClose, title, sub, children }: { open: boolean; onClose: () => void; title: string; sub: string; children: React.ReactNode }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="p-0 gap-0 overflow-hidden" style={{ maxWidth: 520, borderRadius: 16, border: 0, boxShadow: "0 24px 60px -12px rgba(20,30,50,0.35)" }}>
        <div className="flex flex-col" style={{ gap: 2, padding: "16px 20px", borderBottom: "1px solid #EDF1F5" }}>
          <DialogTitle style={{ margin: 0, fontSize: 15, fontWeight: 500, color: "#1B2230" }}>{title}</DialogTitle>
          <span style={{ fontSize: 12.5, color: "#5D6878" }}>{sub}</span>
        </div>
        {children}
      </DialogContent>
    </Dialog>
  );
}

const fieldInput: React.CSSProperties = { height: 38, boxSizing: "border-box", width: "100%", padding: "0 12px", border: "1px solid #E3E8EF", borderRadius: 9, background: "#FFFFFF", fontSize: 13.5, color: "#1B2230" };

function F({ label, optional, wide, children }: { label: string; optional?: boolean; wide?: boolean; children: React.ReactNode }) {
  return (
    <label className="flex flex-col" style={{ gap: 6, gridColumn: wide ? "1 / -1" : undefined }}>
      <span style={{ fontSize: 13, fontWeight: 500, color: "#1B2230" }}>{label}{optional && <span style={{ fontWeight: 400, color: "#8A94A3", marginLeft: 6, fontSize: 12 }}>Optional</span>}</span>
      {children}
    </label>
  );
}

function Bdt({ children }: { children: React.ReactNode }) {
  return (
    <span style={{ position: "relative", display: "block" }}>
      <span style={{ position: "absolute", left: 12, top: 10, fontSize: 13, color: "#8A94A3" }}>BDT</span>
      {children}
    </span>
  );
}

function Foot({ children }: { children: React.ReactNode }) {
  return <div className="flex justify-end" style={{ gap: 8, padding: "14px 20px", borderTop: "1px solid #EDF1F5", background: "#FBFCFD" }}>{children}</div>;
}

const ghostBtn: React.CSSProperties = { height: 36, padding: "0 14px", border: "1px solid #E3E8EF", background: "#FFFFFF", borderRadius: 9, fontSize: 13.5, color: "#344050", cursor: "pointer" };
const darkBtn = (off: boolean): React.CSSProperties => ({ height: 36, padding: "0 16px", border: 0, background: PRIMARY, borderRadius: 9, fontSize: 13.5, fontWeight: 500, color: "#FFFFFF", cursor: off ? "not-allowed" : "pointer", opacity: off ? 0.55 : 1 });

/**
 * From the operator's mail to live: "Email is converted to AMS ticket ...
 * A secondary NFA ticket is automatically created upon approval ... sent
 * to SO team for configuration ... UAT will be performed by Telecom team
 * once SO team configures the campaign & it goes live. This UAT result
 * will be shared in a mail format which will be updated in the AMS
 * ticket" (SOW v1.1, Commercial, chart 1).
 */
function GoLive({ c, ticket, nfaRef, names }: { c: Campaign; ticket: { ref_number: string; submitted_at: string } | null; nfaRef: string | null; names: Record<string, string> }) {
  const when = (v: unknown) => (v ? dmy(isoDay(v)) : null);
  const steps: { done: boolean | "failed"; title: React.ReactNode; detail: React.ReactNode }[] = [];
  if (c.partner) {
    steps.push({ done: !!ticket, title: <>{c.partner}'s mail became ticket {ticket && c.request_id
      ? <Link to="/status/$submissionId" params={{ submissionId: c.request_id }} style={{ color: "#3A4FC0" }}>{ticket.ref_number}</Link> : "—"}</>,
      detail: ticket ? `${when(ticket.submitted_at)} · checked by the telecom team` : null });
  }
  steps.push({ done: true, title: <>NFA {nfaRef && c.submission_id
    ? <Link to="/status/$submissionId" params={{ submissionId: c.submission_id }} style={{ color: "#3A4FC0" }}>{nfaRef}</Link> : ""} approved</>,
    detail: `Heads of department and the finance review${names[c.reviewer_id ?? ""] ? ` (${names[c.reviewer_id ?? ""]})` : ""}` });
  steps.push({ done: !!c.so_configured_at, title: c.so_configured_at ? "Configured by SO" : "Not configured by SO",
    detail: c.so_configured_at ? `${when(c.so_configured_at)}${c.so_configured_by ? ` · ${names[c.so_configured_by] ?? c.so_configured_by}` : ""}` : "Its NFA did not need SO configuration" });
  if (c.partner) {
    steps.push({
      done: c.uat_result === "passed" ? true : c.uat_result === "failed" ? "failed" : false,
      title: c.uat_result === "passed" ? "UAT passed" : c.uat_result === "failed" ? "UAT failed" : "UAT awaited",
      detail: c.uat_result
        ? <>{when(c.uat_at)} · mailed by {c.uat_from}{c.uat_note ? <> · <span style={{ color: "#4A5668" }}>{c.uat_note}</span></> : null}</>
        : <>The telecom team's result lands here when their mail quotes {ticket?.ref_number ?? nfaRef ?? "the ticket"}.</>,
    });
  }
  return (
    <Section title={<span className="inline-flex items-center" style={{ gap: 8 }}><Handshake size={15} /> {c.partner ? "From the partner's mail to live" : "Go-live"}</span>}>
      <ol className="grid" style={{ gap: 14, gridTemplateColumns: `repeat(auto-fit, minmax(200px, 1fr))`, listStyle: "none", margin: 0, padding: 0 }} data-testid="campaign-golive">
        {steps.map((s, i) => (
          <li key={i} className="flex" style={{ gap: 8, fontSize: 13 }}>
            {s.done === true ? <CheckCircle2 size={16} style={{ color: "#2F9E6B", flexShrink: 0, marginTop: 1 }} />
              : s.done === "failed" ? <XCircle size={16} style={{ color: "#D9534A", flexShrink: 0, marginTop: 1 }} />
              : <Circle size={16} style={{ color: "#8A94A3", flexShrink: 0, marginTop: 1 }} />}
            <div className="min-w-0">
              <div style={{ fontWeight: 500, color: s.done === "failed" ? "#B4372D" : "#1B2230" }}>{s.title}</div>
              {s.detail && <div style={{ color: "#5D6878", marginTop: 2, fontSize: 12.5 }}>{s.detail}</div>}
            </div>
          </li>
        ))}
      </ol>
    </Section>
  );
}

function Coupons({ coupons }: { coupons: Coupon[] }) {
  const redeemed = coupons.filter((k) => k.redeemed_at);
  const byService = ["App", "USSD", "Agent", "Merchant"].map((s) => ({ s, n: redeemed.filter((k) => k.redeemed_via === s).length })).filter((x) => x.n);
  const max = Math.max(1, ...byService.map((b) => b.n));
  return (
    <Section title={<span className="inline-flex items-center" style={{ gap: 8 }}><Ticket size={15} /> Coupons</span>}>
      <div className="grid" style={{ gap: 20, gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))" }} data-testid="campaign-coupons">
        <div>
          <div className="flex" style={{ gap: 24, marginBottom: 14 }}>
            {[["Issued", coupons.length.toLocaleString()], ["Redeemed", redeemed.length.toLocaleString()], ["Rate", `${coupons.length ? Math.round((redeemed.length / coupons.length) * 100) : 0}%`]].map(([k, v]) => (
              <div key={k}><div style={{ fontSize: 12, color: "#5D6878" }}>{k}</div><div style={{ fontSize: 22, fontWeight: 500, fontVariantNumeric: "tabular-nums" }}>{v}</div></div>
            ))}
          </div>
          <div style={{ fontSize: 12.5, color: "#5D6878", marginBottom: 8 }}>Redeemed through</div>
          {byService.map((b) => (
            <div key={b.s} className="flex items-center" style={{ gap: 8, fontSize: 13, marginBottom: 8 }}>
              <span style={{ width: 70 }}>{b.s}</span>
              <div style={{ flex: 1, height: 10, background: "#EEF2F6", borderRadius: 5 }}>
                <div style={{ width: `${(b.n / max) * 100}%`, height: 10, background: SPENT, borderRadius: 5 }} />
              </div>
              <span style={{ width: 44, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{b.n}</span>
            </div>
          ))}
        </div>
        <div style={{ maxHeight: 260, overflowY: "auto", border: "1px solid #EDF1F5", borderRadius: 12 }}>
          <table className="w-full" style={{ fontSize: 12.5, borderCollapse: "collapse" }}>
            <thead><tr><th style={{ ...th, padding: "8px 12px" }}>Code</th><th style={{ ...th, padding: "8px 12px" }}>Wallet</th><th style={{ ...th, padding: "8px 12px" }}>Redeemed</th><th style={{ ...th, padding: "8px 12px" }}>Via</th></tr></thead>
            <tbody>
              {coupons.slice(0, 200).map((k) => (
                <tr key={k.code} style={{ borderTop: "1px solid #F0F3F7" }}>
                  <td style={{ padding: "7px 12px", fontFamily: "JetBrains Mono, monospace" }}>{k.code}</td>
                  <td style={{ padding: "7px 12px" }}>{k.wallet ? k.wallet.replace(/^(\d{3})\d+(\d{3})$/, "$1•••••$2") : "—"}</td>
                  <td style={{ padding: "7px 12px" }}>{k.redeemed_at ? dmy(isoDay(k.redeemed_at)) : <span style={{ color: "#8A94A3" }}>not yet</span>}</td>
                  <td style={{ padding: "7px 12px" }}>{k.redeemed_via ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Section>
  );
}

function ActualsForm({ campaign, onDone, onCancel }: { campaign: Campaign; onDone: () => Promise<void>; onCancel: () => void }) {
  const today = new Date().toISOString().slice(0, 10);
  const [on, setOn] = useState(today);
  const [cost, setCost] = useState("");
  const [ben, setBen] = useState("");
  const [tx, setTx] = useState("");
  const [vol, setVol] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const n = (v: string) => (v.trim() === "" ? null : Number(v.replace(/,/g, "")));
  return (
    <>
      <div className="rec-grid grid" style={{ padding: "18px 20px", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 14 }}>
        <F label="Day" wide><DateInput name="actual-date" style={fieldInput} value={on} max={today} onChange={(iso) => setOn(iso)} /></F>
        <F label="Cost"><Bdt><input name="actual-cost" inputMode="decimal" placeholder="0" style={{ ...fieldInput, paddingLeft: 46 }} value={cost} onChange={(e) => setCost(e.target.value)} /></Bdt></F>
        <F label="Volume"><Bdt><input name="actual-volume" inputMode="decimal" placeholder="0" style={{ ...fieldInput, paddingLeft: 46 }} value={vol} onChange={(e) => setVol(e.target.value)} /></Bdt></F>
        <F label="Beneficiaries"><input name="actual-beneficiaries" inputMode="numeric" placeholder="0" style={fieldInput} value={ben} onChange={(e) => setBen(e.target.value)} /></F>
        <F label="Transactions"><input name="actual-transactions" inputMode="numeric" placeholder="0" style={fieldInput} value={tx} onChange={(e) => setTx(e.target.value)} /></F>
        <F label="Note" optional wide><input placeholder="Anything worth knowing about this day" style={fieldInput} value={note} onChange={(e) => setNote(e.target.value)} /></F>
      </div>
      <Foot>
        <button type="button" style={ghostBtn} onClick={onCancel}>Cancel</button>
        <button type="button" name="save-actuals" disabled={busy || !cost} style={darkBtn(busy || !cost)} onClick={async () => {
          setBusy(true);
          const { error } = await db.rpc("record_campaign_actuals", {
            p_campaign: campaign.id, p_on_date: on, p_cost: n(cost), p_beneficiaries: n(ben), p_transactions: n(tx), p_volume: n(vol), p_note: note || null,
          });
          setBusy(false);
          if (error) return void toast.error(error.message);
          toast.success("Recorded");
          await onDone();
        }}>{busy ? "Saving…" : "Save actuals"}</button>
      </Foot>
    </>
  );
}

function ExtendForm({ campaign, onDone, onCancel }: { campaign: Campaign; onDone: () => Promise<void>; onCancel: () => void }) {
  const [end, setEnd] = useState("");
  const [budget, setBudget] = useState("");
  const [caseText, setCaseText] = useState("");
  const [route, setRoute] = useState("Regular");
  const [busy, setBusy] = useState(false);
  const off = busy || !end || !caseText.trim();
  return (
    <>
      <div className="rec-grid grid" style={{ padding: "18px 20px", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 14 }}>
        <p style={{ gridColumn: "1 / -1", fontSize: 13, color: "#4A5668", margin: 0, lineHeight: 1.5 }}>
          An extension keeps the modality it was approved with ({campaign.modality}). The updated business case goes to the finance review, and the
          extension follows the regular or the exceptional approval route like the original.
        </p>
        <F label={`New end date (now ${dmy(campaign.ends_on)})`}><DateInput name="extend-end" style={fieldInput} min={campaign.ends_on} value={end} onChange={(iso) => setEnd(iso)} /></F>
        <F label="Additional budget" optional><Bdt><input name="extend-budget" inputMode="decimal" placeholder="0" style={{ ...fieldInput, paddingLeft: 46 }} value={budget} onChange={(e) => setBudget(e.target.value)} /></Bdt></F>
        <F label="Approval route" wide>
          <select style={fieldInput} value={route} onChange={(e) => setRoute(e.target.value)}><option>Regular</option><option>Exceptional</option></select>
        </F>
        <F label="Updated business case" wide>
          <textarea name="extend-case" rows={4} style={{ ...fieldInput, height: "auto", padding: "10px 12px", resize: "vertical" }} value={caseText} onChange={(e) => setCaseText(e.target.value)} />
        </F>
      </div>
      <Foot>
        <button type="button" style={ghostBtn} onClick={onCancel}>Cancel</button>
        <button type="button" name="send-extension" disabled={off} style={darkBtn(off)} onClick={async () => {
          setBusy(true);
          const { error } = await db.rpc("request_campaign_extension", {
            p_campaign: campaign.id, p_new_ends_on: end, p_added_budget: Number(budget.replace(/,/g, "")) || 0, p_business_case: caseText, p_route: route,
          });
          setBusy(false);
          if (error) return void toast.error(error.message);
          toast.success("Extension sent for approval");
          await onDone();
        }}>{busy ? "Sending…" : "Send for approval"}</button>
      </Foot>
    </>
  );
}

function StatusForm({ campaign, onDone, onCancel }: { campaign: Campaign; onDone: () => Promise<void>; onCancel: () => void }) {
  const [status, setStatus] = useState<Campaign["status"]>(campaign.status === "upcoming" ? "discarded" : "discontinued");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <>
      <div className="grid" style={{ padding: "18px 20px", gap: 14 }}>
        <F label="Status">
          <select name="campaign-status" style={fieldInput} value={status} onChange={(e) => setStatus(e.target.value as Campaign["status"])}>
            {campaign.status === "upcoming" && <option value="discarded">Discarded — it will not run</option>}
            {campaign.status === "ongoing" && <option value="discontinued">Discontinued — stopped early</option>}
            {campaign.status === "ongoing" && <option value="completed">Completed</option>}
          </select>
        </F>
        <F label="Why" optional><input style={fieldInput} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Shown on the campaign" /></F>
      </div>
      <Foot>
        <button type="button" style={ghostBtn} onClick={onCancel}>Cancel</button>
        <button type="button" disabled={busy} style={{ ...darkBtn(busy), background: "#B4372D" }} onClick={async () => {
          setBusy(true);
          const { error } = await db.rpc("set_campaign_status", { p_campaign: campaign.id, p_status: status, p_note: note || null });
          setBusy(false);
          if (error) return void toast.error(error.message);
          toast.success("Status changed");
          await onDone();
        }}>{busy ? "Changing…" : "Change status"}</button>
      </Foot>
    </>
  );
}

function CouponImport({ campaign, onDone }: { campaign: Campaign; onDone: () => Promise<void> }) {
  const [rows, setRows] = useState<Record<string, string>[] | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <div style={{ padding: "18px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
        <p style={{ fontSize: 13, color: "#4A5668", margin: 0, lineHeight: 1.5 }}>
          A CSV from the redemption services, with columns <code>code</code>, <code>wallet</code>, <code>amount</code>, <code>issued_on</code>,
          <code> redeemed_on</code> and <code>redeemed_via</code> (App, USSD, Agent or Merchant). A code already recorded is updated.
        </p>
        <label className="inline-flex items-center self-start" style={{ ...ghostBtn, gap: 8, display: "inline-flex" }}>
          <FileSpreadsheet size={14} /> {fileName ?? "Choose a CSV"}
          <input type="file" accept=".csv" aria-label="Coupon file" style={{ display: "none" }} onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            setFileName(f.name);
            const [head, ...body] = parseCsv(await f.text());
            const keys = (head ?? []).map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
            setRows(body.map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ""]))));
          }} />
        </label>
        {rows && <span style={{ fontSize: 13 }}>{rows.length} coupons in the file.</span>}
      </div>
      <Foot>
        <button type="button" disabled={busy || !rows} style={darkBtn(busy || !rows)} onClick={async () => {
          if (!rows) return;
          setBusy(true);
          const { data, error } = await db.rpc("import_coupons", { p_campaign: campaign.id, p_rows: JSON.stringify(rows) });
          setBusy(false);
          if (error) return void toast.error(error.message);
          const r = data as { imported: number; skipped: number };
          toast.success(`${r.imported} imported${r.skipped ? `, ${r.skipped} skipped` : ""}`);
          await onDone();
        }}>{busy ? "Importing…" : "Import"}</button>
      </Foot>
    </>
  );
}
