// The mock build: the app's routes and components as a single-page app,
// with the server modules swapped for in-page stand-ins (mock/shims).
//   npx vite build --config mock/vite.config.mjs   ->  mock/.dist/
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import tsConfigPaths from 'vite-tsconfig-paths';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const here = (p) => fileURLToPath(new URL(p, import.meta.url)).replace(/\\/g, '/');
const REPO = here('../');
const SHIM = {
  '@tanstack/react-start': here('./shims/start.ts'),
  '@tanstack/react-start/server': here('./shims/start-server.ts'),
  pg: here('./shims/pg.ts'),
  'node:crypto': here('./shims/crypto.ts'),
  crypto: here('./shims/crypto.ts'),
  'node:util': here('./shims/util.ts'),
  'node:net': here('./shims/empty.ts'),
  'node:dns/promises': here('./shims/empty.ts'),
  'node:http': here('./shims/empty.ts'),
  'node:https': here('./shims/empty.ts'),
  nodemailer: here('./shims/empty.ts'),
  ldapts: here('./shims/empty.ts'),
  'web-push': here('./shims/empty.ts'),
};

const mockServer = {
  name: 'ams-mock-server',
  enforce: 'pre',
  resolveId(id, importer) {
    if (SHIM[id]) return SHIM[id];
    // The cookie session becomes the held administrator session.
    if (importer && /\/src\/server\//.test(importer.replace(/\\/g, '/')) && (id === './session' || id === './session.ts')) {
      return here('./shims/session.ts');
    }
    // '@/server/session' arrives here already expanded by the @ alias.
    if (id === '@/server/session' || id === '@/server/session.ts' || /\/src\/server\/session(\.ts)?$/i.test(id.replace(/\\/g, '/'))) return here('./shims/session.ts');
    return null;
  },
  // package.json says nothing has side effects; the mock's set-up is
  // nothing but side effects, and would otherwise be dropped.
  transform(code, id) {
    if (/\/mock\/(polyfills|main)\.tsx?$/.test(id.replace(/\\/g, '/'))) return { code, map: null, moduleSideEffects: 'no-treeshake' };
    return null;
  },
};

export default defineConfig({
  root: here('./'),
  base: './',
  // MOCK_DATA / MOCK_OUT: another data folder or output folder, so two
  // builds (or a build against fixed data) do not collide.
  publicDir: process.env.MOCK_DATA ? resolve(process.env.MOCK_DATA) : here('./.out'),
  plugins: [mockServer, tsConfigPaths({ root: REPO }), tailwindcss(), react()],
  resolve: { alias: { '@': REPO + 'src' } },
  // Read process.env when the page runs (mock/polyfills.ts), not at build.
  define: { 'process.env': 'globalThis.process.env' },
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  build: {
    outDir: process.env.MOCK_OUT ? resolve(process.env.MOCK_OUT) : here('./.dist'),
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: 0,
    modulePreload: false,
    chunkSizeWarningLimit: 20000,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
