import { useState } from "react";
import { Link2, Plus, Search, X } from "lucide-react";
import { useDraggable } from "@dnd-kit/core";
import { PALETTE } from "./palette";
import type { FieldKind, PaletteItem } from "./types";

/**
 * One field in the library: click it to add it at the end of the form, or
 * drag it to where it should go.
 */
function LibraryItem({ item, accent, onAdd }: { item: PaletteItem; accent?: boolean; onAdd?: (kind: FieldKind) => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `palette-${item.kind}`,
    data: { from: "palette", kind: item.kind, label: item.label },
  });
  const Icon = item.linked ? Link2 : item.Icon;
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      role="button"
      tabIndex={0}
      title={item.hint ? `${item.hint}. Click to add, or drag into place.` : "Click to add, or drag into place"}
      aria-label={`Add ${item.label}`}
      onClick={() => onAdd?.(item.kind as FieldKind)}
      onKeyDown={(e) => { if (e.key === "Enter") onAdd?.(item.kind as FieldKind); }}
      className="lib-i field-card flex items-center"
      style={{ gap: 10, width: "100%", height: 36, padding: "0 8px", borderRadius: 8, cursor: "pointer", fontSize: 13.5, color: "#0F0F12",
               opacity: isDragging ? 0.4 : 1, touchAction: "none", boxSizing: "border-box" }}
    >
      <span style={{ width: 26, height: 26, borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
                     ...(accent || item.linked ? { background: "#EFF3F9", border: "1px solid #E5ECF6", color: "#3F6399" } : { background: "#F3F5F8", border: "1px solid #ECEEF2", color: "#3F3F46" }) }}>
        <Icon size={13} />
      </span>
      <span className="truncate" style={{ flex: 1, minWidth: 0 }}>{item.label}</span>
      {item.slab && <span style={{ fontSize: 11, color: "#3F6399", background: "#EFF3F9", borderRadius: 5, padding: "0 5px", lineHeight: "18px" }}>Slab</span>}
      <span className="lib-plus" style={{ color: "#9A9AA3", display: "flex" }}><Plus size={14} /></span>
    </div>
  );
}

export function FieldPalette({ onAdd }: { onAdd?: (kind: FieldKind) => void }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const sections = PALETTE.map((s) => ({
    ...s,
    items: q ? s.items.filter((i) => i.label.toLowerCase().includes(q) || i.kind.toLowerCase().includes(q) || (i.hint?.toLowerCase().includes(q) ?? false)) : s.items,
  })).filter((s) => s.items.length > 0);

  return (
    <aside aria-label="Field library" className="flex flex-col min-h-0 overflow-hidden"
           style={{ flex: "0 0 248px", width: 248, border: "1px solid #EAEAEC", borderRadius: 14, background: "#FFFFFF", boxShadow: "0 1px 2px rgba(16,16,24,0.04)" }}>
      <div style={{ padding: "10px 10px 4px" }}>
        <label style={{ position: "relative", display: "block" }}>
          <span className="sr-only">Search fields</span>
          <Search size={14} style={{ position: "absolute", left: 10, top: 11, color: "#9A9AA3" }} />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search fields"
                 style={{ height: 36, boxSizing: "border-box", width: "100%", padding: "0 28px 0 31px", border: "1px solid #EAEAEC", borderRadius: 9, background: "#FFFFFF", fontSize: 13, color: "#0F0F12", outline: "none" }} />
          {query && (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear the search"
                    style={{ position: "absolute", right: 8, top: 10, background: "none", border: "none", cursor: "pointer", color: "#9A9AA3", padding: 0, display: "flex" }}>
              <X size={14} />
            </button>
          )}
        </label>
      </div>
      <div className="scroll-thin flex-1 overflow-auto" style={{ padding: "0 8px 10px" }}>
        {sections.map((s) => (
          <div key={s.id} className="flex flex-col">
            <span style={{ fontSize: 12, color: s.accent ? "#3F6399" : "#9A9AA3", padding: "10px 6px 4px" }}>{s.title}</span>
            {s.items.map((item) => <LibraryItem key={item.kind} item={item} accent={s.accent} onAdd={onAdd} />)}
          </div>
        ))}
        {sections.length === 0 && <div style={{ padding: "24px 12px", textAlign: "center", fontSize: 12.5, color: "#9A9AA3" }}>No fields match "{query}"</div>}
      </div>
    </aside>
  );
}
