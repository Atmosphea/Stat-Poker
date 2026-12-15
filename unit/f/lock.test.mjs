// Lane F: the one-browser lock. Two requests at once: the second waits for the first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-lock-'));
process.env.BROWSER_LOCK_DIR = path.join(dir, 'lock');
delete process.env.BROWSER_LOCK_HELD;
const { acquire, withBrowserLock, lockOwner } = await import('../../tools/with-browser.mjs');

test('in process: the second request waits until the first releases', async () => {
  const order = [];
  const a = withBrowserLock('first', async () => { order.push('a start'); await new Promise(r => setTimeout(r, 600)); order.push('a end'); });
  await new Promise(r => setTimeout(r, 50));
  const b = withBrowserLock('second', async () => { order.push('b start'); });
  await Promise.all([a, b]);
  assert.deepEqual(order, ['a start', 'a end', 'b start']);
  assert.equal(lockOwner(), null);
});
test('a stale lock (dead pid) is taken over', async () => {
  fs.mkdirSync(process.env.BROWSER_LOCK_DIR);
  fs.writeFileSync(path.join(process.env.BROWSER_LOCK_DIR, 'owner.json'), JSON.stringify({ pid: 999999, label: 'dead', since: '' }));
  const release = await acquire('alive', { quiet: true, timeoutMs: 3000 });
  assert.equal(lockOwner().label, 'alive');
  release();
});
test('two CLI runs at once never overlap', async () => {
  const cli = path.resolve('tools/with-browser.mjs');
  const log = path.join(dir, 'log.txt');
  const job = (name) => new Promise(res => {
    const script = `const fs=require('fs');fs.appendFileSync(${JSON.stringify(log)},'${name}+\\n');setTimeout(()=>{fs.appendFileSync(${JSON.stringify(log)},'${name}-\\n')},500)`;
    const p = spawn(process.execPath, [cli, '--label', name, '--', process.execPath, '-e', script], { env: { ...process.env }, stdio: 'ignore' });
    p.on('exit', res);
  });
  await Promise.all([job('x'), new Promise(r => setTimeout(r, 100)).then(() => job('y'))]);
  const lines = fs.readFileSync(log, 'utf8').trim().split('\n');
  assert.equal(lines.length, 4);
  assert.equal(lines[0][0], lines[1][0], `overlap: ${lines.join(' ')}`);
});
