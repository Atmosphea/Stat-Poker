#!/usr/bin/env node
// @ts-check
/**
 * The one-browser lock (global-rules.md: every Playwright run, screenshot, WebGL test and
 * performance measurement takes it). FROZEN after stage 1.
 *
 *   node tools/with-browser.mjs [--label "a4 screenshots"] [--timeout-min 90] -- <command> [args…]
 *
 * Takes the lock (waiting for whoever holds it), runs the command, releases the lock when it ends
 * (also on Ctrl-C or a crash). The lock is a directory, `.browser-lock/` in the project root,
 * created atomically with mkdir; `owner.json` inside says who holds it. A lock whose owner process
 * is gone is stale and is taken over. Exit code = the command's.
 *
 * In-process use (tests/helpers):  import { withBrowserLock } from '../../tools/with-browser.mjs';
 *                                  await withBrowserLock('label', async () => { … });
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const LOCK_DIR = process.env.BROWSER_LOCK_DIR || path.join(ROOT, '.browser-lock');
const POLL_MS = 400;

/** @param {number} pid */
function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return /** @type {any} */ (e).code === 'EPERM'; }
}

/** @returns {{pid: number, label: string, since: string} | null} */
export function lockOwner() {
  try { return JSON.parse(fs.readFileSync(path.join(LOCK_DIR, 'owner.json'), 'utf8')); } catch { return null; }
}

/**
 * Take the lock, waiting as long as it takes (up to `timeoutMs`).
 * @param {string} label @param {{timeoutMs?: number, pid?: number, quiet?: boolean}} [o]
 * @returns {Promise<() => void>} release
 */
export async function acquire(label, o = {}) {
  const pid = o.pid ?? process.pid;
  const deadline = Date.now() + (o.timeoutMs ?? 90 * 60_000);
  let said = false;
  for (;;) {
    try {
      fs.mkdirSync(LOCK_DIR);
      fs.writeFileSync(path.join(LOCK_DIR, 'owner.json'), JSON.stringify({ pid, label, since: new Date().toISOString() }));
      let released = false;
      return () => {
        if (released) return; released = true;
        const owner = lockOwner();
        if (owner && owner.pid !== pid) return; // someone took it over (we were stale): leave theirs
        fs.rmSync(LOCK_DIR, { recursive: true, force: true });
      };
    } catch (e) {
      if (/** @type {any} */ (e).code !== 'EEXIST') throw e;
      const owner = lockOwner();
      if (owner && !alive(owner.pid)) {
        // stale: its owner is gone
        if (!o.quiet) console.error(`[browser-lock] taking over a stale lock from pid ${owner.pid} (${owner.label})`);
        fs.rmSync(LOCK_DIR, { recursive: true, force: true });
        continue;
      }
      if (!owner) {
        // the directory exists but owner.json isn't written yet (or got lost): give it a moment
        const st = (() => { try { return fs.statSync(LOCK_DIR); } catch { return null; } })();
        if (st && Date.now() - st.mtimeMs > 10_000) { fs.rmSync(LOCK_DIR, { recursive: true, force: true }); continue; }
      }
      if (!said && !o.quiet) { console.error(`[browser-lock] waiting for ${owner ? `${owner.label} (pid ${owner.pid}, since ${owner.since})` : 'the lock'}…`); said = true; }
      if (Date.now() > deadline) throw new Error(`browser lock: still held by ${owner?.label} after waiting`);
      await new Promise(r => setTimeout(r, POLL_MS));
    }
  }
}

/**
 * Run `fn` holding the lock.
 * @template T @param {string} label @param {() => Promise<T>} fn @returns {Promise<T>}
 */
export async function withBrowserLock(label, fn) {
  // a parent process may already hold it for us (npm run test:e2e → playwright → helpers)
  if (process.env.BROWSER_LOCK_HELD === '1') return fn();
  const release = await acquire(label);
  try { return await fn(); } finally { release(); }
}

// ── CLI ───────────────────────────────────────────────────────────────────────────────────
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const argv = process.argv.slice(2);
  const dd = argv.indexOf('--');
  const opts = dd >= 0 ? argv.slice(0, dd) : [];
  const cmd = dd >= 0 ? argv.slice(dd + 1) : argv;
  const get = (/** @type {string} */ k) => { const i = opts.indexOf(k); return i >= 0 ? opts[i + 1] : undefined; };
  if (!cmd.length) { console.error('usage: node tools/with-browser.mjs [--label x] [--timeout-min N] -- <command> [args…]'); process.exit(2); }
  const label = get('--label') ?? cmd.join(' ').slice(0, 80);
  const timeoutMs = get('--timeout-min') ? Number(get('--timeout-min')) * 60_000 : undefined;
  if (process.env.BROWSER_LOCK_HELD === '1') {
    // already inside a locked run: just run it
    const child = spawn(cmd[0], cmd.slice(1), { stdio: 'inherit', env: process.env });
    child.on('exit', code => process.exit(code ?? 1));
  } else {
    const release = await acquire(label, { timeoutMs });
    const child = spawn(cmd[0], cmd.slice(1), { stdio: 'inherit', env: { ...process.env, BROWSER_LOCK_HELD: '1' } });
    const done = (/** @type {number} */ code) => { release(); process.exit(code); };
    for (const sig of /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGHUP'])) process.on(sig, () => { child.kill(sig); });
    process.on('exit', () => release());
    child.on('exit', (code, signal) => done(code ?? (signal ? 1 : 0)));
    child.on('error', e => { console.error(e); done(1); });
  }
}
