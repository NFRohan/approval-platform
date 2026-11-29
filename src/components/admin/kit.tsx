// Shared pieces for the portal's screens, in the design's idiom
// (docs/design): cool slate on a blue-grey page, white cards with a
// hairline and a soft shadow, two weights (400 and 500), a slate-navy
// primary action and indigo for accents.

import type { CSSProperties, ReactNode } from "react";
import { ShieldAlert } from "lucide-react";

export const inputStyle: CSSProperties = {
  width: "100%",
  padding: "8px 11px",
  fontSize: 13.5,
  border: "1px solid #E3E8EF",
  borderRadius: 8,
  background: "#fff",
  color: "#1B2230",
  boxSizing: "border-box",
  fontFamily: "inherit",
};

export function Page({ title, intro, children, wide, full }: { title: string; intro?: ReactNode; children: ReactNode; wide?: boolean; full?: boolean }) {
  return (
    <div className={full || wide ? "mx-auto max-w-[1480px]" : "max-w-3xl mx-auto"} style={{ padding: "18px 28px 40px" }}>
      <div style={{ padding: "4px 2px 6px", marginBottom: 14 }}>
        <h1 style={{ fontSize: 15, fontWeight: 500, letterSpacing: "-0.01em", color: "#1B2230", margin: 0 }}>{title}</h1>
        {intro && <p style={{ marginTop: 3, fontSize: 13.5, color: "#5D6878", lineHeight: 1.55, maxWidth: 760 }}>{intro}</p>}
      </div>
      {children}
    </div>
  );
}

/** A card's frame, as the design draws it. */
export const CARD: CSSProperties = { border: "1px solid #E3E8EF", borderRadius: 14, background: "#FFFFFF", boxShadow: "0 1px 2px rgba(30,45,70,0.04)" };

export function Card({ title, aside, children, style }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; style?: CSSProperties }) {
  return (
    <section className="bg-white mb-4" style={{ ...CARD, overflow: "hidden", ...style }}>
      {(title || aside) && (
        <div className="flex items-center justify-between gap-3" style={{ padding: "14px 18px", borderBottom: "1px solid #EDF1F5" }}>
          {title && <h2 style={{ fontSize: 14.5, fontWeight: 500, color: "#1B2230", margin: 0 }}>{title}</h2>}
          {aside}
        </div>
      )}
      <div style={{ padding: "16px 18px" }}>{children}</div>
    </section>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span style={{ fontSize: 13, fontWeight: 500, color: "#1B2230" }}>{label}</span>
      {children}
      {hint && <span style={{ fontSize: 11.5, color: "#5D6878" }}>{hint}</span>}
    </label>
  );
}

type Tone = "brand" | "plain" | "danger" | "good";

/** The primary action's fill: slate-navy, as the design draws it. */
export const PRIMARY = "linear-gradient(180deg, #45577A 0%, #344462 100%)";

export function Button({
  children, onClick, tone = "plain", busy, disabled, type = "button", small, title, name,
}: {
  children: ReactNode; onClick?: () => void; tone?: Tone; busy?: boolean; disabled?: boolean;
  type?: "button" | "submit"; small?: boolean; title?: string; name?: string;
}) {
  const palette: Record<Tone, CSSProperties> = {
    brand:  { background: PRIMARY, color: "#fff", border: "1px solid transparent" },
    plain:  { background: "#fff", color: "#344050", border: "1px solid #E3E8EF" },
    danger: { background: "#fff", color: "#B4372D", border: "1px solid #E3E8EF" },
    good:   { background: "#fff", color: "#1F6B47", border: "1px solid #E3E8EF" },
  };
  const off = disabled || busy;
  return (
    <button
      type={type}
      name={name}
      title={title}
      onClick={onClick}
      disabled={off}
      className="inline-flex items-center justify-center gap-1.5"
      style={{
        ...palette[tone],
        borderRadius: small ? 7 : 8,
        height: small ? 28 : 34,
        padding: small ? "0 10px" : "0 14px",
        fontSize: small ? 12.5 : 13.5,
        fontWeight: 500,
        cursor: off ? "not-allowed" : "pointer",
        opacity: off ? 0.55 : 1,
        whiteSpace: "nowrap",
      }}
    >
      {busy ? "Working…" : children}
    </button>
  );
}

// Status colours, as the design's pills: a tinted ground, its own ink, a dot.
export const PILL: Record<string, { bg: string; fg: string; bd: string; dot: string }> = {
  green:  { bg: "#EAF6EF", fg: "#1F6B47", bd: "#CDEBDB", dot: "#2F9E6B" },
  amber:  { bg: "#FDF4E3", fg: "#8A5300", bd: "#F3DFB5", dot: "#D99A2B" },
  red:    { bg: "#FCEDEB", fg: "#B4372D", bd: "#F3CFCA", dot: "#D2553F" },
  zinc:   { bg: "#F0F3F7", fg: "#4A5668", bd: "#E3E8EF", dot: "#8A94A3" },
  brand:  { bg: "#EEF1FD", fg: "#3A4FC0", bd: "#D3DAF7", dot: "#4F6BED" },
};

export function Pill({ children, tone = "zinc", title, dot }: { children: ReactNode; tone?: keyof typeof PILL; title?: string; dot?: boolean }) {
  const c = PILL[tone];
  return (
    <span
      title={title}
      className="inline-flex items-center"
      style={{ gap: 6, height: 22, padding: "0 8px", borderRadius: 6, fontSize: 12.5, fontWeight: 400, background: c.bg, color: c.fg, whiteSpace: "nowrap" }}
    >
      {dot && <span style={{ width: 6, height: 6, borderRadius: "50%", background: c.dot, flexShrink: 0 }} />}
      {children}
    </span>
  );
}

export function Notice({ children, tone = "amber" }: { children: ReactNode; tone?: "amber" | "red" | "zinc" | "green" }) {
  const c = PILL[tone];
  return (
    <div role="status" className="mb-4" style={{ padding: "11px 14px", borderRadius: 10, fontSize: 13.5, background: c.bg, color: c.fg, border: `1px solid ${c.bd}`, lineHeight: 1.5 }}>
      {children}
    </div>
  );
}

/** Shown in place of a screen the acting person has no permission for. The database refuses regardless. */
export function NoPermission({ need }: { need: string }) {
  return (
    <div className="rounded-xl text-center" style={{ padding: "48px 24px", border: "1px dashed #E3E8EF", color: "#5D6878", fontSize: 13.5 }}>
      <ShieldAlert size={22} style={{ margin: "0 auto 10px", color: "#8A94A3" }} />
      This needs the <strong>{need}</strong> permission, which your roles do not grant.
    </div>
  );
}

/** Shown once: a password the server generated and does not keep. */
export function OneTimeSecret({ label, value, onDone, note }: { label: string; value: string; onDone: () => void; note?: string }) {
  return (
    <div className="rounded-lg mb-4" style={{ padding: "14px 16px", background: "#F0FDF4", border: "1px solid #BBF7D0" }}>
      <div style={{ fontSize: 13, color: "#14532D", marginBottom: 8 }}>{label}</div>
      <div className="flex items-center gap-2 flex-wrap">
        <code data-testid="one-time-secret" style={{ fontSize: 15, wordBreak: "break-all", padding: "6px 10px", background: "#fff", border: "1px solid #BBF7D0", borderRadius: 6, letterSpacing: "0.03em" }}>
          {value}
        </code>
        <Button small onClick={() => void navigator.clipboard?.writeText(value)}>Copy</Button>
        <Button small onClick={onDone}>Done</Button>
      </div>
      <div style={{ fontSize: 11.5, color: "#166534", marginTop: 8 }}>
        {note ?? "It is not stored and cannot be shown again. It must be changed at first sign-in."}
      </div>
    </div>
  );
}

export const PERMISSION_LABELS: Record<string, string> = {
  "forms.build": "Design workflows",
  "forms.settings": "Change task settings",
  "users.manage": "Manage accounts",
  "users.approve": "Approve accounts",
  "roles.manage": "Manage roles",
  "roles.approve": "Approve roles",
  "org.manage": "Org chart and HR data",
  "audit.view": "Read audit trails",
  "reports.view": "Reports and analytics",
  "reports.manage": "Manage report templates",
  "notifications.manage": "Email templates and log",
  "integrations.manage": "API keys and webhooks",
  "records.manage": "Retention and archive",
};

export function fmtWhen(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
