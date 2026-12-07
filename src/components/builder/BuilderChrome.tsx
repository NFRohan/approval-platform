import type { ReactNode } from "react";
import { type Step } from "./StepProgress";
import { AccessBanner, useBuilderAccess } from "./access";

const PRIMARY = "linear-gradient(180deg, #E8408A 0%, #E2136E 100%)";
const STEPS: { n: Step; label: string }[] = [
  { n: 1, label: "Fields" },
  { n: 2, label: "Approvers" },
  { n: 3, label: "Notifications" },
  { n: 4, label: "Review" },
];

type Props = {
  /** The form on screen, so the banner says what this person may do with it. */
  formId?: string | null;
  step: Step;
  formName: string;
  onFormNameChange?: (v: string) => void;
  onFormNameBlur?: () => void;
  /** When it was last saved; null for a new form not saved yet. */
  savedAgo?: string | null;
  leftActions?: ReactNode;
  rightActions: ReactNode;
  children: ReactNode;
};

/**
 * The Form Builder's frame, as the design lays it out inside the app: one
 * card with the form's name and state, the four steps, and the step's
 * actions; under it the step's own columns, each a card.
 */
export function BuilderChrome({
  step,
  formName,
  onFormNameChange,
  onFormNameBlur,
  savedAgo = "just now",
  leftActions,
  rightActions,
  children,
  formId,
}: Props) {
  const access = useBuilderAccess(formId);
  return (
    <div className="h-full flex flex-col overflow-hidden" style={{ background: "#F6F8FB" }}>
      <AccessBanner access={access} />
      <div style={{ padding: "16px 24px 0" }} className="shrink-0">
        <div className="flex flex-wrap items-center" data-testid="builder-head"
             style={{ gap: "10px 14px", padding: "10px 12px", border: "1px solid #EAEAEC", borderRadius: 14, background: "#FFFFFF", boxShadow: "0 1px 2px rgba(16,16,24,0.04)" }}>
          <div className="flex items-center min-w-0" style={{ gap: 10, flex: "1 1 220px" }}>
            <label className="min-w-0">
              <span className="sr-only">Form name</span>
              <input
                value={formName}
                onChange={(e) => onFormNameChange?.(e.target.value)}
                onBlur={(e) => { e.currentTarget.style.borderColor = "transparent"; onFormNameBlur?.(); }}
                readOnly={!onFormNameChange}
                aria-label="Form name"
                style={{ height: 34, boxSizing: "border-box", width: 260, maxWidth: "100%", padding: "0 8px", border: "1px solid transparent", borderRadius: 8,
                         background: "transparent", fontSize: 15, fontWeight: 500, color: "#0F0F12", outline: "none" }}
                onFocus={(e) => { if (onFormNameChange) e.currentTarget.style.borderColor = "#EAEAEC"; }}
              />
            </label>
            <span style={{ fontSize: 12, color: "#3F3F46", background: "#F1F3F6", borderRadius: 6, padding: "0 7px", lineHeight: "20px" }}>Draft</span>
            <span style={{ fontSize: 12, color: savedAgo === null ? "#74543F" : "#9A9AA3", whiteSpace: "nowrap" }}>{savedAgo === null ? "Not saved yet" : `Saved ${savedAgo}`}</span>
          </div>
          <nav aria-label="Steps" className="flex items-center" style={{ gap: 4, padding: 4, background: "#F3F5F8", borderRadius: 11 }}>
            {STEPS.map((s) => {
              const on = s.n === step, done = s.n < step;
              return (
                <span key={s.n} aria-current={on ? "step" : undefined}
                      style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 32, padding: "0 12px 0 6px", borderRadius: 8, fontSize: 13,
                               ...(on ? { background: "#FFFFFF", color: "#0F0F12", fontWeight: 500, boxShadow: "0 1px 2px rgba(16,16,24,0.08)" } : { color: "#6B6B76" }) }}>
                  <span style={{ width: 20, height: 20, borderRadius: 6, fontSize: 11.5, display: "inline-flex", alignItems: "center", justifyContent: "center",
                                 ...(on ? { background: PRIMARY, color: "#FFFFFF" } : done ? { background: "#EEF3EF", color: "#375340" } : { background: "#FFFFFF", color: "#9A9AA3", border: "1px solid #EAEAEC" }) }}>
                    {done ? "✓" : s.n}
                  </span>
                  {s.label}
                </span>
              );
            })}
          </nav>
          <div className="flex items-center flex-wrap" style={{ gap: 6, flex: "1 1 220px", justifyContent: "flex-end" }}>
            {leftActions}
            {rightActions}
          </div>
        </div>
      </div>

      {/* The step's columns */}
      <div className="flex-1 flex" style={{ minHeight: 0, padding: 16, paddingLeft: 24, paddingRight: 24, gap: 16 }}>
        {children}
      </div>
    </div>
  );
}

export function PrimaryButton({ children, onClick, disabled }: { children: ReactNode; onClick?: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 34, padding: "0 16px", border: 0, background: PRIMARY, borderRadius: 9,
               fontSize: 13, fontWeight: 500, color: "#FFFFFF", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.12)",
               cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.6 : 1, whiteSpace: "nowrap" }}
    >
      {children}
    </button>
  );
}

export function SecondaryButton({ children, onClick }: { children: ReactNode; onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 34, padding: "0 12px", border: "1px solid #EAEAEC", background: "#FFFFFF",
               borderRadius: 9, fontSize: 13, color: "#27272A", cursor: "pointer", whiteSpace: "nowrap" }}
    >
      {children}
    </button>
  );
}

/** A column of a builder step, drawn as a card. */
export function BuilderColumn({ children, width, label, style }: { children: ReactNode; width?: number; label: string; style?: React.CSSProperties }) {
  return (
    <aside aria-label={label} className="flex flex-col min-h-0 overflow-hidden"
           style={{ ...(width ? { flex: `0 0 ${width}px`, width } : { flex: "1 1 auto", minWidth: 0 }), border: "1px solid #EAEAEC", borderRadius: 14, background: "#FFFFFF", boxShadow: "0 1px 2px rgba(16,16,24,0.04)", ...style }}>
      {children}
    </aside>
  );
}
