// The mock: the real frontend, with its server running in the page over
// Postgres in WebAssembly, signed in as the administrator. Nothing
// leaves the page; reloading starts again from the staged demo.
import './polyfills';
import '../src/styles.css';
import '../src/redesign.css';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { createRouter, createHashHistory, RouterProvider } from '@tanstack/react-router';
import { PGlite, types } from '@electric-sql/pglite';
import { attach, Pool } from 'pg';
import { setMockSession } from '@/server/session';
import { accountById, buildSession } from '@/server/identity';
import { routeTree } from '../src/routeTree.gen';
import { PendingBar } from '@/components/shell/PendingBar';
import { installServerRoutes } from './server-routes';
import { installScreens } from './screens';

const status = (t: string) => { const el = document.getElementById('mock-boot-status'); if (el) el.textContent = t; };

/** An asset the packer inlined (gzip, base64), or the file beside the page. */
async function asset(name: string): Promise<Uint8Array> {
  const el = document.getElementById('mock-asset-' + name.replace(/\W/g, '-'));
  if (el?.textContent) {
    const raw = Uint8Array.from(atob(el.textContent.trim()), (c) => c.charCodeAt(0));
    if (el.getAttribute('data-gzip') !== '1') return raw;
    const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const res = await fetch('./' + name);
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

async function boot() {
  status('Starting the database…');
  const [wasm, fsData, pgdata, whoBytes] = await Promise.all([
    asset('pglite.wasm'), asset('pglite.data'), asset('pgdata.tgz'), asset('who.json'),
  ]);
  const who = JSON.parse(new TextDecoder().decode(whoBytes)) as { tenant: string; userId: string; employeeId: string };
  const db = await PGlite.create({
    wasmModule: await WebAssembly.compile(wasm),
    fsBundle: new Blob([fsData]),
    loadDataDir: new File([pgdata], 'pgdata.tgz', { type: 'application/x-gzip' }),
    // As node-postgres hands them over: big integers, numerics and dates as text.
    parsers: { [types.INT8]: (v: string) => v, [types.NUMERIC]: (v: string) => v, [types.DATE]: (v: string) => v },
  });
  attach(db);

  status('Signing in as the administrator…');
  const client = await new Pool().connect();
  try {
    const row = await accountById(client as any, who.userId);
    if (!row) throw new Error('the evaluation login is missing from the mock data');
    const s = await buildSession(client as any, row, { persona: who.employeeId, mfa: true, mustChangePassword: false });
    setMockSession({ ...s, canSwitch: false });
  } finally {
    client.release();
  }

  status('Opening…');
  const router = createRouter({
    routeTree,
    history: createHashHistory(),
    context: {},
    scrollRestoration: true,
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0,
  });
  // The real root renders the whole document (<html>, <head>); in a page
  // that already has one it renders only its content.
  (router.routeTree.options as any).shellComponent = ({ children }: { children: ReactNode }) => (<><PendingBar />{children}</>);

  installServerRoutes(router);

  document.getElementById('mock-boot')?.remove();
  void installScreens(who.tenant, (path) => router.navigate({ href: path }));
  createRoot(document.getElementById('root')!).render(
    <RouterProvider router={router} />,
  );
}

boot().catch((e) => {
  console.error(e);
  status('The mock could not start: ' + (e instanceof Error ? e.message : String(e)));
});
