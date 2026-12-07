// A local database for end-to-end checks: PGlite with every migration,
// one minted evaluation, and a socket for the app's pg driver.
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { randomBytes, scrypt as scryptCb, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

// The repository root, wherever it is checked out.
export const REPO = fileURLToPath(new URL('../../', import.meta.url)).replace(/\\/g, '/');
export const USER = 'local.qa';
export const PASS = 'local-qa-password-1';

const scrypt = promisify(scryptCb);
async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64);
  return ['scrypt', salt.toString('hex'), derived.toString('hex')].join('$');
}

// The migrated, provisioned database is built once and kept as a snapshot
// (tests/walks/.dbcache), keyed by the SQL files and this file: each walk
// loads it instead of replaying every migration. DBCACHE=0 builds afresh.
const CACHE = REPO + 'tests/walks/.dbcache/';

async function buildDb(sqlFiles) {
  const db = new PGlite();
  for (const f of sqlFiles) await db.exec(readFileSync(REPO + 'db/' + f, 'utf8'));
  await db.exec(`select set_config('app.is_staff', 'true', false)`);
  const { rows } = await db.query(
    `select * from app.provision_demo($1, $2, $3, $4::interval)`,
    ['Local QA', USER, await hashPassword(PASS), '3 days'],
  );
  await db.exec(`select set_config('app.is_staff', 'false', false)`);
  // What provisioning left set on this session (the tenant, the user): a
  // snapshot loads into a fresh session, so these are put back by hand.
  const { rows: [cfg] } = await db.query(`select current_setting('app.tenant_id', true) t, current_setting('app.user_id', true) u`);
  return { db, tenant: rows[0].tenant_id, session: { t: cfg.t ?? '', u: cfg.u ?? '' } };
}

export async function startLocalDb() {
  const sqlFiles = readdirSync(REPO + 'db').filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
  const h = createHash('sha256');
  for (const f of sqlFiles) h.update(f).update(readFileSync(REPO + 'db/' + f));
  h.update(readFileSync(new URL(import.meta.url)));
  const key = h.digest('hex').slice(0, 16);
  let db, tenant;
  if (process.env.DBCACHE !== '0' && existsSync(CACHE + key + '.tar') && existsSync(CACHE + key + '.json')) {
    db = new PGlite({ loadDataDir: new Blob([readFileSync(CACHE + key + '.tar')]) });
    const meta = JSON.parse(readFileSync(CACHE + key + '.json', 'utf8'));
    tenant = meta.tenant;
    await db.query(`select set_config('app.tenant_id', $1, false), set_config('app.user_id', $2, false)`, [meta.session?.t ?? '', meta.session?.u ?? '']);
  } else {
    let session;
    ({ db, tenant, session } = await buildDb(sqlFiles));
    if (process.env.DBCACHE !== '0') {
      // Written to a temporary name and renamed, so walks starting together never read half a file.
      mkdirSync(CACHE, { recursive: true });
      const tmp = CACHE + key + '.' + process.pid;
      writeFileSync(tmp + '.tar', Buffer.from(await (await db.dumpDataDir('none')).arrayBuffer()));
      writeFileSync(tmp + '.json', JSON.stringify({ tenant, session }));
      renameSync(tmp + '.tar', CACHE + key + '.tar');
      renameSync(tmp + '.json', CACHE + key + '.json');
    }
  }

  const port = await new Promise((res) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
  });
  const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1' });
  await server.start();
  return { db, tenant, url: `postgres://postgres@127.0.0.1:${port}/postgres`, stop: () => server.stop() };
}
