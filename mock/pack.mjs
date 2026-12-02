// =====================================================================
// One file: the built mock (mock/.dist) with its script, styles, the
// Postgres engine and the staged data folded into a single HTML page
// that opens from disk, offline, with nothing beside it.
//
//   node mock/pack.mjs [out]   (default dist-mock/ams-mock.html)
// =====================================================================

import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../', import.meta.url)).replace(/\\/g, '/');
const DIST = REPO + 'mock/.dist/';
const OUT = process.argv[2] || REPO + 'dist-mock/ams-mock.html';

let html = readFileSync(DIST + 'index.html', 'utf8');
const assets = readdirSync(DIST + 'assets');

// Script and styles, inline. "</script" inside the script would end the
// element early; written as "<\/script" it means the same in JavaScript.
html = html.replace(/<script type="module" crossorigin src="\.\/assets\/([^"]+)"><\/script>/, (_m, f) =>
  `<script type="module">${readFileSync(DIST + 'assets/' + f, 'utf8').replace(/<\/script/gi, '<\\/script')}</script>`);
html = html.replace(/<link rel="stylesheet" crossorigin href="\.\/assets\/([^"]+)">/, (_m, f) =>
  `<style>${readFileSync(DIST + 'assets/' + f, 'utf8').replace(/<\/style/gi, '<\\/style')}</style>`);
if (/src="\.\/assets\/|href="\.\/assets\//.test(html)) throw new Error('an asset reference was left unpacked');

// The engine and the data, as base64 blocks main.tsx reads before
// fetching anything. The snapshot is already compressed; the rest is
// compressed here and unpacked in the page.
const blocks = [];
const block = (name, bytes, gzip) => {
  const body = (gzip ? gzipSync(bytes, { level: 9 }) : bytes).toString('base64');
  blocks.push(`<script type="application/octet-stream" id="mock-asset-${name.replace(/\W/g, '-')}" data-gzip="${gzip ? 1 : 0}">${body}</script>`);
  return body.length;
};
const sizes = {
  'pglite.wasm': block('pglite.wasm', readFileSync(DIST + 'assets/' + assets.find((f) => f.endsWith('.wasm'))), true),
  'pglite.data': block('pglite.data', readFileSync(DIST + 'assets/' + assets.find((f) => f.endsWith('.data'))), true),
  'pgdata.tgz': block('pgdata.tgz', readFileSync(DIST + 'pgdata.tgz'), false),
  'who.json': block('who.json', readFileSync(DIST + 'who.json'), false),
};
// Before the app's script, so they are in the document when it runs.
html = html.replace('<div id="mock-boot">', blocks.join('\n') + '\n<div id="mock-boot">');

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, html);
const mb = (n) => (n / 1048576).toFixed(1) + ' MB';
console.log(OUT, mb(Buffer.byteLength(html)), Object.entries(sizes).map(([k, v]) => `${k} ${mb(v)}`).join(', '));
