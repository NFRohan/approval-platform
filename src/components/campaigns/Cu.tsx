// =====================================================================
// The campaign screens in the redesign's ClickUp-like language (design
// v32, its list rows v35): campaigns as rows with an icon, status chip and
// figures, or as board cards with a status pill and a spend bar, and the
// campaign page's task-style header. The look lives in src/redesign.css
// under .cu-cr*, .cu-camp*, .cu-spend*, .cu-pill and .cu-th*.
// =====================================================================

import { useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { CalendarDays, Check, ChevronDown, CircleCheck, FileText, GitBranch, Handshake, Hash, Layers, Megaphone, MoreHorizontal, User, Users, type LucideIcon } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { CuAvatar, CU_BLUE, CU_GREEN, CU_ORANGE, CU_RED } from "@/components/cu";
import { STATUS_STYLE, dmy, lakh, type Achieved, type Campaign, type attainment, type pace } from "@/lib/campaigns";
import { Uat, useOutsideClose } from "@/components/campaigns/Bits";

/** A campaign status's words and colour; a discarded one has no colour and is drawn as an outline. */
export const CU_CS: Record<Campaign["status"], [string, string | null]> = {
  ongoing: ["Live", CU_GREEN], upcoming: ["Upcoming", CU_BLUE], completed: ["Completed", "hsl(220 9% 42%)"],
  discontinued: ["Discontinued", CU_RED], discarded: ["Discarded", null],
};

export function CuCampPill({ s, testid }: { s: Campaign["status"]; testid?: string }) {
  const [label, colour] = CU_CS[s] ?? [s, null];
  return <span data-testid={testid} className={"cu-pill" + (colour ? "" : " cu-pill-out")} style={colour ? { background: colour } : undefined}>{label}</span>;
}

/** Spent of budget in lakh, its share, and a bar: blue, orange from 95%, red past 100%. */
export function CuSpend({ spent, budget, pct, title }: { spent: number; budget: number; pct: number; title?: string }) {
  const w = Math.max(0, Math.min(100, pct || 0));
  const colour = pct >= 100 ? CU_RED : pct >= 95 ? CU_ORANGE : CU_BLUE;
  return (
    <span className="cu-spend" title={title}>
      <span className="cu-spend-top">
        <span>{lakh(spent)}<span className="cu-spend-of"> / {lakh(budget)} lakh</span></span>
        <span className="cu-spend-pct" style={{ color: pct >= 95 ? colour : undefined }}>{Math.round(pct || 0)}%</span>
      </span>
      <span className="cu-spend-bar"><i style={{ width: `${w}%`, background: colour }} /></span>
    </span>
  );
}

/** "04 Mar", with the year only when it is not this one. */
export function cuShortDay(iso: string | null) {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "2-digit" });
}

export type CampWhy = { tone: "red" | "amber"; text: string };
export type CampRow = { c: Campaign; got: Achieved; p: ReturnType<typeof pace>; a: ReturnType<typeof attainment> };

/**
 * Internal or external: an internal NFA is raised by a bKash employee on a
 * form; an external one began as a partner's mail, filed as a ticket, and
 * the campaign carries that partner.
 */
export const campOrigin = (c: Campaign): "internal" | "external" => (c.partner ? "external" : "internal");
export function CuOrigin({ c }: { c: Campaign }) {
  const ext = campOrigin(c) === "external";
  return (
    <span className="cu-tag" data-origin={ext ? "external" : "internal"}
          title={ext ? `External: raised from ${c.partner}'s email` : "Internal: raised by an employee on a form"}
          style={ext ? { background: "#EEF2FF", color: "#3730A3" } : { background: "#F4F4F5", color: "#52525B" }}>
      {ext ? "External" : "Internal"}
    </span>
  );
}

/** A board card's tags: exceptional, its partner and UAT, and (up to two) reasons it needs attention. */
function CuCampMeta({ c, why }: { c: Campaign; why?: CampWhy[] }) {
  return (
    <>
      <CuOrigin c={c} />
      {c.exceptional && <span className="cu-tag" title="Approved on the exceptional route, CXO first">Exceptional</span>}
      {c.partner && <span className="cu-tag" title="A mobile operator's campaign, from its mail"><Handshake size={11} strokeWidth={1.7} />{c.partner}</span>}
      {c.partner && <Uat c={c} />}
      {(why ?? []).slice(0, 2).map((x) => (
        <span key={x.text} className="cu-tag cu-tag-warn" data-tone={x.tone}>{x.text}</span>
      ))}
    </>
  );
}

/** Where the pace takes a running campaign, or how far it got: the bar's tooltip. */
const spendTitle = ({ c, p }: CampRow) =>
  c.status === "ongoing" && p.projected !== null ? `${Math.round(p.pct)}% spent · on pace for ${Math.round(p.projected)}% of budget by ${dmy(c.ends_on)}`
    : c.status === "upcoming" ? `Starts ${dmy(c.starts_on)}` : `${Math.round(p.pct)}% of budget used`;

/** A campaign's colour for the row's icon, status chip and accents (--st in .cu-cr-row); a discarded one is grey. */
export const cuCampColour = (s: Campaign["status"]) => CU_CS[s]?.[1] ?? "#A1A1AA";

/** "05/01": a day and month. */
const dm = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "—");

/**
 * The campaigns as the design's rows (v35, .cu-cr*): an icon in the status
 * colour, the name with Exceptional, audience, team and dates under it, the
 * partner and its UAT and why it needs attention; the modality and status;
 * spent and budget in lakh; and how far it has got: when it starts, the
 * share of budget spent while it runs (Pace), or how it ended (Outcome).
 */
export function CuCampRows({ rows, attn, who, hidden }: { rows: CampRow[]; attn: Map<string, CampWhy[]>; who: (id: string | null) => string; hidden?: boolean }) {
  return (
    <section aria-label="Campaigns" data-testid="campaign-list" className="cu-cr" hidden={hidden}>
      {rows.map((r) => {
        const { c: x, got: g, p } = r;
        const why = attn.get(x.id) ?? [];
        const owner = who(x.requester_id), reviewer = who(x.reviewer_id);
        const notes = !!x.partner || why.length > 0;
        const [k, v] = x.status === "upcoming" ? ["Starts", dm(x.starts_on)]
          : x.status === "ongoing" ? ["Pace", `${Math.round(p.pct)}%`] : ["Outcome", `${Math.round(p.pct)}%`];
        return (
          <article key={x.id} data-campaign={x.name} data-st={x.status} className="cu-cr-row"
                   style={{ ["--st" as string]: cuCampColour(x.status) } as CSSProperties}
                   onClick={(ev) => {
                     // The whole row opens the campaign, except its own links and menu.
                     if ((ev.target as HTMLElement).closest("button,a,[role=menuitem]")) return;
                     ev.currentTarget.querySelector<HTMLAnchorElement>("a.cu-cr-name")?.click();
                   }}>
            <span className="cu-cr-icon"><Megaphone size={19} strokeWidth={1.7} /></span>
            <div className="cu-cr-main">
              <div className="cu-cr-line">
                <Link to="/campaigns/$campaignId" params={{ campaignId: x.id }} className="cu-cr-name">{x.name}</Link>
                <CuOrigin c={x} />
                {x.exceptional && <span className="cu-tag" title="Approved on the exceptional route, CXO first">Exceptional</span>}
              </div>
              <div className="cu-cr-sub">{[x.audience, x.team, `${dmy(x.starts_on)} – ${dmy(x.ends_on)}`].filter(Boolean).join(" · ")}</div>
              {notes && (
                <div className="cu-cr-notes">
                  {x.partner && <span className="cu-tag" title="A mobile operator's campaign, from its mail"><Handshake size={12} strokeWidth={1.7} />{x.partner}</span>}
                  {x.partner && <Uat c={x} />}
                  {why.slice(0, 2).map((w) => <span key={w.text} className="cu-cr-note" data-tone={w.tone}>{w.text}</span>)}
                </div>
              )}
              {/* Not drawn in the design; kept for screen readers and the export's readers. */}
              <span className="sr-only">Requested by {owner} · reviewed by {reviewer}</span>
            </div>
            <div className="cu-cr-chips">
              {x.modality && <span className="cu-cr-chip">{x.modality}</span>}
              <span className="cu-cr-chip cu-cr-status" data-testid="campaign-status"><i />{CU_CS[x.status]?.[0] ?? x.status}</span>
            </div>
            <div className="cu-cr-stat" title={spendTitle(r)}>
              <span className="cu-cr-k">Spent</span>
              <span className="cu-cr-v">{lakh(g.cost)}<small>lakh</small></span>
            </div>
            <div className="cu-cr-stat">
              <span className="cu-cr-k">Budget</span>
              <span className="cu-cr-v">{lakh(x.budget)}<small>lakh</small></span>
            </div>
            <div className="cu-cr-stat" title={x.status === "upcoming" ? `Starts ${dmy(x.starts_on)}` : spendTitle(r)}>
              <span className="cu-cr-k">{k}</span>
              <span className="cu-cr-v">{v}</span>
            </div>
            <div className="cu-cr-acts"><RowActions c={x} /></div>
          </article>
        );
      })}
    </section>
  );
}

export const CAMP_STATUSES = ["all", "ongoing", "upcoming", "completed", "discontinued", "discarded"] as const;
export type CampStatusPick = (typeof CAMP_STATUSES)[number];

/** The "Status ▾" chip: every status with its count; once one is picked it names it. */
export function CuCampStatusChip({ value, onChange, counts }: { value: CampStatusPick; onChange: (s: CampStatusPick) => void; counts: Record<CampStatusPick, number> }) {
  const label = (s: CampStatusPick) => (s === "all" ? "All" : STATUS_STYLE[s].label);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="cu-chip cu-viewchip" aria-label="Status" data-on={value === "all" ? undefined : ""}>
          <CircleCheck size={14} strokeWidth={1.8} />
          {value === "all" ? "Status" : label(value)}
          <ChevronDown size={13} strokeWidth={1.8} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-48">
        {CAMP_STATUSES.map((s) => (
          <DropdownMenuItem key={s} onSelect={() => onChange(s)}>
            <span style={{ flex: 1 }}>{label(s)}</span>
            <span style={{ fontSize: 12, color: "#9A9AA3", fontVariantNumeric: "tabular-nums" }}>{counts[s]}</span>
            <Check size={14} style={{ visibility: value === s ? "visible" : "hidden" }} />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const BOARD_COLS: Campaign["status"][] = ["ongoing", "upcoming", "completed", "discontinued", "discarded"];

export function CuCampBoard({ rows, attn, who, hidden }: { rows: CampRow[]; attn: Map<string, CampWhy[]>; who: (id: string | null) => string; hidden?: boolean }) {
  return (
    <section aria-label="Campaigns" data-testid="campaign-list" className="cu-board cu-camp-board" hidden={hidden}>
      {BOARD_COLS.map((k) => {
        const items = rows.filter((r) => r.c.status === k);
        return (
          <div key={k} className="cu-col">
            <div className="cu-col-head"><CuCampPill s={k} /><span className="cu-col-count">{items.length}</span></div>
            <div className="cu-col-body">
              {items.length === 0 && <div className="cu-col-empty">Nothing here</div>}
              {items.map((r) => {
                const { c: x, got: g, p } = r;
                const nm = who(x.requester_id);
                return (
                  <Link key={x.id} to="/campaigns/$campaignId" params={{ campaignId: x.id }} data-campaign={x.name} className="cu-card">
                    <span className="cu-card-title">{x.name}</span>
                    <span className="flex flex-wrap" style={{ gap: 5 }}>
                      {x.modality && <span className="cu-tag">{x.modality}</span>}
                      <CuCampMeta c={x} why={attn.get(x.id)} />
                    </span>
                    {k !== "upcoming" && k !== "discarded" && <CuSpend spent={g.cost} budget={x.budget} pct={p.pct} title={spendTitle(r)} />}
                    <span className="cu-card-meta">
                      <span className="cu-card-date"><CalendarDays size={13} strokeWidth={1.7} />{cuShortDay(x.starts_on)} – {cuShortDay(x.ends_on)}</span>
                      <span style={{ marginLeft: "auto" }}><CuAvatar name={nm} size={22} title={`Requested by ${nm} · reviewed by ${who(x.reviewer_id)}`} /></span>
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        );
      })}
    </section>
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
        <span role="menu" style={{ position: "absolute", right: 0, top: 40, minWidth: 190, padding: 5, background: "#FFFFFF", border: "1px solid #EAEAEC", borderRadius: 11, boxShadow: "0 12px 32px -8px rgba(16,16,24,0.18)", display: "flex", flexDirection: "column", gap: 1, zIndex: 10 }}>
          <Link role="menuitem" to="/campaigns/$campaignId" params={{ campaignId: c.id }} className="hover:bg-zinc-50" style={menuItem}>Open the campaign</Link>
          {c.submission_id && <Link role="menuitem" to="/status/$submissionId" params={{ submissionId: c.submission_id }} className="hover:bg-zinc-50" style={menuItem}>Open its NFA</Link>}
          {c.request_id && <Link role="menuitem" to="/status/$submissionId" params={{ submissionId: c.request_id }} className="hover:bg-zinc-50" style={menuItem}>{c.partner ? "Open the partner's ticket" : "Open its request"}</Link>}
        </span>
      )}
    </span>
  );
}
const menuItem: React.CSSProperties = { display: "flex", alignItems: "center", height: 34, padding: "0 12px", borderRadius: 7, fontSize: 13, color: "#27272A", textDecoration: "none", whiteSpace: "nowrap" };

/**
 * The campaign page's header, drawn like a task: what it is and its NFA,
 * the page's actions, the name, then its properties two to a row.
 */
export function CuCampHead({ c, nfa, who, actions }: { c: Campaign; nfa: string | null; who: (id: string | null) => string; actions?: ReactNode }) {
  const prop = (Icon: LucideIcon, label: string, value: ReactNode) =>
    value == null || value === false || value === "" ? null : (
      <div className="cu-prop" key={label}>
        <span className="cu-prop-k"><Icon size={15} strokeWidth={1.6} />{label}</span>
        <div className="cu-prop-v">{value}</div>
      </div>
    );
  const person = (id: string | null) => {
    const n = who(id);
    return n === "—" ? null : <span className="inline-flex items-center" style={{ gap: 8 }}><CuAvatar name={n} size={24} />{n}</span>;
  };
  // Where it sits, as a task's location: team, modality, audience.
  const where = [c.team, c.modality, c.partner ? `${c.partner} customers` : c.audience].filter(Boolean).join(" · ");
  return (
    <section className="cu-th" data-testid="campaign-head">
      <div className="cu-th-top">
        <span className="cu-th-chip"><Megaphone size={13} strokeWidth={1.7} />Campaign</span>
        {/* The design leaves the team · type · audience line out of the header
            (the properties below say each); it stays for screen readers. */}
        {where && <span className="sr-only">{where}</span>}
        {nfa && c.submission_id && (
          <Link to="/status/$submissionId" params={{ submissionId: c.submission_id }} className="cu-th-ref" style={{ textDecoration: "none" }}>
            <Hash size={12} strokeWidth={1.8} />NFA {nfa}
          </Link>
        )}
        <span style={{ flex: 1 }} />
        {actions}
      </div>
      <h1 className="cu-th-title" data-testid="campaign-name">{c.name}</h1>
      {(c.exceptional || c.partner) && (
        <div className="flex flex-wrap items-center" style={{ gap: 6, marginTop: -4, marginBottom: 14 }}>
          {c.exceptional && <span className="cu-tag" title="Approved on the exceptional route, CXO first">Exceptional approval</span>}
          {c.partner && <span className="cu-tag"><Handshake size={11} strokeWidth={1.7} />{c.partner}</span>}
          {c.partner && <Uat c={c} />}
        </div>
      )}
      <div className="cu-props">
        {prop(CircleCheck, "Status", <CuCampPill s={c.status} testid="campaign-status" />)}
        {prop(User, "Requested by", person(c.requester_id))}
        {prop(CalendarDays, "Dates", <span>{dmy(c.starts_on)} – {dmy(c.ends_on)}</span>)}
        {prop(User, "Reviewed by", person(c.reviewer_id))}
        {prop(Layers, "Type", c.modality)}
        {prop(Users, "Audience", c.partner ? `${c.partner} customers` : c.audience)}
        {prop(GitBranch, "Raising team", c.team)}
        {prop(FileText, "Product", c.product)}
      </div>
    </section>
  );
}
