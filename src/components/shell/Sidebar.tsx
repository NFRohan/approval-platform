import { useEffect, useState, type SVGProps } from "react";
import { adminQueue } from "@/lib/admin-fn";
import { ADMIN_QUEUE_CHANGED } from "@/components/AdminQueue";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { signOut } from "@/lib/auth-fn";
import {
  LayoutDashboard,
  FileText,
  FileEdit,
  Clock,
  CheckCircle2,
  Layers,
  Activity,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  UserCog,
  Truck,
  Megaphone,
  Users,
  ShieldCheck,
  Network,
  BarChart3,
  FileSpreadsheet,
  Mail,
  Megaphone as CampaignIcon,
  type LucideIcon,
 Plug, ScrollText, CalendarDays, ListChecks, ClipboardList, FolderSearch, Gift } from "lucide-react";
import { useCurrentUser, type CurrentUser } from "@/contexts/CurrentUserContext";
import { db } from "@/lib/db";

// A check, for a system whose whole job is sign-off. What was here was
// the client's own letterform, which recolouring would not have fixed.
export function BrandMark({ size = 34, style }: { size?: number; style?: SVGProps<SVGSVGElement>["style"] }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" style={style} aria-label="Admin Services Portal">
      <rect width="100" height="100" rx="22" fill="#3A4FC0"/>
      <path d="M28 52 L44 68 L74 32" fill="none" stroke="#fff"
            strokeWidth="11" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  );
}

type Item = {
  id: string;
  label: string;
  Icon: LucideIcon;
  to?: string;
  toParams?: Record<string, string>;
  badge?: string;
  accent?: boolean;
  liveBadgeKey?: "pendingApprovals";
};
type Section = { section: string; items: Item[] };

const DASHBOARD: Item = { id: "dash", label: "Dashboard", Icon: LayoutDashboard, to: "/" };

type NavCtx = {
  pendingCount: number;
  isApprover: boolean;
  /** Departments the campaign forms are offered to (they follow a rename). */
  campaignDepartments?: string[];
  /** Divisions that own an ABC form (Compliance): they run the ABC Portal. */
  abcDepartments?: string[];
};

/** The approvals section, for anybody the chain actually asks. */
function approvalItems(ctx: NavCtx): Item[] {
  return [
    {
      id: "pending",
      label: "Pending Approvals",
      Icon: Clock,
      to: "/approvals",
      liveBadgeKey: "pendingApprovals",
      badge: ctx.pendingCount > 0 ? String(ctx.pendingCount) : undefined,
    },
    { id: "history", label: "Approval History", Icon: CheckCircle2, to: "/approvals/history" },
    { id: "delegate", label: "Delegation", Icon: UserCog, to: "/approvals/delegate" },
  ];
}

/** Raising something of your own. Approving is a job; it is not the only one. */
function ownRequestItems(ctx: NavCtx): Item[] {
  const items: Item[] = [
    { id: "available", label: "Available Forms", Icon: FileText, to: "/forms" },
    { id: "subs", label: "My Submissions", Icon: Layers, to: "/submissions" },
  ];
  return items;
}

const has = (sections: Section[], to: string) =>
  sections.some((s) => s.items.some((i) => i.to === to));

/**
 * The navigation for a persona, with three things guaranteed.
 *
 * The branches below were written per person, and being written per
 * person they were wrong for anybody they had not anticipated. Three
 * separate faults came out of that:
 *
 *   - only two branches listed the dashboard, so most personas could
 *     leave it with no route back short of the address bar;
 *   - the approvals section was gated on a hardcoded list of five ids,
 *     while the chain asks eight people. The Facilities Coordinator has
 *     a maintenance step waiting on him and the HR Business Partner
 *     approves leave — it had the screen that shows
 *     them, so those requests looked to everybody like they had vanished;
 *   - approvers had no way to raise anything of their own. Approving is
 *     a job, not a whole identity, and everybody takes leave.
 *
 * So the per-person branches decide the extras, and these three put back
 * whatever they left out. A sixth branch cannot reintroduce any of it.
 */
/** Who works the ABC Portal: the ABC forms' owning division, and administrators. */
export function abcAllowed(user: CurrentUser, ctx: { abcDepartments?: string[] }): boolean {
  const can = (p: string) => user.permissions.includes(p);
  return (ctx.abcDepartments ?? []).includes(user.department ?? "")
    || can("users.manage") || can("roles.manage");
}

function buildNav(user: CurrentUser, ctx: NavCtx): Section[] {
  let sections = buildNavFor(user, ctx);

  // Whoever the chain actually asks gets the screen that shows it.
  if (ctx.isApprover && !has(sections, "/approvals")) {
    sections = [{ section: "Approvals", items: approvalItems(ctx) }, ...sections];
  }

  // Anybody can raise a request of their own.
  if (!has(sections, "/submissions")) {
    sections = [...sections, { section: "My Requests", items: ownRequestItems(ctx) }];
  }

  if (!has(sections, "/")) {
    const [first, ...rest] = sections;
    sections = [{ ...first, items: [DASHBOARD, ...first.items] }, ...rest];
  }

  // What somebody may administer comes from their roles, not from who
  // they are. The builder is for whoever designs workflows or changes
  // their task settings; the rest are for whoever holds the permission.
  const can = (p: string) => user.permissions.includes(p);
  const designs = can("forms.build") || can("forms.settings");
  sections = sections
    .map((s) => ({ ...s, items: s.items.filter((i) => i.to !== "/builder" || designs) }))
    .filter((s) => s.items.length > 0);
  if (designs && !has(sections, "/builder")) {
    const [first, ...rest] = sections;
    sections = [{ ...first, items: [...first.items, { id: "builder", label: "Form Builder", Icon: FileEdit, to: "/builder" }] }, ...rest];
  }

  // Reports and analytics, for whoever reads them; campaigns, for them
  // and for the people who run and review campaigns.
  const insights: Item[] = [];
  if (can("reports.view") || can("reports.manage")) {
    insights.push({ id: "analytics", label: "Analytics", Icon: BarChart3, to: "/analytics" });
    insights.push({ id: "reports", label: "Reports", Icon: FileSpreadsheet, to: "/reports" });
  }
  // Campaigns, for oversight and for the departments the campaign forms are
  // offered to — read from the forms, not by name, so a renamed or merged
  // division keeps it.
  if (can("reports.view") || can("reports.manage") || (ctx.campaignDepartments ?? []).includes(user.department ?? "")) {
    insights.push({ id: "campaigns", label: "Campaigns", Icon: CampaignIcon, to: "/campaigns" });
  }
  // The ABC Portal is Compliance's desk (SOW v1.1, §2.1 "ABC Portal"):
  // for the division that owns the ABC forms, read from the forms so a
  // renamed division keeps it, and for administrators. Everybody else
  // declares from Available Forms like any other request.
  if (abcAllowed(user, ctx)) insights.unshift({ id: "abc", label: "ABC Portal", Icon: Gift, to: "/abc" });
  // Trackers are for everybody: the main one, and the ones kept for them.
  insights.push({ id: "trackers", label: "Trackers", Icon: ClipboardList, to: "/trackers" });
  insights.push({ id: "documents", label: "Documents", Icon: FolderSearch, to: "/documents" });
  if (insights.length) sections = [...sections, { section: "Insights", items: insights }];

  const admin: Item[] = [];
  if (can("users.manage") || can("users.approve")) admin.push({ id: "users", label: "Users", Icon: Users, to: "/admin/users" });
  if (can("roles.manage") || can("roles.approve")) admin.push({ id: "roles", label: "Roles", Icon: ShieldCheck, to: "/admin/roles" });
  if (can("org.manage")) admin.push({ id: "people", label: "People & Directory", Icon: Network, to: "/admin/people" });
  if (can("org.manage")) admin.push({ id: "calendar", label: "Working Calendar", Icon: CalendarDays, to: "/admin/calendar" });
  if (can("org.manage") || can("forms.settings")) admin.push({ id: "checklists", label: "Clearance Checklists", Icon: ListChecks, to: "/admin/checklists" });
  if (can("notifications.manage") || can("audit.view")) admin.push({ id: "email", label: "Email", Icon: Mail, to: "/admin/email" });
  if (can("integrations.manage") || can("audit.view")) admin.push({ id: "integrations", label: "Integrations", Icon: Plug, to: "/admin/integrations" });
  if (can("audit.view") || can("records.manage")) admin.push({ id: "audit", label: "Audit Centre", Icon: ScrollText, to: "/admin/audit" });
  if (can("audit.view") && !has(sections, "/activity")) admin.push({ id: "activity", label: "Activity Log", Icon: Activity, to: "/activity" });
  if (admin.length) sections = [...sections, { section: "Administration", items: admin }];

  return sections;
}

function buildNavFor(user: CurrentUser, ctx: NavCtx): Section[] {
  // HR Business Partner — Nadia
  if (user.employee_id === "EMP-0201") {
    return [
      {
        section: "Forms",
        items: [
          { id: "dash", label: "Dashboard", Icon: LayoutDashboard, to: "/" },
          { id: "builder", label: "Form Builder", Icon: FileEdit, to: "/builder" },
          { id: "published", label: "Published Forms", Icon: Layers, to: "/forms" },
        ],
      },
      {
        section: "Operations",
        items: [
          { id: "movement", label: "Movement Orders", Icon: Truck, to: "/movement-orders" },
          { id: "notices", label: "Notice Board", Icon: Megaphone, to: "/notices" },
        ],
      },
    ];
  }

  // Departing Employee — Ahmed
  if (user.employee_id === "EMP-2847") {
    const items: Item[] = [
      { id: "available", label: "Available Forms", Icon: FileText, to: "/forms" },
      { id: "subs", label: "My Submissions", Icon: Layers, to: "/submissions" },
    ];
    return [
      { section: "My Requests", items },
      {
        section: "Operations",
        items: [
          { id: "movement", label: "Movement Orders", Icon: Truck, to: "/movement-orders" },
          { id: "notices", label: "Notice Board", Icon: Megaphone, to: "/notices" },
        ],
      },
    ];
  }

  // Admin Officer — Farzana (approver + movement order admin)
  if (user.employee_id === "EMP-0445") {
    return [
      {
        section: "Approvals",
        items: [
          {
            id: "pending",
            label: "Pending Approvals",
            Icon: Clock,
            to: "/approvals",
            liveBadgeKey: "pendingApprovals",
            badge: ctx.pendingCount > 0 ? String(ctx.pendingCount) : undefined,
          },
          {
            id: "history",
            label: "Approval History",
            Icon: CheckCircle2,
            to: "/approvals/history",
          },
          {
            id: "delegate",
            label: "Delegation",
            Icon: UserCog,
            to: "/approvals/delegate",
          },
        ],
      },
      {
        section: "Operations",
        items: [
          { id: "movement", label: "Movement Orders", Icon: Truck, to: "/movement-orders" },
          { id: "notices", label: "Notice Board", Icon: Megaphone, to: "/notices" },
          { id: "activity", label: "Activity Log", Icon: Activity, to: "/activity" },
        ],
      },
    ];
  }

  // Approvers whose whole job is the chain. Anybody else the chain asks
  // gets the same section added back above; this branch only decides that
  // it comes first for them.
  if (["EMP-1134", "EMP-0312", "EMP-0600", "EMP-0700"].includes(user.employee_id)) {
    return [
      {
        section: "Approvals",
        items: [
          {
            id: "pending",
            label: "Pending Approvals",
            Icon: Clock,
            to: "/approvals",
            liveBadgeKey: "pendingApprovals",
            badge: ctx.pendingCount > 0 ? String(ctx.pendingCount) : undefined,
          },
          {
            id: "history",
            label: "Approval History",
            Icon: CheckCircle2,
            to: "/approvals/history",
          },
          {
            id: "delegate",
            label: "Delegation",
            Icon: UserCog,
            to: "/approvals/delegate",
          },
        ],
      },
      {
        section: "Operations",
        items: [
          { id: "movement", label: "Movement Orders", Icon: Truck, to: "/movement-orders" },
          { id: "notices", label: "Notice Board", Icon: Megaphone, to: "/notices" },
        ],
      },
    ];
  }

  // Fallback — general employees can submit movement orders
  return [
    {
      section: "General",
      items: [
        { id: "dash", label: "Dashboard", Icon: LayoutDashboard, to: "/" },
        { id: "movement", label: "Movement Orders", Icon: Truck, to: "/movement-orders" },
        { id: "notices", label: "Notice Board", Icon: Megaphone, to: "/notices" },
      ],
    },
  ];
}

/** The list a request's page was last reached from, for the sidebar's highlight. */
let lastList: "/approvals" | "/submissions" = "/submissions";

export function Sidebar({ defaultCollapsed = false, mobile = false }: { defaultCollapsed?: boolean; mobile?: boolean } = {}) {
  const [hover, setHover] = useState<string | null>(null);
  const [collapsedState, setCollapsed] = useState(defaultCollapsed);
  // In the phone's drawer the menu is always open, and fills it.
  const collapsed = mobile ? false : collapsedState;
  const [leaving, setLeaving] = useState(false);
  const { currentUser } = useCurrentUser();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  const [pendingCount, setPendingCount] = useState(0);
  const [isApprover, setIsApprover] = useState(false);
  const [campaignDepartments, setCampaignDepartments] = useState<string[]>([]);
  const [abcDepartments, setAbcDepartments] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    void db.from("form_templates").select("name, audience_departments, owner_department, keywords, status")
      .then(({ data }) => {
        if (!alive) return;
        const rows = (data ?? []) as { name: string; audience_departments: string[] | null; owner_department: string | null; keywords: string[] | null; status: string }[];
        const set = new Set<string>();
        for (const r of rows.filter((x) => /campaign/i.test(x.name))) for (const d of r.audience_departments ?? []) set.add(d);
        setCampaignDepartments([...set]);
        // The ABC forms' owning division (Compliance) runs the portal.
        const abc = new Set<string>();
        for (const r of rows) if (r.status === "published" && (r.keywords ?? []).some((k) => k.trim().toLowerCase() === "abc") && r.owner_department) abc.add(r.owner_department);
        setAbcDepartments([...abc]);
      });
    return () => { alive = false; };
  }, [currentUser.employee_id]);

  // Whether somebody approves anything is a question about the data, not
  // a list of ids kept in the interface. That list named five people; the
  // rules name eight, so three of them could not see their own queue.
  useEffect(() => {
    let alive = true;
    (async () => {
      const [{ count: steps }, { data: ruled }, { data: slabbed }] = await Promise.all([
        db.from("approval_requests").select("id", { count: "exact", head: true })
          .eq("approver_user_id", currentUser.employee_id),
        db.from("approval_rules").select("id")
          .eq("approver_user_id", currentUser.employee_id).limit(1),
        db.from("approval_slabs").select("id")
          .eq("approver_user_id", currentUser.employee_id).limit(1),
      ]);
      if (!alive) return;
      // Named in a rule counts even before anything has reached them —
      // otherwise a new approver's queue is hidden until it is too late.
      setIsApprover((steps ?? 0) > 0 || (ruled ?? []).length > 0 || (slabbed ?? []).length > 0);
    })();
    return () => { alive = false; };
  }, [currentUser.employee_id]);

  // Live pending approval count.
  useEffect(() => {
    let active = true;
    const fetchCount = async () => {
      const { count } = await db
        .from("approval_requests")
        .select("id", { count: "exact", head: true })
        .eq("approver_user_id", currentUser.employee_id)
        .eq("status", "pending");
      if (active) setPendingCount(count ?? 0);
    };
    fetchCount();

    const channel = db
      .channel(`sidebar-approvals-${currentUser.employee_id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "approval_requests",
          filter: `approver_user_id=eq.${currentUser.employee_id}`,
        },
        () => {
          fetchCount();
        },
      )
      .subscribe();

    return () => {
      active = false;
      db.removeChannel(channel);
    };
  }, [currentUser.employee_id]);

  // What waits on them as an administrator: accounts, profiles, roles,
  // report columns (public.admin_queue). Counted with their steps, and
  // reason enough to show the queue to somebody no route names.
  const decides = ["users.approve", "roles.approve", "reports.manage"].some((p) => currentUser.permissions.includes(p));
  const [adminCount, setAdminCount] = useState(0);
  useEffect(() => {
    if (!decides) { setAdminCount(0); return; }
    let alive = true;
    const fetchAdmin = async () => {
      const r = await adminQueue();
      if (alive && r.ok) setAdminCount(r.items.length);
    };
    void fetchAdmin();
    const every = window.setInterval(fetchAdmin, 60_000);
    window.addEventListener(ADMIN_QUEUE_CHANGED, fetchAdmin);
    return () => { alive = false; window.clearInterval(every); window.removeEventListener(ADMIN_QUEUE_CHANGED, fetchAdmin); };
  }, [currentUser.employee_id, decides]);

  const nav = buildNav(currentUser, { pendingCount: pendingCount + adminCount, isApprover: isApprover || adminCount > 0, campaignDepartments, abcDepartments });

  if (pathname === "/approvals" || pathname.startsWith("/approvals/")) lastList = "/approvals";
  else if (pathname.startsWith("/submissions") || pathname === "/") lastList = "/submissions";
  const cameFrom = lastList;
  const isActive = (to?: string) => {
    if (!to) return false;
    if (to === "/") return pathname === "/";
    // A request's own page belongs to the list it was opened from: an
    // approver who opened it from the queue is still in Approvals.
    const onStatus = pathname.startsWith("/status/") || pathname.startsWith("/certificate/");
    if (to === "/approvals") return pathname === "/approvals" || (onStatus && cameFrom === "/approvals");
    if (to === "/submissions") return pathname.startsWith("/submissions") || (onStatus && cameFrom !== "/approvals");
    if (to.includes("$")) {
      const base = to.split("/$")[0];
      return pathname.startsWith(base);
    }
    return pathname === to || pathname.startsWith(to + "/");
  };

  // The design's sidebar (docs/design): a deep navy gradient, sections in
  // sentence case, roomy rows with the current one lifted, the person at
  // the foot in a card of their own.
  const W = mobile ? "100%" : collapsed ? 64 : 272;
  return (
    <aside
      className="shrink-0 flex flex-col h-full text-white transition-all"
      style={{
        width: W,
        background: "radial-gradient(120% 45% at 0% 0%, rgba(120,150,220,0.13) 0%, rgba(120,150,220,0) 60%), linear-gradient(180deg, #151B26 0%, #0F141D 55%, #0B0F16 100%)",
        padding: collapsed ? "18px 10px 16px" : "18px 14px 16px 16px",
        gap: 18,
        boxSizing: "border-box",
        paddingTop: mobile ? "calc(18px + env(safe-area-inset-top))" : undefined,
        paddingBottom: mobile ? "calc(16px + env(safe-area-inset-bottom))" : undefined,
      }}
    >
      {/* the portal, and the way to fold the menu away */}
      <div className="flex items-center" style={{ gap: 4, justifyContent: collapsed ? "center" : "space-between", flexDirection: collapsed ? "column" : "row" }}>
        <div className="flex items-center min-w-0" style={{ gap: 10, height: 44, padding: collapsed ? 0 : "0 8px", flex: collapsed ? undefined : 1 }}>
          <span aria-hidden="true" style={{ width: 28, height: 28, borderRadius: 8, background: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#0F141D" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
          </span>
          {!collapsed && (
            <span className="flex flex-col min-w-0" style={{ lineHeight: 1.3 }}>
              <span className="truncate" style={{ fontSize: 14, fontWeight: 500, color: "#FFFFFF" }}>Admin Portal</span>
              <span className="truncate" style={{ fontSize: 12.5, color: "#8E9AAF" }}>Internal Services</span>
            </span>
          )}
        </div>
        {!mobile && (
          <button
            onClick={() => setCollapsed(!collapsed)}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="inline-flex items-center justify-center cursor-pointer shrink-0 hover:bg-white/5"
            style={{ width: 32, height: 32, borderRadius: 8, color: "#8E9AAF", border: "none", background: "transparent" }}
          >
            {collapsed ? <PanelLeftOpen size={15} strokeWidth={1.5} /> : <PanelLeftClose size={15} strokeWidth={1.5} />}
          </button>
        )}
      </div>

      {/* nav */}
      <nav className="scroll-thin scroll-dark flex-1 overflow-auto flex flex-col" style={{ gap: 18, margin: "0 -4px", padding: "0 4px" }} aria-label="Main">
        {nav.map((sec) => (
          <div key={sec.section} className="flex flex-col" style={{ gap: 1 }}>
            {!collapsed && (
              <div style={{ fontSize: 12.5, color: "#8E9AAF", padding: "0 10px 6px" }}>{sec.section}</div>
            )}
            {sec.items.map((it) => {
              const active = isActive(it.to);
              const isHover = hover === it.id;
              return (
                <button
                  key={it.id}
                  title={collapsed ? it.label : undefined}
                  aria-current={active ? "page" : undefined}
                  onMouseEnter={() => setHover(it.id)}
                  onMouseLeave={() => setHover(null)}
                  onClick={() => {
                    if (!it.to) return;
                    if (it.toParams) {
                      navigate({ to: it.to as any, params: it.toParams as any });
                    } else {
                      navigate({ to: it.to });
                    }
                  }}
                  className="w-full box-border flex items-center cursor-pointer transition-colors"
                  style={{
                    gap: 10,
                    height: 34,
                    flexShrink: 0,
                    padding: collapsed ? 0 : "0 10px",
                    justifyContent: collapsed ? "center" : "flex-start",
                    borderRadius: 8,
                    border: "none",
                    fontSize: 14,
                    fontWeight: active ? 500 : 400,
                    color: active || isHover ? "#FFFFFF" : "#CDD5E1",
                    background: active ? "rgba(255,255,255,0.10)" : isHover ? "rgba(255,255,255,0.05)" : "transparent",
                    boxShadow: active ? "inset 0 0 0 1px rgba(255,255,255,0.07)" : "none",
                    position: "relative",
                  }}
                >
                  <span className="inline-flex shrink-0" style={{ color: active ? "#FFFFFF" : "#8794AB" }}>
                    <it.Icon size={15} strokeWidth={1.5} />
                  </span>
                  {!collapsed && <span className="truncate" style={{ flex: 1, textAlign: "left" }}>{it.label}</span>}
                  {it.badge && (
                    <span
                      style={collapsed
                        ? { position: "absolute", top: 4, right: 10, width: 7, height: 7, borderRadius: "50%", background: "#6476F2" }
                        : { minWidth: 20, height: 20, boxSizing: "border-box", padding: "0 6px", borderRadius: 10, background: "#6476F2", color: "#FFFFFF", fontSize: 11.5, fontWeight: 500, display: "flex", alignItems: "center", justifyContent: "center" }}
                    >
                      {collapsed ? null : it.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* who is signed in, and the way out */}
      <div
        className="flex items-center"
        style={{
          gap: 10,
          padding: collapsed ? "8px 0" : 8,
          borderRadius: 12,
          background: collapsed ? "transparent" : "rgba(255,255,255,0.06)",
          boxShadow: collapsed ? "none" : "inset 0 0 0 1px rgba(255,255,255,0.08)",
          justifyContent: collapsed ? "center" : "flex-start",
        }}
      >
        <span style={{ width: 30, height: 30, borderRadius: "50%", background: "rgba(255,255,255,0.12)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11.5, fontWeight: 500, color: "#E6EAF0", flexShrink: 0 }}>
          {currentUser.initials}
        </span>
        {!collapsed && (
          <>
            <div className="min-w-0 flex-1" style={{ lineHeight: 1.35 }}>
              <div className="truncate" style={{ fontSize: 14, fontWeight: 500, color: "#FFFFFF" }}>{currentUser.name}</div>
              <div className="truncate" style={{ fontSize: 12.5, color: "#8E9AAF" }}>{currentUser.designation}</div>
            </div>
            <button
              title="Logout"
              aria-label="Sign out"
              onClick={async () => {
                setLeaving(true);
                try { await signOut(); } finally { window.location.replace("/login"); }
              }}
              disabled={leaving}
              className="inline-flex items-center justify-center cursor-pointer hover:bg-white/5"
              style={{ width: 30, height: 30, borderRadius: 8, border: "none", background: "transparent", opacity: leaving ? 0.5 : 1, color: "#8E9AAF" }}
            >
              <LogOut size={15} strokeWidth={1.5} />
            </button>
          </>
        )}
      </div>
    </aside>
  );
}
