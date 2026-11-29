import { Check } from "lucide-react";

export type Step = 1 | 2 | 3;

const STEPS: { n: Step; label: string }[] = [
  { n: 1, label: "Fields" },
  { n: 2, label: "Approvers" },
  { n: 3, label: "Notifications" },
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
                      ? "#EEF1FD"
                      : "#fff",
                  color: isCurrent ? "#fff" : isDone ? "#3A4FC0" : "#5D6878",
                  border: `1.5px solid ${isCurrent || isDone ? "var(--color-brand-500)" : "#CFD7E2"}`,
                }}
              >
                {isDone ? <Check size={12} /> : s.n}
              </span>
              <span
                className="font-medium"
                style={{
                  fontSize: 12.5,
                  color: isCurrent ? "#1B2230" : isDone ? "#344050" : "#8A94A3",
                }}
              >
                {s.label}
              </span>
            </div>
            {i < STEPS.length - 1 && (
              <span style={{ width: 32, height: 1, background: "#E3E8EF" }} />
            )}
          </div>
        );
      })}
    </div>
  );
}
