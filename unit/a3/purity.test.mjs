// No adapter touches the DOM, the network or storage. Scans every source file the adapters can import.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../shared/ports/', import.meta.url));
const SKIP = [path.join(ROOT, 'valheim/vendor/insights'), path.join(ROOT, 'valheim/vendor/icons')]; // build UI files, never imported by the adapter
const FORBIDDEN = /\b(document|window|localStorage|sessionStorage|indexedDB|XMLHttpRequest|WebSocket|EventSource|navigator|fetch|DOMParser|requestAnimationFrame|importScripts)\b|\bnode:(fs|net|http|https|child_process)\b/;
function* walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (SKIP.includes(p)) continue; if (e.isDirectory()) yield* walk(p); else if (p.endsWith('.js')) yield p; } }
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1').replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g, "''");

test('adapter sources use no DOM, network or storage', () => {
  let files = 0;
  for (const f of walk(ROOT)) {
    files++;
    const m = FORBIDDEN.exec(strip(fs.readFileSync(f, 'utf8')));
    assert.equal(m, null, `${path.relative(ROOT, f)} uses ${m?.[0]}`);
  }
  assert.ok(files > 15);
});
