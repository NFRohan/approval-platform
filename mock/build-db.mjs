// =====================================================================
// The mock's database: every migration, the bKash evaluation staged for
// the demo, saved as one compressed PGlite data directory. The mock
// page loads it into Postgres running in the browser, so every screen
// and every journey works against the same data the demo shows.
//
//   node mock/build-db.mjs   ->  mock/.out/pgdata.tgz, mock/.out/who.json
// =====================================================================

import { mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { startLocalDb, REPO, USER } from '../tests/walks/localdb.mjs';

const OUT = REPO + 'mock/.out/';
mkdirSync(OUT, { recursive: true });

const local = await startLocalDb();
const { db, tenant } = local;
const exec = (sql) => db.exec(sql);
const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];

await exec(`select set_config('app.is_staff', 'true', false)`);
await db.query(`update public.tenants set name = 'bKash' where id = $1`, [tenant]);
await db.query(`select app.localise_names($1)`, [tenant]);
const { slug } = await one(`select slug from public.tenants where id = $1`, [tenant]);

// The same staging the demo runs: requests part way through, overdue,
// escalated, completed.
await new Promise((res, rej) => {
  const c = spawn(process.execPath, [REPO + 'scripts/stage-demo.mjs', slug], {
    env: { ...process.env, DATABASE_URL: local.url, DIRECT_URL: '' } });
  let o = ''; c.stdout.on('data', (d) => (o += d)); c.stderr.on('data', (d) => (o += d));
  c.on('close', (code) => (code === 0 ? res() : rej(new Error('staging failed\n' + o.slice(-2000)))));
});

// A column change waiting for an administrator, and a draft somebody
// started and has not finished: things an admin's screens should show.
await exec(`begin;
  select set_config('app.tenant_id', '${tenant}', true), set_config('app.employee_id', 'EMP-0830', true),
         set_config('app.role', 'admin', true), set_config('app.mfa', 'true', true);
  select public.request_report_change(t.id, t.columns || array['priority'], 'For the monthly compliance pack')
    from public.report_templates t where t.tenant_id = '${tenant}' and t.name = 'Missed deadlines';
  commit;`);
await exec(`begin;
  select set_config('app.tenant_id', '${tenant}', true), set_config('app.employee_id', 'EMP-2847', true), set_config('app.role', 'admin', true);
  select public.copy_submission(s.id, 'EMP-2847') from public.form_submissions s
   join public.form_templates f on f.id = s.form_template_id
   where s.tenant_id = '${tenant}' and s.submitted_by = 'EMP-2847' and f.name = 'Travel & Expense Reimbursement' and s.status <> 'draft' limit 1;
  commit;`);

// An evaluation runs out after days; the mock should not.
await db.query(`update public.tenants set expires_at = now() + interval '10 years' where id = $1`, [tenant]);
await exec(`select set_config('app.is_staff', 'false', false)`);

const login = await one(`select id from public.app_users where tenant_id = $1 and username = $2`, [tenant, USER]);
writeFileSync(OUT + 'who.json', JSON.stringify({ tenant, userId: login.id, employeeId: 'EMP-0445', builtAt: new Date().toISOString() }));

await local.stop();
// Smaller to carry: dead rows from staging gone, and the login named as the demo's.
await db.query(`update public.app_users set username = 'bkash.eval' where id = $1`, [login.id]);
await exec('vacuum full');
await exec('checkpoint');
// Only the log from the last checkpoint on is needed to start; the rest
// of pg_wal is old segments kept for reuse, most of the snapshot's size.
const wal = await one(`select pg_walfile_name(c.redo_lsn) as redo, pg_walfile_name(pg_current_wal_insert_lsn()) as cur
                         from pg_control_checkpoint() c`);
const dump = await db.dumpDataDir('none');
const tar = Buffer.from(await dump.arrayBuffer());
const kept = [];
let dropped = 0;
for (let off = 0; off + 512 <= tar.length;) {
  const head = tar.subarray(off, off + 512);
  if (head.every((x) => x === 0)) break;
  const name = head.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '');
  const size = parseInt(head.subarray(124, 136).toString('utf8').replace(/\0.*$/s, '').trim() || '0', 8);
  const end = off + 512 + Math.ceil(size / 512) * 512;
  const seg = /pg_wal\/([0-9A-F]{24})$/.exec(name)?.[1];
  if (seg && (seg < wal.redo || seg > wal.cur)) dropped++;
  else kept.push(tar.subarray(off, end));
  off = end;
}
kept.push(Buffer.alloc(1024));
const gz = gzipSync(Buffer.concat(kept), { level: 9 });
writeFileSync(OUT + 'pgdata.tgz', gz);
console.log('pgdata.tgz', Math.round(gz.length / 1024), 'KB; dropped', dropped, 'old log segments; tenant', tenant);
await db.close();

// The engine itself, from the same PGlite the data was made with.
for (const f of ['pglite.wasm', 'pglite.data']) copyFileSync(REPO + 'node_modules/@electric-sql/pglite/dist/' + f, OUT + f);
