// =====================================================================
// Areas switched off, not deleted.
//
// The Notice Board and Movement Orders were in SOW v1.0's Admin Services
// portal; v1.1, the one bid on, drops that portal (7 Dec 2026). Their code,
// data and routes stay; while HIDDEN is true they are out of the sidebar,
// search and the approval lists, and their pages send you to the dashboard.
// Set an entry to false to bring the area back.
//
// The browser walks still test them: they set the cookie ams_show_hidden=1,
// which lifts the switch in that browser only.
// =====================================================================

export const HIDDEN = {
  notices: true,
  movementOrders: true,
} as const;

/** The routes each hidden area owns. */
const ROUTES: Record<keyof typeof HIDDEN, string[]> = {
  notices: ["/notices"],
  movementOrders: ["/movement-orders"],
};

/** The walks' escape hatch (browser only; the server always hides). */
export function showHidden(): boolean {
  return typeof document !== "undefined" && /(?:^|;\s*)ams_show_hidden=1(?:;|$)/.test(document.cookie);
}

export function areaOff(area: keyof typeof HIDDEN): boolean {
  return HIDDEN[area] && !showHidden();
}

/** Is this path inside a hidden area? */
export function routeOff(path: string): boolean {
  return !showHidden() && routeHidden(path);
}

/**
 * The same, ignoring the walks' cookie: what the server renders. Components
 * use this first and lift it after mount, so the two renders agree.
 */
export function routeHidden(path: string): boolean {
  return (Object.keys(HIDDEN) as (keyof typeof HIDDEN)[]).some(
    (a) => HIDDEN[a] && ROUTES[a].some((r) => path === r || path.startsWith(r + "/")),
  );
}

/**
 * Leave out approval steps for hidden areas (a notice's steps) from a
 * query on approval_requests. Movement orders have their own review, not
 * approval steps.
 */
export function withoutHiddenSteps<Q extends { is: (col: string, val: null) => Q }>(q: Q): Q {
  return areaOff("notices") ? q.is("notice_id", null) : q;
}
