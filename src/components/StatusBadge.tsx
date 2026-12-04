import * as React from "react";
import {
  Bell,
  CheckCircle2,
  Clock,
  FileEdit,
  ArrowRightCircle,
  MinusCircle,
  PauseCircle,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type StatusKey =
  | "draft"
  | "submitted"
  | "in_progress"
  | "on_hold"
  | "completed"
  | "rejected"
  | "cancelled"
  | "awaiting_action";

export type BadgeSize = "sm" | "md" | "lg";

interface StatusConfig {
  label: string;
  bg: string;
  text: string;
  border: string;
  dot: string;
  Icon: LucideIcon;
  spin?: boolean;
  pulseDot?: boolean;
}

const STATUS: Record<StatusKey, StatusConfig> = {
  draft: {
    label: "Draft",
    bg: "#F2F4F7",
    text: "#3F3F46",
    border: "#EAEAEC",
    dot: "#3F3F46",
    Icon: FileEdit,
  },
  submitted: {
    label: "Submitted",
    bg: "#F4EFF2",
    text: "#6C5461",
    border: "#E6DCE1",
    dot: "#A38A97",
    Icon: Clock,
  },
  in_progress: {
    label: "In Progress",
    bg: "#F4EFF2",
    text: "#6C5461",
    border: "#E6DCE1",
    dot: "#A38A97",
    // A still arrow, not a spinner: a spinning icon reads as "loading".
    Icon: ArrowRightCircle,
  },
  on_hold: {
    label: "On Hold",
    bg: "#F8F3EF",
    text: "#956C50",
    border: "#D5C0B2",
    dot: "#A67859",
    Icon: PauseCircle,
    pulseDot: true,
  },
  completed: {
    label: "Completed",
    bg: "#F2F6F2",
    text: "#3C5946",
    border: "#D1E1D6",
    dot: "#3C5946",
    Icon: CheckCircle2,
  },
  rejected: {
    label: "Rejected",
    bg: "#FEF2F2",
    text: "#B91C1C",
    border: "#FECACA",
    dot: "#B91C1C",
    Icon: XCircle,
  },
  cancelled: {
    label: "Cancelled",
    bg: "#F2F4F7",
    text: "#6B6B76",
    border: "#EAEAEC",
    dot: "#6B6B76",
    Icon: MinusCircle,
  },
  awaiting_action: {
    label: "Awaiting Your Action",
    bg: "#F4EFF2",
    text: "#6C5461",
    border: "#E6DCE1",
    dot: "#A38A97",
    Icon: Bell,
  },
};

const SIZE: Record<
  BadgeSize,
  { font: number; py: number; px: number; dot: number; gap: number; icon: number }
> = {
  sm: { font: 12, py: 2, px: 8, dot: 6, gap: 6, icon: 12 },
  md: { font: 14, py: 4, px: 10, dot: 7, gap: 6, icon: 14 },
  lg: { font: 14, py: 6, px: 12, dot: 8, gap: 8, icon: 16 },
};

export interface StatusBadgeProps {
  status: StatusKey;
  size?: BadgeSize;
  showDot?: boolean;
  showIcon?: boolean;
  className?: string;
}

export function StatusBadge({
  status,
  size = "md",
  showDot = true,
  showIcon = false,
  className,
}: StatusBadgeProps) {
  const cfg = STATUS[status];
  if (!cfg) return null;
  const s = SIZE[size];
  const { Icon } = cfg;

  return (
    <span
      className={cn("inline-flex items-center whitespace-nowrap rounded-full font-medium", className)}
      style={{
        gap: s.gap,
        padding: `${s.py}px ${s.px}px`,
        fontSize: s.font,
        lineHeight: 1.2,
        background: cfg.bg,
        color: cfg.text,
        border: `1px solid ${cfg.border}`,
      }}
    >
      {/* An icon stands in for the dot; both at once read as a stutter. */}
      {showDot && !showIcon && (
        <span
          className={cn("rounded-full shrink-0", cfg.pulseDot && "status-badge-pulse")}
          style={{ width: s.dot, height: s.dot, background: cfg.dot }}
        />
      )}
      {showIcon && Icon && (
        <Icon
          size={s.icon}
          stroke={cfg.text}
          strokeWidth={2}
          className={cfg.spin ? "animate-spin" : undefined}
        />
      )}
      <span>{cfg.label}</span>
    </span>
  );
}
