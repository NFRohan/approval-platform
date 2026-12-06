import * as React from "react";
import {
  Check,
  Clock,
  HelpCircle,
  Lock,
  Pause,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";

export type StepState =
  | "completed"
  | "rejected"
  | "active"
  | "pending"
  | "on_hold"
  | "clarification"
  | "locked"
  | "idle";

interface StateConfig {
  label: string;
  Icon: LucideIcon;
  nodeBg: string;
  nodeFg: string;
  nodeBorder?: string;
  chipBg: string;
  chipFg: string;
  chipBorder: string;
  pulse?: boolean;
}

const STATE: Record<StepState, StateConfig> = {
  completed: {
    label: "Approved",
    Icon: Check,
    nodeBg: "#1E9B52",
    nodeFg: "#fff",
    chipBg: "#EDFAF1",
    chipFg: "#187D42",
    chipBorder: "#BFF3D5",
  },
  rejected: {
    label: "Rejected",
    Icon: X,
    nodeBg: "#DC2626",
    nodeFg: "#fff",
    chipBg: "#FEF2F2",
    chipFg: "#B91C1C",
    chipBorder: "#FECACA",
  },
  active: {
    label: "Pending",
    Icon: Clock,
    nodeBg: "#FFF6E8",
    nodeFg: "#B45E09",
    nodeBorder: "#D67009",
    chipBg: "#FFF6E8",
    chipFg: "#B45E09",
    chipBorder: "#FAC38D",
    pulse: true,
  },
  pending: {
    label: "Pending",
    Icon: Clock,
    nodeBg: "#FFF6E8",
    nodeFg: "#B45E09",
    nodeBorder: "#FAC38D",
    chipBg: "#FFF6E8",
    chipFg: "#B45E09",
    chipBorder: "#FAC38D",
  },
  on_hold: {
    label: "On Hold",
    Icon: Pause,
    nodeBg: "#F2E2D3",
    nodeFg: "#9A5612",
    nodeBorder: "#F79B40",
    chipBg: "#FFF5E9",
    chipFg: "#C2670C",
    chipBorder: "#FCD4AC",
  },
  clarification: {
    label: "Clarification requested",
    Icon: HelpCircle,
    nodeBg: "#FFF5E9",
    nodeFg: "#C2670C",
    nodeBorder: "#F79B40",
    chipBg: "#FFF5E9",
    chipFg: "#C2670C",
    chipBorder: "#FCD4AC",
  },
  locked: {
    label: "Locked",
    Icon: Lock,
    nodeBg: "#F2F4F7",
    nodeFg: "#6B6B76",
    nodeBorder: "#EAEAEC",
    chipBg: "#F2F4F7",
    chipFg: "#3F3F46",
    chipBorder: "#EAEAEC",
  },
  idle: {
    label: "Not started",
    Icon: Clock,
    nodeBg: "#F7F8FA",
    nodeFg: "#9A9AA3",
    nodeBorder: "#EAEAEC",
    chipBg: "#F7F8FA",
    chipFg: "#6B6B76",
    chipBorder: "#EAEAEC",
  },
};

export interface Approver {
  name: string;
  title: string;
  dept?: string;
  initials: string;
  state: StepState;
  actionAt?: string;
  /** How long it was with them: "took 1 day 4 h", "with them 3 h". */
  took?: string;
  actionLabel?: string;
  comment?: string;
  deadline?: string;
  /** A drawn signature, where the step asked for one. */
  signature?: string;
  /** The approval_requests row it was drawn from. */
  rowId?: string;
}

export interface SingleStep {
  id: number;
  kind: "single";
  title: string;
  state: StepState;
  approver: Approver;
  actionAt?: string;
  took?: string;
  actionLabel?: string;
  comment?: string;
  lockedReason?: string;
}

export interface ParallelStep {
  id: number;
  kind: "parallel";
  title: string;
  state: StepState;
  /** What it takes to clear: "All 5 must clear", "Any 2 of 3". */
  rule?: string;
  progress: { done: number; hold: number; pending: number; total: number };
  approvers: Approver[];
}

export type Step = SingleStep | ParallelStep;

function Avatar({ initials, size = 32 }: { initials: string; size?: number }) {
  return (
    <span
      className="inline-flex items-center justify-center rounded-full font-medium shrink-0"
      style={{
        width: size,
        height: size,
        background: "#F2F4F7",
        color: "#27272A",
        fontSize: size <= 28 ? 10 : 11,
        letterSpacing: "0.02em",
        border: "1px solid #EAEAEC",
      }}
    >
      {initials}
    </span>
  );
}

export function StateChip({
  state,
  size = "sm",
}: {
  state: StepState;
  size?: "sm" | "md";
}) {
  const cfg = STATE[state] || STATE.idle;
  const { Icon } = cfg;
  const padY = size === "sm" ? 2 : 4;
  const padX = size === "sm" ? 8 : 10;
  const fs = size === "sm" ? 11.5 : 12.5;
  return (
    <span
      className="inline-flex items-center rounded-full whitespace-nowrap font-medium"
      style={{
        gap: 6,
        padding: `${padY}px ${padX}px`,
        fontSize: fs,
        lineHeight: 1.2,
        background: cfg.chipBg,
        color: cfg.chipFg,
        border: `1px solid ${cfg.chipBorder}`,
      }}
    >
      <Icon size={12} stroke={cfg.chipFg} />
      {cfg.label}
    </span>
  );
}

function StepNode({ state, n }: { state: StepState; n: number }) {
  const cfg = STATE[state] || STATE.idle;
  const { Icon } = cfg;
  const filled = state === "completed" || state === "rejected";
  return (
    <span
      className={cfg.pulse ? "approval-pulse-amber" : undefined}
      style={{
        width: 36,
        height: 36,
        borderRadius: 9999,
        background: cfg.nodeBg,
        color: cfg.nodeFg,
        border: cfg.nodeBorder ? `2px solid ${cfg.nodeBorder}` : "none",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        position: "relative",
        zIndex: 1,
      }}
    >
      {filled ? (
        <Icon size={18} stroke="#fff" strokeWidth={2.5} />
      ) : state === "locked" ? (
        <Lock size={15} stroke={cfg.nodeFg} />
      ) : (
        <span style={{ fontSize: 13, fontWeight: 500 }}>{n}</span>
      )}
    </span>
  );
}

function SignatureImage({ src }: { src: string }) {
  return (
    <div>
      <div style={{ fontSize: 10.5, color: "#9A9AA3", marginBottom: 2 }}>Signed</div>
      <img src={src} alt="Signature" style={{ height: 48, maxWidth: 200, border: "1px solid #F2F4F7", borderRadius: 6, background: "#fff" }} />
    </div>
  );
}

function ApproverCard({ approver }: { approver: Approver }) {
  const cfg = STATE[approver.state] || STATE.idle;
  return (
    <div
      style={{
        border: `1px solid ${cfg.chipBorder}`,
        background: "#fff",
        borderRadius: 10,
        padding: 14,
        display: "flex",
        flexDirection: "column",
        gap: 10,
        minHeight: 178,
      }}
    >
      <div className="flex items-center gap-2.5">
        <Avatar initials={approver.initials} size={32} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 13, fontWeight: 500, color: "#0F0F12", lineHeight: 1.2 }}>
            {approver.name}
          </div>
          <div style={{ fontSize: 11.5, color: "#6B6B76", marginTop: 2 }}>{approver.title}</div>
        </div>
      </div>

      {approver.dept && (
        <div
          style={{
            fontSize: 11,
            color: "#3F3F46",
            padding: "4px 8px",
            background: "#F7F8FA",
            borderRadius: 4,
            border: "1px solid #F2F4F7",
            width: "fit-content",
            maxWidth: "100%",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {approver.dept}
        </div>
      )}

      <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 8 }}>
        <StateChip state={approver.state} />
        {approver.actionAt && (
          <div style={{ fontSize: 11, color: "#6B6B76", display: "flex", alignItems: "center", gap: 4 }}>
            <Clock size={11} stroke="#9A9AA3" /> {approver.actionAt}
          </div>
        )}
        {approver.took && (
          <div data-testid="step-took" style={{ fontSize: 11, color: /with them/.test(approver.took) ? "#A15407" : "#6B6B76" }}>
            {approver.took.charAt(0).toUpperCase() + approver.took.slice(1)}
          </div>
        )}
        {!approver.actionAt && approver.deadline && (
          <div style={{ fontSize: 11, color: "#A15407", display: "flex", alignItems: "center", gap: 4 }}>
            <Clock size={11} stroke="#A15407" /> Target {approver.deadline}
          </div>
        )}
        {approver.comment && (
          <div
            style={{
              fontSize: 11.5,
              color: "#9A5612",
              background: "#FFF5E9",
              border: "1px solid #FCD4AC",
              borderRadius: 6,
              padding: "6px 8px",
              lineHeight: 1.45,
            }}
          >
            {approver.comment}
          </div>
        )}
        {approver.signature && <SignatureImage src={approver.signature} />}
      </div>
    </div>
  );
}

function SingleBody({ step }: { step: SingleStep }) {
  const cfg = STATE[step.state];
  const commentBg =
    step.state === "completed"
      ? { bg: "#EDFAF1", border: "#BFF3D5", color: "#166537" }
      : step.state === "rejected"
      ? { bg: "#FEF2F2", border: "#FECACA", color: "#991B1B" }
      : { bg: "#FFF5E9", border: "#FCD4AC", color: "#9A5612" };

  return (
    <div
      style={{
        border: `1px solid ${cfg.chipBorder}`,
        background: step.state === "locked" ? "#F7F8FA" : "#fff",
        borderRadius: 10,
        padding: 16,
      }}
    >
      <div className="flex items-center gap-3 flex-wrap">
        <Avatar initials={step.approver.initials} size={36} />
        <div style={{ minWidth: 0 }}>
          <div
            style={{
              fontSize: 14,
              fontWeight: 500,
              color: step.state === "locked" ? "#6B6B76" : "#0F0F12",
              fontStyle: step.state === "locked" ? "italic" : "normal",
            }}
          >
            {step.approver.name}
          </div>
          <div style={{ fontSize: 12, color: "#6B6B76", marginTop: 2 }}>
            {step.approver.title}
            {step.approver.dept ? ` · ${step.approver.dept}` : ""}
          </div>
        </div>
        <div style={{ marginLeft: "auto" }}>
          <StateChip state={step.state} />
        </div>
      </div>

      {(step.actionAt || step.took) && (
        <div
          className="flex items-center gap-2.5 flex-wrap"
          style={{
            marginTop: 14,
            paddingTop: 14,
            borderTop: "1px solid #F2F4F7",
            fontSize: 12.5,
            color: "#3F3F46",
          }}
        >
          {step.actionLabel && (
            <>
              <span style={{ fontWeight: 500, color: "#0F0F12" }}>{step.actionLabel}</span>
              <span style={{ color: "#9A9AA3" }}>·</span>
            </>
          )}
          {step.actionAt && (
            <span className="inline-flex items-center" style={{ gap: 4 }}>
              <Clock size={12} stroke="#9A9AA3" />
              {step.actionAt}
            </span>
          )}
          {step.took && (
            <>
              {step.actionAt && <span style={{ color: "#9A9AA3" }}>·</span>}
              <span data-testid="step-took" style={{ color: /with them/.test(step.took) ? "#A15407" : "#3F3F46" }}>
                {step.took.charAt(0).toUpperCase() + step.took.slice(1)}
              </span>
            </>
          )}
        </div>
      )}

      {step.comment && (
        <div
          style={{
            marginTop: 12,
            padding: "10px 12px",
            background: commentBg.bg,
            border: `1px solid ${commentBg.border}`,
            borderRadius: 8,
            fontSize: 13,
            color: commentBg.color,
            lineHeight: 1.5,
          }}
        >
          “{step.comment}”
        </div>
      )}

      {step.approver.signature && (
        <div style={{ marginTop: 12 }}>
          <SignatureImage src={step.approver.signature} />
        </div>
      )}

      {step.lockedReason && (
        <div
          className="flex items-center gap-2"
          style={{ marginTop: 12, fontSize: 12.5, color: "#6B6B76", fontStyle: "italic" }}
        >
          <Lock size={13} stroke="#9A9AA3" />
          {step.lockedReason}
        </div>
      )}
    </div>
  );
}

function ParallelBody({ step }: { step: ParallelStep }) {
  const { progress, approvers } = step;
  return (
    <div>
      <div
        className="flex items-center justify-between gap-3 flex-wrap"
        style={{
          padding: "10px 14px",
          background: "#FFF6E8",
          border: "1px solid #FAC38D",
          borderTopLeftRadius: 10,
          borderTopRightRadius: 10,
        }}
      >
        <div className="flex items-center gap-2">
          <Users size={14} stroke="#B45E09" />
          <span style={{ fontSize: 12, fontWeight: 500, color: "#B45E09", letterSpacing: "0.02em" }}>
            At the same time — {step.rule ?? "all must approve"}
          </span>
        </div>
        <div className="flex items-center gap-3" style={{ fontSize: 11.5, color: "#92500E" }}>
          <span className="inline-flex items-center gap-1">
            <span style={{ width: 6, height: 6, borderRadius: 9999, background: "#1E9B52" }} />
            {progress.done} approved
          </span>
          <span className="inline-flex items-center gap-1">
            <span style={{ width: 6, height: 6, borderRadius: 9999, background: "#F79B40" }} />
            {progress.hold} on hold
          </span>
          <span className="inline-flex items-center gap-1">
            <span style={{ width: 6, height: 6, borderRadius: 9999, background: "#D67009" }} />
            {progress.pending} pending
          </span>
        </div>
      </div>

      <div
        style={{
          height: 4,
          background: "#F2E2D3",
          borderLeft: "1px solid #FAC38D",
          borderRight: "1px solid #FAC38D",
          position: "relative",
        }}
      >
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            bottom: 0,
            width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%`,
            background: "#1E9B52",
          }}
        />
      </div>

      <div
        style={{
          border: "1px solid #FAC38D",
          borderTop: "none",
          borderBottomLeftRadius: 10,
          borderBottomRightRadius: 10,
          padding: 14,
          background: "#FFFEF7",
        }}
      >
        <div
          className="grid gap-3"
          style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}
        >
          {approvers.map((a, i) => (
            <ApproverCard key={i} approver={a} />
          ))}
        </div>
      </div>
    </div>
  );
}

function TimelineStep({ step, isLast }: { step: Step; isLast: boolean }) {
  return (
    <div style={{ position: "relative", paddingLeft: 56, paddingBottom: isLast ? 0 : 28 }}>
      <div style={{ position: "absolute", left: 0, top: 0 }}>
        <StepNode state={step.state} n={step.id} />
      </div>
      {!isLast && (
        <div
          style={{ position: "absolute", left: 17, top: 36, bottom: 0, width: 2, background: "#EAEAEC" }}
        />
      )}

      <div className="flex items-center gap-2.5 flex-wrap" style={{ marginBottom: 10 }}>
        <span
          style={{
            fontSize: 10.5,
            fontWeight: 500,
            letterSpacing: "0.10em",
            textTransform: "uppercase",
            color: "#9A9AA3",
          }}
        >
          Step {step.id}
        </span>
        <span style={{ color: "#EAEAEC" }}>·</span>
        <span style={{ fontSize: 14, fontWeight: 500, color: "#0F0F12" }}>{step.title}</span>
        {step.kind === "parallel" && (
          <span
            className="inline-flex items-center gap-1"
            style={{
              fontSize: 11,
              color: "#B45E09",
              fontWeight: 500,
              padding: "2px 8px",
              borderRadius: 9999,
              background: "#FFF6E8",
              border: "1px solid #FAC38D",
            }}
          >
            <Users size={11} stroke="#B45E09" />
            {step.approvers.length} approvers
          </span>
        )}
      </div>

      {step.kind === "parallel" ? (
        <ParallelBody step={step} />
      ) : (
        <SingleBody step={step} />
      )}
    </div>
  );
}

export function ApprovalTimeline({ steps }: { steps: Step[] }) {
  return (
    <div>
      {steps.map((s, i) => (
        <TimelineStep key={s.id} step={s} isLast={i === steps.length - 1} />
      ))}
    </div>
  );
}
