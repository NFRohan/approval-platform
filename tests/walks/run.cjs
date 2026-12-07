// Runs the browser walks in parallel and prints a line per walk.
//   npm run walks                 every walk but the skipped ones below
//   npm run walks -- e2e5 qa_ops_a   just these
// WALK_JOBS (default 10) walks at once. Build first (npm run build).
const { spawn } = require('child_process'); const fs = require('fs'); const path = require('path');
const W = process.env.REPO_DIR ? path.join(process.env.REPO_DIR, 'tests', 'walks') : __dirname;
const head = fs.readFileSync(path.join(W, 'harness_head.mjs'), 'utf8');
// Left out of a full run: the phone (not shown, 7 Dec 2026) and the mail
// server walks (they need a mail server). Name them to run them.
const SKIP = new Set(['e2e17', 'e2e23', 'e2e4', 'e2e4r', 'sweep', 'dbg.capture']);
const names = process.argv.slice(2).length ? process.argv.slice(2)
  : fs.readdirSync(W).filter((f) => f.endsWith('_body.mjs')).map((f) => f.replace('_body.mjs', '')).filter((n) => !SKIP.has(n)).sort(); const q = [...names]; const res = {};
async function one(n) {
  fs.writeFileSync(path.join(W, n + '.run.mjs'), head + '\n' + fs.readFileSync(path.join(W, n + '_body.mjs'), 'utf8'));
  await new Promise((r) => { const c = spawn(process.execPath, [n + '.run.mjs'], { cwd: W, env: n === 'idle' ? { ...process.env, SESSION_IDLE_SECONDS: '20' } : n === 'e2e40' ? { ...process.env, RATE_SIGNIN: '4', RATE_API: '5' } : process.env }); let o = ''; c.stdout.on('data', (d) => (o += d)); c.stderr.on('data', (d) => (o += d)); c.on('close', (code) => { res[n] = { o, code }; r(); }); });
}
Promise.all(Array.from({ length: Number(process.env.WALK_JOBS || 10) }, async () => { while (q.length) await one(q.shift()); })).then(() => {
  for (const n of names) {
    const { o, code } = res[n];
    const p = (o.match(/^PASS/mg) || []).length;
    const f = o.split('\n').filter((l) => l.startsWith('FAIL'));
    // A walk that ends early never reaches its last check.
    const crashed = /triggerUncaughtException|TimeoutError|Error: /.test(o) && !/^(PASS|FAIL)  no page errors/m.test(o);
    console.log(`== ${n}: ${p} pass, ${f.length} fail${crashed ? '  CRASHED' : ''}${code && !f.length && !crashed ? `  exit ${code}` : ''}`);
    f.forEach((l) => console.log('  ' + l.slice(0, 300)));
    if (crashed) console.log(o.split('\n').filter((l) => /Error|waiting for/.test(l)).slice(0, 3).map((l) => '  ' + l.slice(0, 200)).join('\n'));
    if (!p && !f.length) console.log(o.slice(-500));
  }
});
