// =====================================================================
// A request's clearance checklists, track by track.
//
// "Checklist of handover, property recovery, official portals": each
// department's items, ticked by whoever holds that department's step.
// The database decides who may tick and refuses an approval while the
// track has items open (db/009_sow_gaps.sql); this shows it and asks.
// =====================================================================

import { useCallback, useEffect, useState } from "react";
import { CheckSquare, ChevronDown, ListChecks, Square } from "lucide-react";
import { toast } from "sonner";
import { db } from "@/lib/db";
import { fmtDateTime } from "@/lib/dates";

export type ChecklistTrack = {
  track: string;
  state: "open" | "waiting" | "cleared";
  can_tick: boolean;
  items: { id: string; item: string; done: boolean; done_by: string | null; done_by_name: string | null; done_at: string | null; note: string | null }[];
};

const STATE: Record<ChecklistTrack["state"], { word: string; color: string; bg: string }> = {
  open: { word: "With them now", color: "#92500E", bg: "#F2E2D3" },
  waiting: { word: "Not yet", color: "#3F3F46", bg: "#F2F4F7" },
  cleared: { word: "Cleared", color: "#166537", bg: "#E3F5EB" },
};

export function ClearanceChecklist({
  submissionId,
  onlyMine = false,
  onChange,
  style,
  title,
  open,
  onToggle,
}: {
  submissionId: string;
  /** Only the tracks the person looking may tick now (the approvals queue). */
  onlyMine?: boolean;
  onChange?: () => void;
  /** Around the list, when there is one to show. */
  style?: React.CSSProperties;
  /** A heading over the list, shown only when there is a list. */
  title?: string;
  /** Foldable: with onToggle, the heading opens and closes the list, which shows only while `open`. */
  open?: boolean;
  onToggle?: () => void;
}) {
  const [tracks, setTracks] = useState<ChecklistTrack[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // A note per item, sent with its tick ("comments during the approval").
  const [notes, setNotes] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const { data, error } = await db.rpc("checklist_for", { p_submission: submissionId });
    setTracks(error ? [] : ((data as ChecklistTrack[] | null) ?? []));
  }, [submissionId]);

  useEffect(() => { void load(); }, [load]);

  const tick = async (itemId: string, done: boolean) => {
    setBusy(itemId);
    const { error } = await db.rpc("tick_checklist", { p_submission: submissionId, p_item: itemId, p_done: done, p_note: done ? (notes[itemId]?.trim() || null) : null });
    setBusy(null);
    if (error) { toast.error(error.message); return; }
    await load();
    onChange?.();
  };

  const shown = (tracks ?? []).filter((t) => !onlyMine || t.can_tick);
  if (!shown.length) return null;
  const foldable = !!onToggle;
  const showList = !foldable || !!open;
  const all = shown.flatMap((t) => t.items);
  const allDone = all.filter((i) => i.done).length;
  const cleared = shown.filter((t) => t.state === "cleared").length;

  return (
    <div className="flex flex-col gap-3" style={style} data-testid="clearance-checklist" data-open={showList ? "true" : "false"}>
      {title && foldable && (
        // Folded by default, like the request's details: a page of ticks is a lot of scrolling.
        <button type="button" aria-expanded={showList} onClick={onToggle}
          className="flex items-center gap-2 w-full text-left cursor-pointer"
          style={{ border: 0, background: "transparent", padding: 0, fontSize: 14.5, fontWeight: 500, color: "#0F0F12" }}>
          <ListChecks size={13} /> {title}
          <span style={{ fontSize: 12.5, fontWeight: 400, color: "#9A9AA3" }}>
            {allDone} of {all.length} done · {cleared} of {shown.length} {shown.length === 1 ? "track" : "tracks"} cleared
          </span>
          <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12.5, fontWeight: 400, color: "#6B6B76" }}>
            {showList ? "Hide" : "Show"}
            <ChevronDown size={15} strokeWidth={1.8} style={{ transition: "transform .15s", transform: showList ? "rotate(180deg)" : "none" }} />
          </span>
        </button>
      )}
      {title && !foldable && (
        <div className="flex items-center gap-2" style={{ fontSize: 14.5, fontWeight: 500, color: "#0F0F12" }}>
          <ListChecks size={13} /> {title}
        </div>
      )}
      {showList && shown.map((t) => {
        const done = t.items.filter((i) => i.done).length;
        const s = STATE[t.state];
        return (
          <div key={t.track} className="rounded-lg bg-white" style={{ border: "1px solid #EAEAEC", padding: "10px 12px" }}>
            <div className="flex items-center gap-2" style={{ marginBottom: 6 }}>
              <ListChecks size={14} style={{ color: "#3F3F46" }} />
              <span style={{ fontSize: 13, fontWeight: 500, color: "#0F0F12" }}>{t.track}</span>
              <span style={{ fontSize: 11.5, color: "#6B6B76" }}>{done} of {t.items.length} done</span>
              <span className="rounded-full" style={{ marginLeft: "auto", fontSize: 11, padding: "1px 8px", color: s.color, background: s.bg }}>
                {s.word}
              </span>
            </div>
            <div className="flex flex-col">
              {t.items.map((i) => {
                const enabled = t.can_tick && busy !== i.id;
                return (
                  <div key={i.id}>
                  <button
                    type="button"
                    disabled={!enabled}
                    onClick={() => void tick(i.id, !i.done)}
                    className="flex items-start gap-2 text-left"
                    style={{ padding: "5px 2px", background: "none", border: "none", cursor: enabled ? "pointer" : "default" }}
                    title={t.can_tick ? (i.done ? "Untick" : "Tick it once it is done") : undefined}
                  >
                    {i.done
                      ? <CheckSquare size={16} style={{ color: "#1E9B52", flexShrink: 0, marginTop: 1 }} />
                      : <Square size={16} style={{ color: t.can_tick ? "#3F3F46" : "#9A9AA3", flexShrink: 0, marginTop: 1 }} />}
                    <span style={{ fontSize: 13, color: i.done ? "#27272A" : "#0F0F12" }}>
                      {i.item}
                      {i.done && (
                        <span style={{ display: "block", fontSize: 11.5, color: "#6B6B76" }}>
                          {i.done_by_name ?? i.done_by}, {fmtDateTime(i.done_at)}{i.note ? ` — ${i.note}` : ""}
                        </span>
                      )}
                    </span>
                  </button>
                  {t.can_tick && !i.done && (
                    <input
                      aria-label={`Note on ${i.item}`}
                      placeholder="Note (optional), saved when you tick it"
                      value={notes[i.id] ?? ""}
                      onChange={(e) => setNotes((n) => ({ ...n, [i.id]: e.target.value }))}
                      style={{ margin: "0 0 4px 26px", width: "calc(100% - 26px)", padding: "4px 8px", fontSize: 12, border: "1px solid #EAEAEC", borderRadius: 6 }}
                    />
                  )}
                  </div>
                );
              })}
            </div>
            {t.can_tick && done < t.items.length && (
              <div style={{ fontSize: 11.5, color: "#92500E", marginTop: 4 }}>
                Tick each item before you approve this step.
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
