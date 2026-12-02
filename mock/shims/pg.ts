// The pg driver, over Postgres running in the page (PGlite).
//
// PGlite is one connection, so the pool hands out one client at a time:
// a client is a transaction in progress, and a second request must wait
// for it, as it would on a server with a pool of one (which the test
// walks run, so the server code is known to be safe with it).

import type { PGlite } from '@electric-sql/pglite';

let db: PGlite | null = null;
export function attach(instance: PGlite) { db = instance; }

let held: Promise<void> = Promise.resolve();
function acquire(): Promise<() => void> {
  let release!: () => void;
  const next = new Promise<void>((r) => (release = r));
  const ready = held.then(() => release);
  held = held.then(() => next);
  return ready;
}

type Result = { rows: any[]; rowCount: number; fields: { name: string; dataTypeID: number }[]; command?: string };

async function run(text: string | { text: string; values?: unknown[] }, values?: unknown[]): Promise<Result> {
  if (!db) throw new Error('the database is not ready');
  const sql = typeof text === 'string' ? text : text.text;
  const params = (typeof text === 'string' ? values : text.values ?? values) ?? [];
  const norm = params.map((v) => (v instanceof Date ? v.toISOString() : v));
  if (norm.length === 0) {
    // A batch of statements (the session preamble) goes as one, like pg's simple protocol.
    const all = await db.exec(sql);
    const last = all[all.length - 1] ?? { rows: [], fields: [] };
    return { rows: last.rows, rowCount: last.affectedRows ?? last.rows.length, fields: last.fields as any };
  }
  const r = await db.query(sql, norm);
  return { rows: r.rows as any[], rowCount: r.affectedRows ?? r.rows.length, fields: r.fields as any };
}

class Client {
  private release_: (() => void) | null;
  constructor(release: () => void) { this.release_ = release; }
  query(text: any, values?: unknown[]) { return run(text, values); }
  release() { const r = this.release_; this.release_ = null; r?.(); }
  on() { return this; }
}

class Pool {
  constructor(_opts?: unknown) {}
  async connect() { return new Client(await acquire()); }
  async query(text: any, values?: unknown[]) {
    const release = await acquire();
    try { return await run(text, values); } finally { release(); }
  }
  on() { return this; }
  async end() {}
}

const types = {
  builtins: { DATE: 1082, TIMESTAMP: 1114, TIMESTAMPTZ: 1184, INT8: 20, NUMERIC: 1700 },
  setTypeParser() {},
  getTypeParser() { return (v: string) => v; },
};

export { Pool, Client, types };
export default { Pool, Client, types };
