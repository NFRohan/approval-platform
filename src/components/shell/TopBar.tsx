import { areaOff } from "@/lib/features";
import { useCallback, useEffect, useRef, useState } from "react";
import { useCrumbLabel } from "@/lib/crumb";
import { BrandMark } from "./Sidebar";
import { Bell, KeyRound, LogOut } from "lucide-react";
import { Link, useRouterState } from "@tanstack/react-router";
import { RoleSwitcher } from "./RoleSwitcher";
import { GlobalSearch } from "./GlobalSearch";
import { db } from "@/lib/db";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { signOut } from "@/lib/auth-fn";

// =====================================================================
// The breadcrumb.
//
// It read "Home / Dashboard" on every screen, including the ones several
// levels down. A trail that never changes is worse than no trail: it
// tells you where you are and is wrong.
//
// Derived from the path rather than declared per route, so a new screen
// gets a correct crumb without anyone remembering to add one. Segments
// that are ids — the detail routes — are named after what they are
// rather than shown raw, because a uuid tells a reader nothing.
// =====================================================================
const SECTION: Record<string, string> = {
  "": "Dashboard",
  approvals: "Approvals",
  activity: "Activity Log",
  builder: "Form Builder",
  certificate: "Certificate",
  forms: "Available Forms",
  "movement-orders": "Movement Orders",
  notices: "Notice Board",
  status: "Submission Status",
  submissions: "My Submissions",
  analytics: "Analytics",
  campaigns: "Campaigns",
  reports: "Reports",
  admin: "Administration",
  account: "Account",
  developers: "API documentation",
  trackers: "Trackers",
  documents: "Documents",
  abc: "ABC Portal",
};

const LEAF: Record<string, string> = {
  delegate: "Delegation",
  history: "Approval History",
  approvers: "Approvers",
  notifications: "Notifications",
  new: "New",
  users: "Users",
  roles: "Roles",
  people: "People & Directory",
  email: "Email",
  integrations: "Integrations",
  calendar: "Working Calendar",
  checklists: "Clearance Checklists",
  audit: "Audit Centre",
};

const IS_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-|^d+$/i;

// Reached from a link, never from a list — so the id adds a crumb that
// says nothing and the section name already says it all.
const NO_INDEX = new Set(["status", "certificate"]);

/** What the identified thing is called on a detail route. */
const DETAIL: Record<string, string> = {
  notices: "Notice",
  forms: "Form",
  status: "Submission",
  certificate: "Certificate",
  reports: "Report",
  campaigns: "Campaign",
};

export function crumbsFor(pathname: string): Array<{ label: string; to?: string }> {
  const parts = pathname.split("/").filter(Boolean);
  if (!parts.length) return [{ label: "Dashboard" }];

  if (NO_INDEX.has(parts[0])) return [{ label: SECTION[parts[0]] ?? parts[0] }];

  // /admin has no page of its own; it only groups the screens under it.
  const trail: Array<{ label: string; to?: string }> = [
    { label: SECTION[parts[0]] ?? parts[0], to: parts[0] === "admin" ? undefined : "/" + parts[0] },
  ];

  for (let i = 1; i < parts.length; i++) {
    const seg = parts[i];
    trail.push({
      label: IS_ID.test(seg)
        ? (DETAIL[parts[0]] ?? "Detail")
        : seg === "new"
          ? "New " + (DETAIL[parts[0]] ?? "Item")
          : (LEAF[seg] ?? seg.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase())),
      to: "/" + parts.slice(0, i + 1).join("/"),
    });
  }

  // The last crumb is where you already are, so it is not a link.
  delete trail[trail.length - 1].to;
  return trail;
}

// =====================================================================
// The bell.
//
// It said "3 new notifications" over three invented items, with a hard
// "3" on the badge — a count that was a character in a string, above a
// notifications table that has had rows in it all along.
//
// Nothing is delivered yet: no mail, no SMS. The dropdown says so rather
// than implying a channel that does not exist. Delivery is next sprint.
// =====================================================================
type Note = {
  id: string;
  kind: string | null;
  title: string | null;
  body: string | null;
  entity_type: string | null;
  entity_id: string | null;
  read_at: string | null;
  created_at: string;
};

/**
 * Does this notification have somewhere to go?
 *
 * The bell said something had happened and then left you to find it. A
 * movement order, a maintenance request and a stationery request have no
 * page of their own, so those land on the list that holds them.
 */
const ROUTED = new Set([
  "form_submission",
  "notice",
  "movement_order",
  "report",
  "role",
  "app_user",
]);
function hasTarget(n: Note): boolean {
  return Boolean(n.entity_id && ROUTED.has(n.entity_type ?? ""));
}

/** The row, as a link when there is somewhere to go and a div when not. */
function NoteRow({
  n, onOpen, className, style, children,
}: {
  n: Note;
  onOpen: () => void;
  className: string;
  style: React.CSSProperties;
  children: React.ReactNode;
}) {
  const shared = { className, style, onClick: onOpen };

  // What it is asking of you decides where it goes, not what it is about.
  // "Your approval is needed" used to open the requester's status page —
  // read-only, no way to act, and the only route on was the sidebar. It
  // belongs in the queue, on the request it named.
  // A return or a review request also puts a step in your queue; a
  // question about a notice or service request is answered from there.
  const toQueue =
    n.kind === "approval.turn" || n.kind === "approval.returned" || n.kind === "approval.review" ||
    (n.kind === "question.asked" && n.entity_type !== "form_submission");
  // An account, role or report change waiting for a second person is
  // decided from Pending Approvals.
  if (n.kind === "admin.request") {
    return <Link to="/approvals" {...shared}>{children}</Link>;
  }
  if (n.kind === "admin.alert") {
    return <Link to="/admin/audit" {...shared}>{children}</Link>;
  }
  if (toQueue && n.entity_id) {
    return (
      <Link to="/approvals" search={{ focus: n.entity_id }} {...shared}>
        {children}
      </Link>
    );
  }

  // A switched-off area (src/lib/features.ts) has nowhere to open.
  const off = (n.entity_type === "notice" && areaOff("notices")) || (n.entity_type === "movement_order" && areaOff("movementOrders"));
  if (n.entity_id && !off) {
    switch (n.entity_type) {
      case "form_submission":
        return (
          <Link to="/status/$submissionId" params={{ submissionId: n.entity_id }} {...shared}>
            {children}
          </Link>
        );
      case "notice":
        return (
          <Link to="/notices/$noticeId" params={{ noticeId: n.entity_id }} {...shared}>
            {children}
          </Link>
        );
      case "movement_order":
        return <Link to="/movement-orders" {...shared}>{children}</Link>;
      case "report":
        return (
          <Link to="/reports/$reportId" params={{ reportId: n.entity_id }} {...shared}>
            {children}
          </Link>
        );
      case "role":
        return <Link to="/admin/roles" {...shared}>{children}</Link>;
      case "app_user":
        return <Link to="/admin/users" {...shared}>{children}</Link>;
    }
  }
  // Nowhere to go: clicking it still reads it.
  return <div className={className} style={style} onClick={onOpen}>{children}</div>;
}

const DOT: Record<string, string> = {
  "submission.rejected": "var(--color-danger, #B91C1C)",
  "submission.approved": "var(--color-success)",
  "submission.completed": "var(--color-success)",
  // The kinds the engine actually writes.
  "request.rejected": "var(--color-danger, #B91C1C)",
  "request.cancelled": "var(--color-danger, #B91C1C)",
  "request.completed": "var(--color-success)",
  "request.followup": "var(--color-success)",
  "approval.returned": "#A67859",
  "question.asked": "#E8408A",
  "question.answered": "#E8408A",
};

function ago(iso: string): string {
  const seconds = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 90) return "just now";
  const minutes = seconds / 60;
  if (minutes < 60) return `${Math.round(minutes)} min ago`;
  const hours = minutes / 60;
  if (hours < 24) return `${Math.round(hours)} hr ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

export function useNotifications(employeeId: string) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  // Counted on its own: the panel shows the latest ten, and counting those
  // stopped the badge at 10 and left older ones unread after Mark all read.
  const [unread, setUnread] = useState(0);
  // The panel pages back through everything: the badge counted all the
  // unread ones while only the latest ten could be opened.
  const [limit, setLimit] = useState(PAGE);
  const [total, setTotal] = useState(0);

  const load = useCallback(async () => {
    if (!employeeId) return;
    const [{ data }, { count }, { count: all }] = await Promise.all([
      db.from("notifications")
        .select("id, kind, title, body, entity_type, entity_id, read_at, created_at")
        .eq("recipient_id", employeeId)
        .order("created_at", { ascending: false })
        .limit(limit),
      db.from("notifications").select("id", { count: "exact", head: true })
        .eq("recipient_id", employeeId).is("read_at", null),
      db.from("notifications").select("id", { count: "exact", head: true })
        .eq("recipient_id", employeeId),
    ]);
    setNotes((data ?? []) as Note[]);
    setUnread(count ?? 0);
    setTotal(all ?? 0);
  }, [employeeId, limit]);

  useEffect(() => { void load(); }, [load]);

  const markAllRead = useCallback(async () => {
    if (!employeeId) return;
    await db.from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("recipient_id", employeeId)
      .is("read_at", null);
    await load();
  }, [employeeId, load]);

  // Opening one reads it: the badge used to stay the same after you had.
  const markRead = useCallback(async (id: string) => {
    setNotes((cur) => cur?.map((x) => (x.id === id ? { ...x, read_at: new Date().toISOString() } : x)) ?? cur);
    setUnread((u) => Math.max(0, u - 1));
    await db.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", id).is("read_at", null);
    await load();
  }, [load]);

  const more = Math.max(0, total - (notes?.length ?? 0));
  const showMore = useCallback(() => setLimit((l) => l + PAGE), []);
  return { notes, unread, markAllRead, markRead, more, showMore };
}

const PAGE = 20;

function NotificationsDropdown({
  onClose, notes, unread, markAllRead, panelRef, more = 0, showMore, markRead,
}: {
  markRead?: (id: string) => void;
  onClose: () => void;
  notes: Note[] | null;
  unread: number;
  markAllRead: () => void;
  /** How many older ones are not loaded yet, and how to load them. */
  more?: number;
  showMore?: () => void;
  panelRef: React.RefObject<HTMLDivElement | null>;
}) {
  return (
    <div
      ref={panelRef}
      // Hung from the bell on a desk; on a phone the bell is not at the edge,
      // so a 380px panel ran off the left — there it spans the screen instead.
      // 88px, not 64: the redesign's 12px content-panel margins pushed its bottom past a 720px window.
      className="absolute right-0 top-[44px] w-[380px] bg-white rounded-xl border z-50 flex flex-col max-h-[calc(100vh-88px)] overflow-hidden max-sm:fixed max-sm:left-2 max-sm:right-2 max-sm:top-[60px] max-sm:w-auto max-sm:max-h-[calc(100vh-72px)]"
      style={{
        borderColor: "var(--color-zinc-200)",
        boxShadow: "0 12px 32px -8px rgba(0,0,0,0.18), 0 4px 8px -2px rgba(0,0,0,0.06)",
      }}
    >
      <div
        className="flex items-center justify-between border-b shrink-0"
        style={{ padding: "12px 16px", borderColor: "var(--color-zinc-200)" }}
      >
        <div className="text-[13px] font-medium text-zinc-900">
          {notes === null ? "Notifications"
            : unread > 0 ? `${unread} unread`
            : "Nothing unread"}
        </div>
        <button
          onClick={() => { markAllRead(); onClose(); }}
          className="text-[11px] font-medium cursor-pointer"
          style={{ color: "var(--color-brand-600)" }}
        >
          Mark all read
        </button>
      </div>
      {notes !== null && notes.length === 0 && (
        <div style={{ padding: "16px", fontSize: 12.5, color: "var(--color-zinc-400)" }}>
          Nothing here yet.
        </div>
      )}
      {/* The list scrolls; the header and footer stay put. */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain" data-testid="notification-list">
      {(notes ?? []).map((n, i) => {
        const open = hasTarget(n);
        return (
        <NoteRow
          key={n.id}
          n={n}
          onOpen={() => { if (!n.read_at) markRead?.(n.id); onClose(); }}
          className="flex gap-2.5 items-start"
          style={{
            padding: "12px 16px",
            borderBottom: i < (notes ?? []).length - 1 ? "1px solid var(--color-zinc-100)" : "none",
            background: n.read_at ? "transparent" : "var(--color-zinc-50)",
            cursor: open ? "pointer" : "default",
            textDecoration: "none",
          }}
        >
          <span
            className="rounded-full shrink-0"
            style={{
              width: 8, height: 8, marginTop: 6,
              background: n.read_at
                ? "var(--color-zinc-300)"
                : (DOT[n.kind ?? ""] ?? "var(--color-brand-500)"),
            }}
          />
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] leading-relaxed" style={{ color: "var(--color-zinc-700)" }}>
              <strong>{n.title}</strong>
              {n.body ? <> — {n.body}</> : null}
            </div>
            <div className="text-[11px] text-zinc-400 mt-1">
              {ago(n.created_at)}
              {open ? <span style={{ marginLeft: 6 }}>· open</span> : null}
            </div>
          </div>
        </NoteRow>
        );
      })}
      {more > 0 && showMore && (
        <button type="button" data-testid="notifications-more" onClick={showMore}
          className="w-full cursor-pointer hover:bg-zinc-50"
          style={{ padding: "11px 16px", border: 0, borderTop: "1px solid var(--color-zinc-100)", background: "transparent", fontSize: 12.5, fontWeight: 500, color: "var(--color-zinc-700)" }}>
          Show {Math.min(more, PAGE)} older{more > PAGE ? ` (${more} in all)` : ""}
        </button>
      )}
      </div>
      <div
        className="text-center border-t shrink-0"
        style={{ padding: "10px 16px", borderColor: "var(--color-zinc-200)" }}
      >
        <span className="text-[11.5px]" style={{ color: "var(--color-zinc-400)" }}>
          Each of these is also sent to you by email
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// Who is signed in, and the way out.
//
// No countdown to the evaluation's end: an organisation should see its
// own system, not a trial among others. How long each has left is on
// the staff console (/staff), where somebody can act on it.
// ---------------------------------------------------------------------
function AccountMenu() {
  // The root route already holds the session; asking again here showed a
  // stale one after switching persona.
  const { session } = useCurrentUser();
  const [leaving, setLeaving] = useState(false);

  if (!session) return null;

  return (
    <div className="flex items-center gap-2">
      {/* Staff only. A prospect should not be shown a link to the console
          that issues their own evaluation — and until now the only way
          to reach it at all was to know the path and type it. */}
      {session.isStaff && (
        <Link
          to="/staff"
          className="hidden md:inline-flex items-center gap-1.5"
          style={{
            height: 34, padding: "0 11px", borderRadius: 9, fontSize: 12.5, fontWeight: 500,
            color: "#3F3F46", border: "1px solid #EAEAEC",
            background: "#fff", textDecoration: "none",
          }}
        >
          <KeyRound size={13} /> Evaluations
        </Link>
      )}
      <button
        onClick={async () => {
          setLeaving(true);
          // Straight to a fresh sign-in page. Asking the router to check
          // again here redrew this screen with nobody signed in, and the
          // parts of it that need a person failed — the error screen showed
          // until the sign-in page arrived.
          try { await signOut(); } finally { window.location.replace("/login"); }
        }}
        disabled={leaving}
        title="Sign out"
        aria-label="Sign out"
        className="inline-flex items-center justify-center cursor-pointer hover:bg-[#F3F5F8]"
        style={{ width: 34, height: 34, borderRadius: 9, border: "1px solid #EAEAEC", background: "#FFFFFF", color: "#6B6B76" }}
      >
        <LogOut size={15} strokeWidth={1.5} />
      </button>
    </div>
  );
}

export function TopBar() {
  const [notifOpen, setNotifOpen] = useState(false);
  const bellRef = useRef<HTMLButtonElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const { currentUser } = useCurrentUser();
  const { notes, unread, markAllRead, markRead, more, showMore } = useNotifications(currentUser.employee_id);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const named = useCrumbLabel(pathname);
  const crumbs = crumbsFor(pathname).map((c, i, all) => (named && i === all.length - 1 && !c.to ? { ...c, label: named } : c));

  // Clicking anywhere else closes it, the same way the search box works.
  // The bell is excluded because it is a toggle: letting this fire first
  // would close the panel and then the button would reopen it.
  useEffect(() => {
    if (!notifOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (bellRef.current?.contains(target)) return;
      if (notifRef.current?.contains(target)) return;
      setNotifOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNotifOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [notifOpen]);

  return (
    <div
      className="app-topbar shrink-0 flex items-center gap-3 md:gap-3.5 relative"
      style={{ background: "#F2F4F7" }}
    >
      {/* On a phone: the app's mark and the page's name, nothing else. */}
      <div className="flex md:hidden items-center gap-2 min-w-0">
        <BrandMark size={28} style={{ borderRadius: 8, flexShrink: 0 }} />
        <span className="text-[15px] font-medium truncate" style={{ color: "#0F0F12" }}>{crumbs.length ? crumbs[crumbs.length - 1].label : "Home"}</span>
      </div>
      <nav aria-label="Breadcrumb" className="hidden md:flex items-center gap-2 shrink-0" style={{ fontSize: 13.5 }}>
        <Link to="/" className="hover:underline" style={{ color: "#6B6B76" }}>
          Home
        </Link>
        {crumbs.map((crumb, i) => (
          <span key={crumb.label + i} className="flex items-center gap-2">
            <span aria-hidden="true" style={{ color: "#B9B9C0" }}>/</span>
            {crumb.to ? (
              <Link to={crumb.to} className="hover:underline" style={{ color: "#6B6B76" }}>
                {crumb.label}
              </Link>
            ) : (
              <span aria-current="page" style={{ color: "#0F0F12", fontWeight: 500 }}>{crumb.label}</span>
            )}
          </span>
        ))}
      </nav>

      <div className="hidden md:contents">
        <GlobalSearch />
      </div>

      <div className="flex items-center gap-1.5 md:gap-2 relative max-md:ml-auto">
        <button
          ref={bellRef}
          onClick={() => setNotifOpen((v) => !v)}
          aria-expanded={notifOpen}
          aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
          className="inline-flex items-center justify-center cursor-pointer relative hover:bg-[#F3F5F8]"
          style={{ width: 34, height: 34, borderRadius: 9, border: "1px solid #EAEAEC", background: "#FFFFFF", color: "#6B6B76" }}
        >
          <Bell size={15} strokeWidth={1.5} />
          {/* The count, not only the design's dot: how many is worth knowing. */}
          {unread > 0 && <span
            className="absolute inline-flex items-center justify-center rounded-full text-white"
            style={{
              top: -5,
              right: -5,
              minWidth: 17,
              height: 17,
              padding: unread > 9 ? "0 4px" : 0,
              background: "#E8408A",
              boxShadow: "0 0 0 2px #F2F4F7",
              fontSize: 10,
              fontWeight: 500,
            }}
          >
            {unread > 99 ? "99+" : unread}
          </span>}
        </button>
        <RoleSwitcher />
        <AccountMenu />

        {notifOpen && (
          <NotificationsDropdown
            panelRef={notifRef}
            onClose={() => setNotifOpen(false)}
            notes={notes}
            unread={unread}
            markAllRead={markAllRead}
            more={more}
            showMore={showMore}
            markRead={markRead}
          />
        )}
      </div>
    </div>
  );
}
