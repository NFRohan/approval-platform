// What a campaign's numbers mean: spent against budget, the daily run
// rate, and where that rate ends up by the last day. Shared by the list
// and the campaign page so they always agree.

export type Campaign = {
  id: string; submission_id: string | null; request_id: string | null; name: string; audience: string | null;
  modality: string | null; coupon: boolean; exceptional: boolean;
  status: "upcoming" | "ongoing" | "completed" | "discontinued" | "discarded";
  starts_on: string; ends_on: string; budget: number; kpi: Record<string, number>; wallets: { wallet: string; budget: number }[];
  cost_center: string | null; gl_code: string | null; product: string | null; beneficiary: string | null;
  requester_id: string | null; reviewer_id: string | null; alerted: Record<string, string>; status_note: string | null;
  /** The raising team (SOW v1.1, Commercial Campaigns), and for a partner's campaign the operator and its go-live. */
  team: string | null; partner: string | null;
  so_configured_at: string | null; so_configured_by: string | null;
  uat_result: "passed" | "failed" | null; uat_at: string | null; uat_from: string | null; uat_note: string | null;
};

/** What has been achieved on a campaign so far, summed from its actuals. */
export type Achieved = { cost: number; beneficiaries: number; transactions: number; volume: number };
export const NOTHING: Achieved = { cost: 0, beneficiaries: 0, transactions: 0, volume: 0 };

export const TEAMS = ["Merchant Strategy & Development", "Pricing", "Campaign & Promotion", "Business Planning", "Telecom"] as const;

/**
 * How a running campaign is doing against its targets for the time it
 * has run: each KPI's share of target, the best-known one (beneficiaries,
 * else transactions, else volume) as the headline, and whether it is
 * behind — under three quarters of where its share of days says it
 * should be, once a fifth of the way in.
 */
export function attainment(c: Campaign, got: Achieved, today = new Date()) {
  const p = pace(c, got.cost, today);
  const share = (n: number, t?: number) => (t ? (n / t) * 100 : null);
  const kpi = {
    beneficiaries: share(got.beneficiaries, c.kpi.beneficiaries),
    transactions: share(got.transactions, c.kpi.transactions),
    volume: share(got.volume, c.kpi.volume),
  };
  const headline = kpi.beneficiaries ?? kpi.transactions ?? kpi.volume;
  const timeShare = (p.elapsed / p.length) * 100;
  const behind = c.status === "ongoing" && headline !== null && timeShare >= 20 && headline < timeShare * 0.75;
  return { kpi, headline, timeShare, behind };
}

export const STATUS_STYLE: Record<Campaign["status"], { label: string; bg: string; fg: string; bd: string; dot: string }> = {
  upcoming:     { label: "Upcoming",     bg: "#EEF4FB", fg: "#3F3F46", bd: "#E3EDF8", dot: "#E8408A" },
  ongoing:      { label: "Ongoing",      bg: "#EEF3EF", fg: "#375340", bd: "#D5E3DA", dot: "#527B60" },
  completed:    { label: "Completed",    bg: "#F1F3F6", fg: "#27272A", bd: "#EAEAEC", dot: "#71717A" },
  discontinued: { label: "Discontinued", bg: "#F5F9FD", fg: "#27272A", bd: "#D3E3F8", dot: "#B9D0EA" },
  discarded:    { label: "Discarded",    bg: "#FDEEEC", fg: "#A3352C", bd: "#F6D3CF", dot: "#D9534A" },
};

const DAY = 86_400_000;
const day = (iso: string) => new Date(iso + "T00:00:00Z").getTime();

export function pace(c: Campaign, spent: number, today = new Date()) {
  const t = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const start = day(c.starts_on), end = day(c.ends_on);
  const length = Math.max(1, Math.round((end - start) / DAY) + 1);
  const elapsed = Math.min(length, Math.max(0, Math.round((Math.min(t, end) - start) / DAY) + 1));
  const daysLeft = Math.max(0, Math.round((end - t) / DAY));
  const pct = c.budget > 0 ? (spent / c.budget) * 100 : 0;
  const runRate = elapsed > 0 ? spent / elapsed : 0;
  // Only a running campaign has a pace to project.
  const projected = c.status === "ongoing" && c.budget > 0 ? ((spent + runRate * daysLeft) / c.budget) * 100 : null;
  return { length, elapsed, daysLeft, pct, runRate, projected };
}

export const money = (n: number) => n >= 1e7 ? `${(n / 1e7).toFixed(2)} cr` : n >= 1e5 ? `${(n / 1e5).toFixed(1)} lakh` : n.toLocaleString("en-US");
/** The day of a timestamp, however the driver hands it over (a string, or a Date). */
export const isoDay = (v: unknown): string | null => (v ? new Date(v as string).toISOString().slice(0, 10) : null);
export const dmy = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "—");
/** Lakh, as the design reads money: 43.3 for BDT 43,30,000. */
export const lakh = (n: number) => (n / 1e5).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** A person's initials, for an avatar. */
export const initials = (name: string | null | undefined) => (name ?? "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
