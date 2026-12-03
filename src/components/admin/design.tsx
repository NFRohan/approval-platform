// The new design's controls, shared by the administration pages.
import { PRIMARY } from "@/components/admin/kit";
import { CARD16 } from "@/components/campaigns/Bits";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

// The design's controls.
export const btn: React.CSSProperties = { display: "inline-flex", alignItems: "center", gap: 7, height: 36, padding: "0 14px", border: "1px solid #E3E8EF", background: "#FFFFFF", borderRadius: 9, fontSize: 13.5, color: "#344050", cursor: "pointer" };
export const btnDark: React.CSSProperties = { ...btn, border: 0, background: PRIMARY, color: "#FFFFFF", fontWeight: 500, padding: "0 16px", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.12)" };
export const field: React.CSSProperties = { height: 38, boxSizing: "border-box", width: "100%", padding: "0 12px", border: "1px solid #E3E8EF", borderRadius: 9, background: "#FFFFFF", fontSize: 13.5, color: "#0F0F12" };
export const dashed: React.CSSProperties = { height: 24, padding: "0 8px", border: "1px dashed #CBD3DE", background: "transparent", borderRadius: 6, fontSize: 12, color: "#5D6878", cursor: "pointer" };

const TONES = {
  green: ["#EAF6EF", "#1F6B47"], blue: ["#EEF5FD", "#2C4F7C"], indigo: ["#EFF3F9", "#3F6399"], zinc: ["#F1F3F6", "#3F3F46"],
  amber: ["#FFF5E5", "#8A5300"], red: ["#FDEEEC", "#A3352C"],
} as const;
export function Tag({ children, tone = "zinc", title }: { children: React.ReactNode; tone?: keyof typeof TONES; title?: string }) {
  return <span title={title} style={{ fontSize: 12, borderRadius: 6, padding: "0 8px", lineHeight: "24px", whiteSpace: "nowrap", background: TONES[tone][0], color: TONES[tone][1] }}>{children}</span>;
}

/** A dialog in the design's frame: title and a line under it, the body, then the buttons. */
export function Modal({ open, onClose, title, sub, children, foot, width = 520 }: {
  open: boolean; onClose: () => void; title: string; sub?: string; children: React.ReactNode; foot: React.ReactNode; width?: number;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="p-0 gap-0 overflow-hidden" style={{ maxWidth: width, borderRadius: 16, border: 0, boxShadow: "0 24px 60px -12px rgba(16,16,24,0.35)", maxHeight: "calc(100vh - 32px)", overflowY: "auto" }}>
        <div className="flex flex-col" style={{ gap: 2, padding: "16px 20px", borderBottom: "1px solid #EEF0F4" }}>
          <DialogTitle style={{ margin: 0, fontSize: 15, fontWeight: 500, color: "#1B2230" }}>{title}</DialogTitle>
          {sub && <span style={{ fontSize: 12.5, color: "#6B6B76" }}>{sub}</span>}
        </div>
        <div className="flex flex-col" style={{ padding: "18px 20px", gap: 14 }}>{children}</div>
        <div className="flex justify-end" style={{ gap: 8, padding: "14px 20px", borderTop: "1px solid #EEF0F4", background: "#F7F8FA" }}>{foot}</div>
      </DialogContent>
    </Dialog>
  );
}

export function TabBar<T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: string; count: number }[]; value: T; onChange: (t: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex" style={{ maxWidth: "100%", gap: 2, padding: 4, ...CARD16, borderRadius: 12, overflowX: "auto" }}>
      {tabs.map((t) => {
        const sel = t.id === value;
        return (
          <button key={t.id} type="button" role="tab" aria-selected={sel} onClick={() => onChange(t.id)}
                  style={{ display: "inline-flex", alignItems: "center", gap: 7, height: 34, padding: "0 14px", border: 0, borderRadius: 9, fontSize: 14, whiteSpace: "nowrap", cursor: "pointer",
                           background: sel ? PRIMARY : "transparent", color: sel ? "#FFFFFF" : "#27272A", fontWeight: sel ? 500 : 400 }}>
            {t.label}{Number.isFinite(t.count) && <span style={{ fontWeight: 400, fontSize: 12.5, fontVariantNumeric: "tabular-nums", color: sel ? "#D9D9DE" : "#9A9AA3" }}>{t.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

