import { Link } from "@tanstack/react-router";

// The two halves of Approvals: what waits on you, and what you have
// decided. The sidebar has one "Approvals" entry now, so these tabs are
// how the approver moves between /approvals and /approvals/history.
// Hover for the inactive tab comes from .approvals-tab in redesign.css.
export function ApprovalsTabs({ active, count }: { active: "inbox" | "history"; count: number | null }) {
  const tab = (id: "inbox" | "history", to: "/approvals" | "/approvals/history", label: string, n: number | null) => {
    const on = active === id;
    return (
      <Link
        to={to}
        data-active={on ? "true" : undefined}
        className="approvals-tab"
        style={{
          display: "inline-flex", alignItems: "center", gap: 8, height: 34, padding: "0 14px", borderRadius: 10,
          fontSize: 13.5, fontWeight: 500, textDecoration: "none",
          color: on ? "#FFFFFF" : "#3F3F46", background: on ? "#4A6FA5" : "transparent",
        }}
      >
        {label}
        {n != null && (
          <span style={{ fontSize: 12, fontVariantNumeric: "tabular-nums", padding: "0 7px", lineHeight: "18px", borderRadius: 999, background: on ? "rgba(255,255,255,.22)" : "#F1F3F6", color: on ? "#FFFFFF" : "#6B6B76" }}>
            {n}
          </span>
        )}
      </Link>
    );
  };
  return (
    <nav aria-label="Approvals" className="inline-flex" style={{ gap: 4, padding: 4, borderRadius: 14, background: "#FFFFFF", boxShadow: "0 1px 2px rgba(16,24,40,.04)", marginTop: 14, alignSelf: "flex-start" }}>
      {tab("inbox", "/approvals", "Waiting on you", count)}
      {tab("history", "/approvals/history", "History", null)}
    </nav>
  );
}
