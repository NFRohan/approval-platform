// Pieces the campaign screens share, in the new design's look.
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { STATUS_STYLE, dmy, isoDay, type Campaign } from "@/lib/campaigns";

export const CARD16: CSSProperties = { border: "1px solid #EAEAEC", borderRadius: 16, background: "#FFFFFF", boxShadow: "0 1px 2px rgba(16,16,24,0.04)" };

/** Spent against budget: one hue to 95%, amber past it, red past 100%. */
export function Bar({ pct, height = 5, budget = true, color }: { pct: number; height?: number; budget?: boolean; color?: string }) {
  // Spending turns amber at 95% and red past 100%; progress towards a
  // target is good news and stays one colour.
  const fill = color ?? (!budget ? "#71717A" : pct >= 100 ? "#D9534A" : pct >= 95 ? "#E38E39" : "#71717A");
  return (
    <span style={{ display: "block", flex: 1, height, borderRadius: height, background: "#F1F3F6", overflow: "hidden" }}>
      <span style={{ display: "block", width: `${Math.max(0, Math.min(100, pct))}%`, height: "100%", borderRadius: height, background: fill }} />
    </span>
  );
}

/** A figure in a card: its label, the number (with a unit either side), and a line or bar under it. */
export function Stat({ label, value, pre, post, sub, tone, children, testid }: {
  label: ReactNode; value: ReactNode; pre?: string; post?: string; sub?: ReactNode; tone?: string; children?: ReactNode; testid?: string;
}) {
  return (
    <div style={{ ...CARD16, padding: 18, display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }} data-testid={testid}>
      <span style={{ fontSize: 12.5, color: "#6B6B76" }}>{label}</span>
      <span style={{ display: "flex", alignItems: "baseline", fontSize: 26, lineHeight: 1.1, fontWeight: 500, letterSpacing: "-0.02em", color: tone ?? "#0F0F12", fontVariantNumeric: "tabular-nums" }}>
        {pre && <span style={{ fontSize: 13, color: "#6B6B76", fontWeight: 400, letterSpacing: 0, marginRight: 4 }}>{pre}</span>}
        {value}
        {post && <span style={{ fontSize: 13, color: "#6B6B76", fontWeight: 400, letterSpacing: 0, marginLeft: 4 }}>{post}</span>}
      </span>
      {sub && <span style={{ fontSize: 12.5, color: "#9A9AA3" }}>{sub}</span>}
      {children}
    </div>
  );
}

/** A bar with its percentage beside it. */
export function BarPct({ pct, color }: { pct: number; color?: string }) {
  return (
    <div className="flex items-center" style={{ gap: 10 }}>
      <Bar pct={pct} color={color} />
      <span style={{ fontSize: 12.5, color: "#3F3F46", fontVariantNumeric: "tabular-nums" }}>{Math.round(pct)}%</span>
    </div>
  );
}

export function StatusPill({ status, small }: { status: Campaign["status"]; small?: boolean }) {
  const s = STATUS_STYLE[status];
  return (
    <span data-testid="campaign-status" style={{ display: "inline-flex", alignItems: "center", gap: 6, height: small ? 22 : 24, padding: "0 9px", borderRadius: 6, fontSize: 12, whiteSpace: "nowrap", background: s.bg, color: s.fg }}>
      <span style={{ width: 6, height: 6, borderRadius: "50%", background: s.dot }} />{s.label}
    </span>
  );
}

export function Chip({ children, tone = "zinc", title }: { children: ReactNode; tone?: "amber" | "red" | "zinc" | "pink" | "indigo" | "green" | "blue"; title?: string }) {
  const t = {
    amber: ["#F6EBDF", "#844506"], red: ["#FDEEEC", "#A3352C"], zinc: ["#F3F5F8", "#3F3F46"],
    pink: ["#EEF4FB", "#3F3F46"], indigo: ["#EEF4FB", "#0F0F12"], green: ["#E7F6EC", "#1F6B3F"], blue: ["#E3EDF8", "#242427"],
  }[tone];
  return (
    <span title={title} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: t[1], background: t[0], borderRadius: 6, padding: "0 8px", lineHeight: "22px", whiteSpace: "nowrap" }}>{children}</span>
  );
}

/** Budget spent, as a ring. */
export function Ring({ pct, color, warn }: { pct: number; color: string; warn?: boolean }) {
  const C = 163.36;
  const p = Math.max(0, Math.min(100, pct));
  return (
    <span style={{ position: "relative", width: 64, height: 64, flexShrink: 0 }}>
      <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true" style={{ display: "block", transform: "rotate(-90deg)" }}>
        <circle cx="32" cy="32" r="26" fill="none" stroke="#F1F3F6" strokeWidth="7" />
        <circle cx="32" cy="32" r="26" fill="none" stroke={color} strokeWidth="7" strokeLinecap={p > 0 ? "round" : "butt"} strokeDasharray={`${((C * p) / 100).toFixed(1)} ${C}`} />
      </svg>
      <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 500, fontVariantNumeric: "tabular-nums", color: warn ? "#B4372D" : "#0F0F12" }}>
        {Math.round(pct)}%
      </span>
    </span>
  );
}

export function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  const ini = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
  return (
    <span title={name} style={{ width: size, height: size, borderRadius: "50%", background: "#F1F3F6", color: "#27272A", fontSize: size < 24 ? 9.5 : 10.5, fontWeight: 500, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{ini || "?"}</span>
  );
}

/** A card with a title row, as the design draws its sections. */
export function Section({ title, aside, children, testid, style, pad = true, hidden }: { title: ReactNode; aside?: ReactNode; children: ReactNode; testid?: string; style?: CSSProperties; pad?: boolean; hidden?: boolean }) {
  return (
    <section style={{ ...CARD16, overflow: "hidden", minWidth: 0, ...style }} data-testid={testid} hidden={hidden}>
      <div className="flex flex-wrap items-center justify-between" style={{ gap: 10, padding: "16px 20px 0" }}>
        <h2 style={{ margin: 0, fontSize: 14.5, fontWeight: 500, color: "#0F0F12" }}>{title}</h2>
        {aside}
      </div>
      {pad ? <div style={{ padding: "14px 20px 20px" }}>{children}</div> : children}
    </section>
  );
}

/** A partner's campaign's UAT, as mailed back onto its ticket. */
export function Uat({ c }: { c: Campaign }) {
  if (c.uat_result === "passed") return <span className="inline-flex items-center gap-1" style={{ fontSize: 12, color: "#1F6B3F" }}><CheckCircle2 size={12} /> UAT passed {dmy(isoDay(c.uat_at))}</span>;
  if (c.uat_result === "failed") return <span className="inline-flex items-center gap-1" style={{ fontSize: 12, color: "#B4372D" }}><XCircle size={12} /> UAT failed {dmy(isoDay(c.uat_at))}</span>;
  return <span style={{ fontSize: 12, color: "#9A9AA3" }}>UAT awaited</span>;
}

/** Closes a popover when a click lands outside the element it belongs to. */
export function useOutsideClose(open: boolean, close: () => void) {
  const ref = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open, close]);
  return ref;
}
