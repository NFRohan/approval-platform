import { Link } from "@tanstack/react-router";

export type ApprovalsView = "wait" | "coming";

// The views of Approvals: what waits on you, what is coming your way, and
// what you have decided. The sidebar has one "Approvals" entry, so these
// tabs are how the approver moves between them. On /approvals itself the
// first two switch the view in place (setView); from History they are links
// back with ?view. Their look is .cu-appr-tabs in redesign.css.
export function ApprovalsTabs({ active, count, coming, view, setView }: {
  active: "inbox" | "history";
  count: number | null;
  coming?: number | null;
  view?: ApprovalsView;
  setView?: (v: ApprovalsView) => void;
}) {
  const on = (id: ApprovalsView | "history") => (id === "history" ? active === "history" : active === "inbox" && (view ?? "wait") === id);
  const inner = (label: string, n: number | null | undefined) => (
    <>
      {label}
      {n != null && n > 0 && <span>{n}</span>}
    </>
  );
  const tab = (id: ApprovalsView, label: string, n: number | null | undefined) =>
    setView ? (
      <button type="button" onClick={() => setView(id)} data-active={on(id) ? "true" : undefined}
        aria-current={on(id) ? "page" : undefined} className="approvals-tab">
        {inner(label, n)}
      </button>
    ) : (
      <Link to="/approvals" search={id === "coming" ? { view: "coming" } : {}} data-active={on(id) ? "true" : undefined} className="approvals-tab">
        {inner(label, n)}
      </Link>
    );
  return (
    <nav aria-label="Approvals" className="cu-appr-tabs">
      {tab("wait", "Waiting on you", count)}
      {tab("coming", "Coming your way", coming)}
      <Link to="/approvals/history" data-active={on("history") ? "true" : undefined}
        aria-current={on("history") ? "page" : undefined} className="approvals-tab">
        {inner("History", null)}
      </Link>
    </nav>
  );
}
