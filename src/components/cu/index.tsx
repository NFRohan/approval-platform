// =====================================================================
// The redesign's shared pieces (design v32, "ClickUp-like"): coloured
// initials for people, a priority flag, the List/Board view switch, and the
// status colours every badge and dot uses. Their look lives in
// src/redesign.css under the .cu-* classes.
// =====================================================================

import { useEffect, useState } from "react";
import { Check, ChevronDown, LayoutGrid, TextAlignJustify } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

/**
 * The status colours: blue in motion, green done, amber waiting on someone,
 * red stopped. Between master's muted tones and the design's bright ones, so
 * a status reads at a glance without shouting (7 Dec 2026).
 */
export const CU_BLUE = "#5B6FB8";
export const CU_GREEN = "#2F8A57";
export const CU_ORANGE = "#D9822B";
export const CU_RED = "#D33C34";
/** On hold: the amber, a shade deeper. */
export const CU_AMBER_DEEP = "#B86A1E";

const CU_AV = ["#A38A97", "#3C5946", "#A67859", "#6C5461", "#6B6B76", "#4A6F56"];

/** Up to two initials; "Rahman, Mitu" style names drop what follows the comma. */
export function cuInitials(name: string | null | undefined): string {
  return String(name || "?").replace(/,.*$/, "").split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase() || "?";
}

/** A person's colour, the same everywhere they appear. */
export function cuAvColor(key: string | null | undefined): string {
  let h = 0;
  for (const c of String(key || "")) h = (h * 31 + c.charCodeAt(0)) | 0;
  return CU_AV[Math.abs(h) % CU_AV.length];
}

const CU_STATE: Record<string, [string, string]> = {
  completed: [CU_GREEN, "Approved"], approved: [CU_GREEN, "Approved"], rejected: [CU_RED, "Rejected"],
  pending: [CU_BLUE, "Waiting"], clarification: [CU_ORANGE, "Clarification"], on_hold: [CU_ORANGE, "On hold"],
};

/** Coloured initials, with a small dot for where the person stands (approved, waiting…). */
export function CuAvatar({ name, size = 28, state, title }: { name: string | null | undefined; size?: number; state?: string | null; title?: string }) {
  const s = state ? CU_STATE[state] : null;
  return (
    <span className="cu-av" title={title ?? name ?? undefined}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38), background: cuAvColor(name) }}>
      {cuInitials(name)}
      {s && <i className="cu-av-dot" style={{ background: s[0] }} aria-label={s[1]} />}
    </span>
  );
}

/** A request's priority as a flag: red urgent, brown high, blue normal, grey low. */
export function CuFlag({ p }: { p: string | null | undefined }) {
  const c = p === "urgent" ? CU_RED : p === "high" ? "#956C50" : p === "low" ? "#A1A1AA" : CU_BLUE;
  return (
    <span className="inline-flex items-center" style={{ gap: 7 }}>
      <svg width={15} height={15} viewBox="0 0 24 24" fill={c} stroke={c} strokeWidth={1.8} strokeLinejoin="round" aria-hidden>
        <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
        <path d="M4 22v-7" fill="none" />
      </svg>
      {(p || "normal").replace(/^./, (x) => x.toUpperCase())}
    </span>
  );
}

export type CuView = "list" | "board";

/**
 * The List/Board choice for one list, remembered in this browser under
 * `storeKey` and shared by everything on the page that reads the same key.
 */
export function useCuView(storeKey: string): [CuView, (v: CuView) => void] {
  const read = (): CuView => { try { return localStorage.getItem(storeKey) === "board" ? "board" : "list"; } catch { return "list"; } };
  const [v, setV] = useState<CuView>("list");
  useEffect(() => {
    setV(read());
    const h = (ev: Event) => { const d = (ev as CustomEvent<{ k: string; v: CuView }>).detail; if (d?.k === storeKey) setV(d.v); };
    window.addEventListener("cu-view", h);
    return () => window.removeEventListener("cu-view", h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeKey]);
  const pick = (x: CuView) => {
    setV(x);
    try { localStorage.setItem(storeKey, x); } catch { /* private mode: this page only */ }
    window.dispatchEvent(new CustomEvent("cu-view", { detail: { k: storeKey, v: x } }));
  };
  return [v, pick];
}

/** The "List ▾ / Board" chip. Controlled (value/onChange) or remembered (storeKey). */
export function CuViewChip({ value, onChange, storeKey }: { value?: CuView; onChange?: (v: CuView) => void; storeKey?: string }) {
  const [stored, pick] = useCuView(storeKey ?? "cu-view-unused");
  const v = storeKey ? stored : value ?? "list";
  const set = (x: CuView) => (storeKey ? pick(x) : onChange?.(x));
  const Ic = v === "board" ? LayoutGrid : TextAlignJustify;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="cu-chip cu-viewchip" aria-label="View">
          <Ic size={14} strokeWidth={1.8} />
          {v === "board" ? "Board" : "List"}
          <ChevronDown size={13} strokeWidth={1.8} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        {([["list", "List", TextAlignJustify], ["board", "Board", LayoutGrid]] as const).map(([id, label, I]) => (
          <DropdownMenuItem key={id} onSelect={() => set(id)}>
            <I size={14} />
            <span style={{ flex: 1 }}>{label}</span>
            {v === id && <Check size={14} />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const CU_STATUS: Record<string, [string, string | null]> = {
  submitted: ["Submitted", CU_BLUE], pending: ["Pending", CU_BLUE], awaiting_action: ["Awaiting you", CU_BLUE],
  approved: ["Approved", CU_GREEN], clarification: ["Clarification", CU_ORANGE], returned: ["Returned", CU_ORANGE],
  in_progress: ["In progress", CU_BLUE], on_hold: ["On hold", CU_ORANGE], completed: ["Completed", CU_GREEN],
  rejected: ["Rejected", CU_RED], cancelled: ["Cancelled", null], draft: ["Draft", null],
};

/**
 * A status as the redesign draws it: a solid, capitalised pill in the
 * status colour with a ring for a dot; a status with no colour (draft,
 * cancelled) is an outline with a dashed ring. `label` overrides the words.
 */
// In master's palette (option A): a tinted pill with coloured text and a dot,
// as StatusBadge on master draws it — not the design's solid fill.
const CU_TINT: Record<string, { bg: string; fg: string }> = {
  [CU_BLUE]: { bg: "#ECEFFA", fg: "#3B4E92" },
  [CU_GREEN]: { bg: "#E5F4EB", fg: "#1D6B41" },
  [CU_ORANGE]: { bg: "#FCEFE0", fg: "#9A5410" },
  [CU_RED]: { bg: "#FDECEA", fg: "#B32820" },
  [CU_AMBER_DEEP]: { bg: "#FCEFE0", fg: "#9A5410" },
};

/** A status colour as master tints it: a light background and the colour's text shade. */
export function cuTint(colour: string | null | undefined): { background: string; color: string } {
  const t = colour ? CU_TINT[colour] : null;
  return t ? { background: t.bg, color: t.fg } : { background: "#F2F4F7", color: "#3F3F46" };
}

export function CuStatus({ status, label }: { status: string; label?: string }) {
  const m = CU_STATUS[status] ?? [label ?? String(status), null];
  const t = m[1] ? CU_TINT[m[1]] : null;
  return (
    <span className="cu-status" data-status={status}
      style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 24, padding: "0 9px", borderRadius: 6, fontSize: 12.5, fontWeight: 500,
               whiteSpace: "nowrap", background: t?.bg ?? "#F2F4F7", color: t?.fg ?? "#3F3F46" }}>
      <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: "50%", background: m[1] ?? "#9A9AA3", flexShrink: 0 }} />
      {label ?? m[0]}
    </span>
  );
}

/**
 * Open a request as a task panel over the current page (CuTaskHost, in the
 * app shell, listens for this). With the panel switched off — the browser
 * walks set localStorage "cu-no-taskmodal" to "1" — the host navigates to
 * the request's page instead.
 */
export function openTask(submissionId: string) {
  window.dispatchEvent(new CustomEvent("cu-open-task", { detail: submissionId }));
}

/** Tell the shell a task panel changed something, so the page under it reloads its data. */
export function taskDone() {
  window.dispatchEvent(new Event("cu-task-done"));
}
