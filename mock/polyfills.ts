// What the server code expects of Node, set before anything else loads.
import { Buffer } from 'buffer';

const g = globalThis as any;
g.Buffer = Buffer;
g.global = g;
g.process = {
  env: {
    NODE_ENV: 'production',
    AMS_MOCK: '1',
    // Never dialled: the pg stand-in talks to Postgres in the page.
    DATABASE_URL: 'postgres://localhost/mock',
    // Never time the administrator out of a design file.
    SESSION_IDLE_SECONDS: String(60 * 60 * 24 * 365),
    APP_URL: location.origin === 'null' ? 'https://ams.example' : location.origin,
    JWT_SECRET: 'mock-only-not-a-secret-mock-only-not-a-secret',
  },
  cwd: () => '/',
  platform: 'browser',
  version: 'v22.0.0',
  versions: {},
  nextTick: (fn: (...a: unknown[]) => void, ...a: unknown[]) => queueMicrotask(() => fn(...a)),
  on: () => {},
  emitWarning: () => {},
  hrtime: Object.assign(() => [0, 0], { bigint: () => BigInt(Math.round(performance.now() * 1e6)) }),
  memoryUsage: () => ({ rss: 0, heapUsed: 0, heapTotal: 0 }),
  uptime: () => performance.now() / 1000,
};

// No offline worker or push: the page is the whole app, and there is no
// sw.js beside it. Without serviceWorker the app skips both.
try { delete (Navigator.prototype as any).serviceWorker; } catch { /* stays; registering just fails */ }
