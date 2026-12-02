// The session, without cookies: the mock is always the administrator.
// Built once at start-up by the same code that signs somebody in, then
// held here. A persona switch or a password change replaces it, as the
// cookie would be replaced.

import type { Session } from '@/server/auth';

let current: Session | null = null;
export function setMockSession(s: Session) { current = s; }

export async function sessionFromCookie(): Promise<Session | null> { return current; }
export async function liveSession(_opts: { touch?: boolean } = {}): Promise<Session | null> { return current; }
export async function issueSession(session: Session): Promise<void> {
  current = { ...session, canSwitch: false };
}
