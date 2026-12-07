// =====================================================================
// The request page as the redesign (v32) draws it, like a ClickUp task:
// a header of properties, the approval steps as a list, and an activity
// column where the trail and the notes read as one conversation. Used by
// the status page both as a page and inside the request panel (TaskHost).
// =====================================================================

import { createContext, Fragment, useCallback, useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import {
  CalendarClock, CalendarDays, ChevronDown, Circle, CircleCheck, CircleQuestionMark, CircleX, Clock,
  FileText, GitBranch, Hash, Pause, User, Users, type LucideIcon,
} from "lucide-react";
import { db } from "@/lib/db";
import { stateOf, type ChainRow } from "@/lib/timeline";
import { fmtDateTime } from "@/lib/dates";
import { StatusBadge, type StatusKey } from "@/components/StatusBadge";
import { CU_BLUE, CU_GREEN, CU_ORANGE, CU_RED, CuAvatar, CuFlag, CuStatus } from "@/components/cu";

/** The request shown in the panel; null when the status page is a page of its own. */
export const CuTaskCtx = createContext<string | null>(null);

type Row = ChainRow & { acted_at?: string | null; deadline_at?: string | null; comment?: string | null };
type Person = { name: string; designation: string | null; department: string | null };

// A step's state as the avatar dot and pill name it. The live step is
// "pending" there (blue, waiting); steps not reached yet have no colour.
function cuState(status: string | null): string | null {
  const s = stateOf(status);
  if (s === "active") return "pending";
  if (s === "completed" || s === "rejected" || s === "clarification" || s === "on_hold") return s;
  return null;
}
function notReached(status: string | null) {
  return status === "skipped" ? "Skipped" : "Queued";
}

function stepNumbers(rows: Row[]) {
  return Array.from(new Set(rows.map((r) => r.step_index ?? 0))).sort((a, b) => a - b);
}

/** The flag outline the Priority property uses as its icon. */
function FlagIcon({ size = 15, strokeWidth = 1.6 }: { size?: number; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
      <path d="M4 22v-7" />
    </svg>
  );
}

function Prop({ icon: Ic, label, children }: { icon: ComponentType<{ size?: number; strokeWidth?: number }>; label: string; children: ReactNode }) {
  return (
    <div className="cu-prop">
      <span className="cu-prop-k"><Ic size={15} strokeWidth={1.6} />{label}</span>
      <div className="cu-prop-v">{children}</div>
    </div>
  );
}

/** The header: kind and reference, the form's name as the title, and the request's properties. */
export function CuTaskHead({ form, status, submission, submitter, rows, people, current, currentSub, refNo, waiting, actions }: {
  form: { name: string; category: string | null } | null;
  status: StatusKey;
  submission: { submitted_by: string | null; submitted_at: string | null; priority?: string | null; flag?: string | null };
  submitter: Person | null;
  rows: Row[];
  people: Record<string, Person>;
  current: string;
  currentSub: string | null;
  refNo: string;
  waiting: { status: string | null } | null | undefined;
  actions?: ReactNode;
}) {
  const nameOf = (k: string | null) => (k ? people[k]?.name ?? k : "—");
  const seen = new Set<string>();
  const approvers: { id: string; state: string | null; name: string }[] = [];
  for (const r of rows) {
    const k = r.approver_user_id;
    if (!k || seen.has(k)) continue;
    seen.add(k);
    approvers.push({ id: k, state: cuState(r.status), name: nameOf(k) });
  }
  // The nearest deadline of a step still open.
  const due = rows.filter((r) => (r.status === "pending" || r.status === "clarification") && r.deadline_at)
    .map((r) => r.deadline_at as string).sort()[0] ?? null;
  const late = !!due && new Date(due).getTime() < Date.now();
  const requester = submitter?.name || submission.submitted_by || "—";

  return (
    <section className="cu-th" data-testid="request-header">
      <div className="cu-th-top">
        <span className="cu-th-chip"><FileText size={13} strokeWidth={1.7} />{form?.category || "Request"}</span>
        <span className="cu-th-ref" title="Reference"><Hash size={12} strokeWidth={1.8} />{refNo}</span>
        <span style={{ flex: 1 }} />
        {actions}
      </div>
      <h1 className="cu-th-title">{form?.name || "Submission"}</h1>
      {(waiting || submission.flag) && (
        <div className="flex flex-wrap" style={{ gap: 6, marginTop: -4, marginBottom: 14 }}>
          {waiting && (
            <span className="cu-th-tag" data-testid="waiting-on-you">
              <Clock size={12} strokeWidth={1.8} />{waiting.status === "clarification" ? "On hold with you" : "Waiting on you"}
            </span>
          )}
          {submission.flag && <span className="cu-th-tag">{submission.flag}</span>}
        </div>
      )}
      <div className="cu-props">
        <Prop icon={CircleCheck} label="Status"><StatusBadge status={status} /></Prop>
        <Prop icon={Users} label="Approvers">{approvers.length ? <CuApprovers approvers={approvers} rows={rows} people={people} /> : "—"}</Prop>
        <Prop icon={GitBranch} label="Current step">
          <span className="flex flex-col"><span>{current}</span>{currentSub && <span className="cu-sub">{currentSub}</span>}</span>
        </Prop>
        <Prop icon={User} label="Requested by">
          <span className="inline-flex items-center" style={{ gap: 8 }}>
            <CuAvatar name={requester} size={24} />
            <span className="flex flex-col min-w-0">
              <span>{requester}</span>
              <span className="cu-sub">
                {[submission.submitted_by, [submitter?.designation, submitter?.department].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}
              </span>
            </span>
          </span>
        </Prop>
        <Prop icon={CalendarDays} label="Submitted"><span style={{ fontVariantNumeric: "tabular-nums" }}>{submission.submitted_at ? fmtDateTime(submission.submitted_at) : "—"}</span></Prop>
        <Prop icon={FlagIcon} label="Priority"><CuFlag p={submission.priority || "normal"} /></Prop>
        {due && (
          <Prop icon={CalendarClock} label="Due">
            <span style={{ color: late ? "hsl(5 60% 48%)" : undefined }}>{(late ? "Overdue · " : "") + fmtDateTime(due)}</span>
          </Prop>
        )}
      </div>
    </section>
  );
}

/** The approvers as a stack of initials; a click lists each step and where it stands. */
function CuApprovers({ approvers, rows, people }: { approvers: { id: string; state: string | null; name: string }[]; rows: Row[]; people: Record<string, Person> }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (ev: MouseEvent) => { if (ref.current && !ref.current.contains(ev.target as Node)) setOpen(false); };
    // Escape closes this first, not the panel it sits in.
    const key = (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.stopPropagation(); setOpen(false); } };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key, true); };
  }, [open]);
  const idx = stepNumbers(rows);
  const COLOUR: Record<string, [string, string]> = {
    completed: [CU_GREEN, "Approved"], rejected: [CU_RED, "Rejected"], pending: [CU_BLUE, "Waiting"],
    clarification: [CU_ORANGE, "Clarification"], on_hold: [CU_ORANGE, "On hold"],
  };
  return (
    <span className="cu-apv" ref={ref}>
      <button type="button" className="cu-apv-btn" aria-expanded={open} aria-label="Show approvers" onClick={() => setOpen((x) => !x)}>
        <span className="cu-stack">
          {approvers.slice(0, 6).map((a) => <CuAvatar key={a.id} name={a.name} size={28} state={a.state} title="" />)}
          {approvers.length > 6 && <span className="cu-av cu-av-more" style={{ width: 28, height: 28 }}>+{approvers.length - 6}</span>}
        </span>
        <span className="cu-apv-n">{approvers.length} {approvers.length === 1 ? "approver" : "approvers"}</span>
        <ChevronDown size={14} strokeWidth={1.8} />
      </button>
      {open && (
        <div className="cu-apv-pop" role="dialog" aria-label="Approvers">
          <div className="cu-apv-h">Approvers</div>
          {rows.map((r) => {
            const p = r.approver_user_id ? people[r.approver_user_id] : null;
            const name = p?.name ?? r.approver_user_id ?? "—";
            const s = cuState(r.status);
            const c = s ? COLOUR[s] : null;
            const what = r.stage_label || r.lane_label || p?.designation;
            return (
              <div key={r.id} className="cu-apv-row">
                <CuAvatar name={name} size={30} state={s} />
                <div className="min-w-0" style={{ flex: 1 }}>
                  <div className="truncate" style={{ fontSize: 14, color: "#18181B" }}>{name}</div>
                  <div className="cu-sub truncate">Step {idx.indexOf(r.step_index ?? 0) + 1}{what ? ` · ${what}` : ""}</div>
                </div>
                <div style={{ textAlign: "right", flexShrink: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 500, color: c?.[0] ?? "#71717A" }}>{c?.[1] ?? notReached(r.status)}</div>
                  {r.acted_at && <div className="cu-sub">{fmtDateTime(r.acted_at)}</div>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </span>
  );
}

const STEP_ICON: Record<string, [LucideIcon, string]> = {
  completed: [CircleCheck, CU_GREEN], rejected: [CircleX, CU_RED], clarification: [CircleQuestionMark, CU_ORANGE],
  on_hold: [Pause, CU_ORANGE], pending: [Clock, CU_BLUE],
};

/** The approval steps as a list: who, where it stands, when decided or due, and what they said. */
/** Per chain row: how long it took (or has waited) and the signature, from the timeline's steps. */
export type StepExtras = Record<string, { took?: string; signature?: string }>;

export function CuSteps({ rows, people, extras = {} }: { rows: Row[]; people: Record<string, Person>; extras?: StepExtras }) {
  const nameOf = (k: string | null) => (k ? people[k]?.name ?? k : "—");
  const done = rows.filter((r) => stateOf(r.status) === "completed").length;
  const idx = stepNumbers(rows);
  return (
    <div className="cu-steps" data-testid="approval-steps">
      <div className="cu-steps-sum">
        <span>{done} of {rows.length} complete</span>
        <span className="cu-steps-bar"><i style={{ width: `${rows.length ? Math.round((done / rows.length) * 100) : 0}%` }} /></span>
      </div>
      <div className="cu-steps-row cu-steps-head">
        <span>Step</span><span>Approver</span><span>Status</span><span>Decided / due</span>
      </div>
      {rows.map((r) => {
        const s = cuState(r.status);
        const [Ic, c] = (s && STEP_ICON[s]) || [Circle, "#A1A1AA"];
        const p = r.approver_user_id ? people[r.approver_user_id] : null;
        const label = r.stage_label || r.lane_label || p?.designation || "Approval";
        return (
          <div key={r.id} className="cu-steps-item">
            <div className="cu-steps-row">
              <span className="cu-steps-name">
                <Ic size={17} strokeWidth={1.9} style={{ color: c, flexShrink: 0 }} />
                <span className="min-w-0">
                  <span className="block" style={{ lineHeight: 1.35 }}>{label}</span>
                  <span className="cu-sub">Step {idx.indexOf(r.step_index ?? 0) + 1}</span>
                </span>
              </span>
              <span className="inline-flex items-center min-w-0" style={{ gap: 8 }}>
                <CuAvatar name={nameOf(r.approver_user_id)} size={26} />
                <span className="flex flex-col min-w-0">
                  <span className="truncate">{nameOf(r.approver_user_id)}</span>
                  {p?.department && <span className="cu-sub truncate">{p.department}</span>}
                </span>
              </span>
              <span>
                {s === "completed" ? <CuStatus status="approved" />
                  : s === "pending" ? <CuStatus status="pending" label="Waiting" />
                  : s ? <CuStatus status={s} />
                  : <CuStatus status="queued" label={notReached(r.status)} />}
              </span>
              <span className="cu-sub" style={{ fontSize: 13 }}>
                {r.acted_at ? fmtDateTime(r.acted_at) : r.deadline_at ? `Due ${fmtDateTime(r.deadline_at)}` : "—"}
              </span>
            </div>
            {/* "Track the time taken at each approval stage" (SOW): how long it took, or has waited. */}
            {extras[r.id]?.took && (
              <div className="cu-sub" data-testid="step-took" style={{ padding: "0 0 6px 27px", fontSize: 12, color: /with them/.test(extras[r.id].took!) ? "#886249" : undefined }}>
                {extras[r.id].took!.charAt(0).toUpperCase() + extras[r.id].took!.slice(1)}
              </div>
            )}
            {r.comment && <div className="cu-steps-note">“{r.comment}”</div>}
            {extras[r.id]?.signature && (
              <div style={{ padding: "2px 0 8px 27px" }}>
                <div className="cu-sub" style={{ fontSize: 10.5, marginBottom: 2 }}>Signed</div>
                <img src={extras[r.id].signature} alt="Signature" style={{ height: 44, maxWidth: 200, border: "1px solid #F2F4F7", borderRadius: 6, background: "#fff" }} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function dayOf(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}
function timeOf(iso: string) {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

type FeedItem = { k: string; at: string; kind: "act" | "note"; who: string; text: string };

/**
 * The trail and the notes as one feed, by day. Notes reload when one is
 * posted (the composer fires "cu-notes").
 */
export function CuFeed({ items, submissionId, people }: { items: { at: string; who: string; action: string }[]; submissionId: string; people: Record<string, Person> }) {
  const [notes, setNotes] = useState<{ id: string; author_id: string; body: string; created_at: string }[]>([]);
  const [authors, setAuthors] = useState<Record<string, string>>({});
  const ref = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => {
    const { data } = await db.from("ticket_notes").select("id, author_id, body, created_at")
      .eq("submission_id", submissionId).order("created_at");
    const list = (data ?? []) as typeof notes;
    setNotes(list);
    // Whoever wrote a note may be nobody else on the request.
    const missing = Array.from(new Set(list.map((n) => n.author_id))).filter((k) => k && !people[k]);
    if (missing.length) {
      const { data: emps } = await db.from("employees").select("employee_id, name").in("employee_id", missing);
      const m: Record<string, string> = {};
      ((emps ?? []) as { employee_id: string; name: string }[]).forEach((e) => { m[e.employee_id] = e.name; });
      setAuthors(m);
    }
  }, [submissionId, people]);
  useEffect(() => {
    void load();
    const h = () => void load();
    window.addEventListener("cu-notes", h);
    return () => window.removeEventListener("cu-notes", h);
  }, [load]);

  const nameOf = (k: string) => people[k]?.name ?? authors[k] ?? k;
  const all: FeedItem[] = [
    ...items.filter((x) => x.at && !/^note\b/i.test(x.action)).map((x, i) => ({ k: `a${i}`, at: x.at, kind: "act" as const, who: x.who, text: x.action })),
    ...notes.map((n) => ({ k: n.id, at: n.created_at, kind: "note" as const, who: nameOf(n.author_id), text: n.body })),
  ].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

  // The newest at the bottom, in view, as a conversation reads.
  useEffect(() => { const el = ref.current; if (el) el.scrollTop = el.scrollHeight; }, [all.length]);

  const days: { d: string; at: string; items: FeedItem[] }[] = [];
  for (const x of all) {
    const d = new Date(x.at).toDateString();
    let g = days[days.length - 1];
    if (!g || g.d !== d) { g = { d, at: x.at, items: [] }; days.push(g); }
    g.items.push(x);
  }

  return (
    <div className="cu-feed" ref={ref}>
      {all.length === 0 && <div className="cu-sub" style={{ padding: "12px 0" }}>No activity yet.</div>}
      {days.map((g) => (
        <Fragment key={g.d}>
          <div className="cu-feed-day"><span>{dayOf(g.at)}</span></div>
          {g.items.map((x) => x.kind === "note" ? (
            <div key={x.k} className="cu-feed-note">
              <CuAvatar name={x.who} size={28} />
              <div className="min-w-0" style={{ flex: 1 }}>
                <div className="cu-feed-meta"><b>{x.who}</b><span title={fmtDateTime(x.at)}>{timeOf(x.at)}</span></div>
                <div className="cu-feed-bubble">{x.text}</div>
              </div>
            </div>
          ) : (
            <div key={x.k} className="cu-feed-act">
              <span className="min-w-0"><b>{x.who}</b> {x.text}</span>
              <span className="cu-feed-time" title={fmtDateTime(x.at)}>{timeOf(x.at)}</span>
            </div>
          ))}
        </Fragment>
      ))}
    </div>
  );
}
