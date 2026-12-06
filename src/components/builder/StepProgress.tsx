import { Check } from "lucide-react";

export type Step = 1 | 2 | 3 | 4;

const STEPS: { n: Step; label: string }[] = [
  { n: 1, label: "Fields" },
  { n: 2, label: "Approvers" },
  { n: 3, label: "Notifications" },
  { n: 4, label: "Review" },
];

export function StepProgress({ current }: { current: Step }) {
  return (
    <div className="flex items-center justify-center gap-3" style={{ padding: "10px 20px" }}>
      {STEPS.map((s, i) => {
        const isDone = s.n < current;
        const isCurrent = s.n === current;
        return (
          <div key={s.n} className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <span
                className="inline-flex items-center justify-center rounded-full font-medium"
                style={{
                  width: 22,
                  height: 22,
                  fontSize: 11,
                  background: isCurrent
                    ? "var(--color-brand-500)"
                    : isDone
                      ? "#EFF3F9"
                      : "#fff",
                  color: isCurrent ? "#fff" : isDone ? "#3F6399" : "#6B6B76",
                  border: `1.5px solid ${isCurrent || isDone ? "var(--color-brand-500)" : "#DCDCE0"}`,
                }}
              >
                {isDone ? <Check size={12} /> : s.n}
              </span>
              <span
                className="font-medium"
                style={{
                  fontSize: 12.5,
                  color: isCurrent ? "#0F0F12" : isDone ? "#27272A" : "#9A9AA3",
                }}
              >
                {s.label}
              </span>
            </div>
            {i < STEPS.length - 1 && (
              <span style={{ width: 32, height: 1, background: "#EAEAEC" }} />
            )}
          </div>
        );
      })}
    </div>
  );
}
