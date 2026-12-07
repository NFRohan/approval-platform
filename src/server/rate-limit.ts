// =====================================================================
// Rate limiting: a fixed window per key (an address, an API key).
//
// Kept in this server's memory: one VM process here, which is what it
// protects. Behind several instances each counts on its own, which still
// bounds a flood; a shared store would make it exact.
//
// Limits are set by environment; the defaults are generous on purpose, so
// only a real flood meets them (an ordinary session, or a demo, never does):
//   RATE_SIGNIN   sign-in attempts per address per 5 minutes   (200)
//   RATE_API      /api/v1 requests per key per minute          (3000)
//   RATE_INBOUND  inbound mail webhook calls per address/minute (600)
// =====================================================================

type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

export type Verdict = { ok: true } | { ok: false; retryAfter: number };

/** Counts one request against `key`; refuses once `limit` is reached inside the window. */
export function hit(key: string, limit: number, windowMs: number): Verdict {
  const now = Date.now();
  // Forget expired windows now and then, so the map stays small.
  if (buckets.size > 5000) for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true };
  }
  if (b.count >= limit) return { ok: false, retryAfter: Math.max(1, Math.ceil((b.resetAt - now) / 1000)) };
  b.count++;
  return { ok: true };
}

const num = (v: string | undefined, d: number) => (Number(v) > 0 ? Number(v) : d);
export const LIMITS = {
  signin: () => ({ limit: num(process.env.RATE_SIGNIN, 200), windowMs: 5 * 60_000 }),
  api: () => ({ limit: num(process.env.RATE_API, 3000), windowMs: 60_000 }),
  inbound: () => ({ limit: num(process.env.RATE_INBOUND, 600), windowMs: 60_000 }),
};

/** The caller's address: the first hop a proxy recorded, else what is known. */
export function clientIp(headers: Headers | { get(name: string): string | null | undefined }, fallback?: string | null): string {
  return (headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || headers.get('x-real-ip') || fallback || 'unknown';
}

/** A 429 for a route handler. */
export function tooMany(retryAfter: number, message = 'Too many requests. Try again shortly.'): Response {
  return new Response(JSON.stringify({ error: message, retry_after: retryAfter }), {
    status: 429,
    headers: { 'content-type': 'application/json', 'retry-after': String(retryAfter) },
  });
}
