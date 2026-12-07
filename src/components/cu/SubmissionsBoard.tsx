// =====================================================================
// My Submissions as a board (design v32): a column per status, a card per
// request. A draft opens where it is filled in; anything else opens the
// request (the task panel takes the click on a /status/ link).
// =====================================================================

import { Link } from "@tanstack/react-router";
import { CalendarDays } from "lucide-react";
import { CuStatus, cuInitials } from "@/components/cu";
import { fmtDate } from "@/lib/dates";

export type BoardRow = {
  id: string; status: string | null; submitted_at: string | null; form_template_id: string | null;
  ref_number: string | null; priority: string | null; formName?: string; requesterName?: string;
};

// Submitted and in progress are one column: both are with the approvers.
// Drafts come last: the board starts with what is moving.
const COLUMNS: [string, string[]][] = [
  ["in_progress", ["submitted", "in_progress"]], ["on_hold", ["on_hold"]],
  ["completed", ["completed"]], ["rejected", ["rejected"]], ["cancelled", ["cancelled"]], ["draft", ["draft"]],
];

export function SubmissionsBoard({ rows }: { rows: BoardRow[] }) {
  // Empty columns go, except the three every request passes through.
  const cols = COLUMNS.map(([k, ss]) => ({ k, items: rows.filter((r) => ss.includes(r.status ?? "")) }))
    .filter((c) => c.items.length || ["draft", "in_progress", "completed"].includes(c.k));
  return (
    <div className="cu-board" data-testid="submission-board">
      {cols.map((c) => (
        <section key={c.k} className="cu-col" aria-label={c.k}>
          <header className="cu-col-head">
            <CuStatus status={c.k} />
            <span className="cu-col-count">{c.items.length}</span>
          </header>
          <div className="cu-col-body">
            {c.items.map((r) => {
              const body = (
                <>
                  <span className="cu-card-title">{r.formName || "Submission"}</span>
                  <span className="cu-card-ref">{r.ref_number}</span>
                  <span className="cu-card-meta">
                    <span className="cu-card-date"><CalendarDays size={13} />{fmtDate(r.submitted_at)}</span>
                    {r.priority && r.priority !== "normal" && (
                      <span className="cu-card-prio" data-p={r.priority}>{r.priority === "urgent" ? "Urgent" : "High"}</span>
                    )}
                    {r.requesterName && <span className="cu-card-who" title={r.requesterName}>{cuInitials(r.requesterName)}</span>}
                  </span>
                </>
              );
              return r.status === "draft" && r.form_template_id ? (
                <Link key={r.id} to="/forms/$formId" params={{ formId: r.form_template_id }} search={{ draft: r.id }} className="cu-card">{body}</Link>
              ) : (
                <Link key={r.id} to="/status/$submissionId" params={{ submissionId: r.id }} className="cu-card">{body}</Link>
              );
            })}
            {c.items.length === 0 && <span className="cu-col-empty">Nothing here</span>}
          </div>
        </section>
      ))}
    </div>
  );
}
