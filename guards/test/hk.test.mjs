import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const HK = path.join(here, '..', 'hk.mjs');
const FAKE = path.join(here, 'fake-gh.mjs');
const sh = (cwd, ...a) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8' }); if (r.status) throw new Error(a.join(' ') + ': ' + r.stderr); return r.stdout.trim(); };

function world() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-'));
  const remote = path.join(root, 'remote.git');
  sh(root, 'init', '-q', '--bare', '-b', 'main', remote);
  const mk = name => { const d = path.join(root, name); sh(root, 'clone', '-q', remote, d); sh(d, 'config', 'user.name', name); sh(d, 'config', 'user.email', `${name}@example.invalid`); return d; };
  const a = mk('laptopA');
  fs.writeFileSync(path.join(a, 'README.md'), 'x'); sh(a, 'add', '-A'); sh(a, 'commit', '-q', '-m', 'init'); sh(a, 'push', '-q', 'origin', 'HEAD:main');
  const b = mk('laptopB'); sh(b, 'fetch', '-q'); sh(b, 'checkout', '-q', 'main');
  const state = path.join(root, 'gh.json');
  fs.writeFileSync(state, JSON.stringify({
    issues: [
      { number: 5, title: 'Already merged task', state: 'OPEN', stateReason: null, labels: ['ready'] },
      { number: 6, title: 'Closed task', state: 'CLOSED', stateReason: 'COMPLETED', labels: ['ready'] },
      { number: 7, title: 'Add the oxygen slider!', state: 'OPEN', stateReason: null, labels: ['ready'] },
      { number: 8, title: 'Has open PR', state: 'OPEN', stateReason: null, labels: ['ready'] },
    ],
    prs: [{ number: 50, headRefName: 'task/5-already-merged-task', state: 'MERGED' }, { number: 80, headRefName: 'task/8-has-open-pr', state: 'OPEN' }],
  }));
  const env = { ...process.env, HK_FAKE_GH: FAKE, HK_FAKE_GH_STATE: state, HK_REPO: 'team/demo' };
  const hk = (cwd, ...a) => spawnSync(process.execPath, [HK, ...a], { cwd, env, encoding: 'utf8' });
  const hkAsync = (cwd, ...a) => new Promise(res => { const p = spawn(process.execPath, [HK, ...a], { cwd, env }); let o = ''; p.stdout.on('data', d => (o += d)); p.on('close', code => res({ code, out: o })); });
  return { root, remote, a, b, state, env, hk, hkAsync, gh: () => JSON.parse(fs.readFileSync(state, 'utf8')) };
}

test('six agents on two laptops race for one issue: exactly one wins', async () => {
  const w = world();
  const runs = await Promise.all([1, 2, 3, 4, 5, 6].map(i => w.hkAsync(i % 2 ? w.a : w.b, 'claim', '--agent', `ag${i}`, '--issue', '7')));
  assert.equal(runs.filter(r => r.code === 0).length, 1, JSON.stringify(runs));
  const winner = JSON.parse(runs.find(r => r.code === 0).out);
  assert.equal(winner.branch, 'task/7-add-the-oxygen-slider', 'branch name comes from the guard');
  assert.ok(fs.existsSync(winner.worktree));
});

test('a fast-forward push on top of an existing claim is rejected by the lease', () => {
  const w = world();
  assert.equal(w.hk(w.a, 'claim', '--agent', 'A', '--issue', '7').status, 0);
  sh(w.b, 'fetch', '-q', 'origin', 'refs/claims/7');
  const tree = spawnSync('git', ['mktree'], { cwd: w.b, input: '', encoding: 'utf8' }).stdout.trim();
  const child = sh(w.b, 'commit-tree', tree, '-p', 'FETCH_HEAD', '-m', 'takeover');
  const r = spawnSync('git', ['push', '--force-with-lease=refs/claims/7:', 'origin', `${child}:refs/claims/7`], { cwd: w.b, encoding: 'utf8' });
  assert.notEqual(r.status, 0, 'lease must reject even a fast-forward');
  assert.equal(w.hk(w.b, 'claim', '--agent', 'B', '--issue', '7').status, 1, 'guard refuses a claimed issue');
});

test('finished work is never claimed again (merged PR, closed issue) and open PRs are skipped', () => {
  const w = world();
  for (const n of ['5', '6', '8']) assert.equal(w.hk(w.a, 'claim', '--agent', 'A', '--issue', n).status, 1, `issue ${n}`);
  const r = w.hk(w.a, 'claim', '--agent', 'A');
  assert.equal(JSON.parse(r.stdout).issue, 7, 'queue skips done and in-review issues');
  assert.equal(JSON.parse(w.hk(w.a, 'verify-done', '--issue', '5').stdout).done, true);
  assert.equal(JSON.parse(w.hk(w.a, 'verify-done', '--issue', '7').stdout).done, false);
});

test('stale claim is reaped only after it stays unchanged; owner then learns it lost', async () => {
  const w = world();
  assert.equal(w.hk(w.a, 'claim', '--agent', 'A', '--issue', '7').status, 0);
  assert.equal(w.hk(w.a, 'heartbeat', '--issue', '7').status, 0);
  const { ctx, reap } = await import(pathToFileURL(HK).href);
  Object.assign(process.env, { HK_FAKE_GH: FAKE, HK_FAKE_GH_STATE: w.state, HK_REPO: 'team/demo' });
  const c = ctx(w.b);
  assert.deepEqual(reap(c, 20, 0), [], 'first sighting only records the claim');
  assert.deepEqual(reap(c, 20, 10 * 60000), [], 'not stale yet');
  assert.equal(w.hk(w.a, 'heartbeat', '--issue', '7').status, 0, 'owner renews');
  assert.deepEqual(reap(c, 20, 25 * 60000), [], 'renewal resets the clock');
  assert.equal(reap(c, 20, 50 * 60000)[0].action, 'reaped');
  assert.equal(w.hk(w.a, 'heartbeat', '--issue', '7').status, 3, 'owner is told to stop work');
  assert.equal(sh(w.a, 'ls-remote', 'origin', 'refs/claims/7'), '', 'a reaped claim is never resurrected');
});

test('a claim with an open PR is never reaped; third reap blocks the issue', async () => {
  const w = world();
  const { ctx, reap } = await import(pathToFileURL(HK).href);
  Object.assign(process.env, { HK_FAKE_GH: FAKE, HK_FAKE_GH_STATE: w.state, HK_REPO: 'team/demo' });
  const c = ctx(w.b);
  const tree = spawnSync('git', ['mktree'], { cwd: w.b, input: '', encoding: 'utf8' }).stdout.trim();
  sh(w.b, 'push', '-q', 'origin', `${sh(w.b, 'commit-tree', tree, '-m', 'x')}:refs/claims/8`);
  reap(c, 1, 0); assert.equal(reap(c, 1, 120000)[0].action, 'kept-pr-open');
  let t = 0;
  for (let k = 1; k <= 3; k++) {
    sh(w.b, 'push', '-q', 'origin', `${sh(w.b, 'commit-tree', tree, '-m', 'claim' + k)}:refs/claims/7`);
    reap(c, 1, (t += 1e6)); const acts = reap(c, 1, (t += 1e6)).filter(x => x.issue === 7);
    assert.equal(acts[0].action, k < 3 ? 'reaped' : 'reaped-and-blocked');
  }
  assert.ok(w.gh().issues.find(i => i.number === 7).labels.includes('blocked'));
});

test('preflight passes on a healthy setup and names the failing step otherwise', () => {
  const w = world();
  const ok = w.hk(w.a, 'preflight', '--agent', 'A2');
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  const s = JSON.parse(fs.readFileSync(w.state, 'utf8')); s.authOk = false; fs.writeFileSync(w.state, JSON.stringify(s));
  const bad = w.hk(w.a, 'preflight', '--agent', 'A2');
  assert.equal(bad.status, 1);
  assert.deepEqual(JSON.parse(bad.stdout).steps.filter(x => !x.ok).map(x => x.name), ['gh auth']);
  assert.equal(sh(w.a, 'ls-remote', 'origin', 'refs/claims/*'), '', 'preflight leaves no claim refs behind');
});

test('merge gate judge: only labelled, green, mergeable task PRs that avoid protected files', async () => {
  const { judge } = await import(pathToFileURL(path.join(here, '..', 'merge-gate.mjs')).href);
  const good = { headRefName: 'task/3-x', labels: [{ name: 'merge-approved' }], isDraft: false, mergeable: 'MERGEABLE', statusCheckRollup: [{ name: 'ci', conclusion: 'SUCCESS' }], files: [{ path: 'src/a.js' }] };
  assert.deepEqual(judge(good, 'merge-approved'), []);
  assert.equal(judge({ ...good, headRefName: 'w/claude' }, 'merge-approved').length, 1);
  assert.match(judge({ ...good, files: [{ path: 'docs/HANDOFF.md' }] }, 'merge-approved')[0], /protected/);
  assert.match(judge({ ...good, statusCheckRollup: [{ name: 'ci', conclusion: null, state: 'PENDING' }] }, 'merge-approved')[0], /checks not green/);
  assert.match(judge({ ...good, mergeable: 'CONFLICTING' }, 'merge-approved')[0], /rebase/);
  assert.match(judge({ ...good, files: [] }, 'merge-approved')[0], /empty/);
});

test('watcher rules: loops, quiet agents, usage, failure rate', async () => {
  const { rules, DEFAULTS } = await import(pathToFileURL(path.join(here, '..', 'watch.mjs')).href);
  const now = Date.parse('2026-11-17T12:00:00Z');
  const t = m => new Date(now - m * 60000).toISOString();
  const snap = { refErrors: [], rows: [{ n: 1, state: 'working', quietMin: 12, agent: 'A2@L' }, { n: 2, state: 'ready' }, { n: 3, state: 'done' }] };
  const events = [1, 2, 3].map(() => ({ t: t(30), cmd: 'claim', issue: 2, result: 'won' })).concat([1, 2, 3].map(() => ({ t: t(30), cmd: 'claim', issue: 3, result: 'won' })),
    [{ t: t(5), cmd: 'preflight', result: 'fail' }, { t: t(4), cmd: 'heartbeat', result: 'lost' }, { t: t(3), cmd: 'preflight', result: 'fail' }, { t: t(2), cmd: 'claim', result: 'won', issue: 9 }]);
  const keys = rules(null, DEFAULTS, { snap, events, limits: [{ provider: 'Claude', name: '5-hour window', pct: 91, reset: '1h' }, { provider: 'OpenAI', name: '5-hour window', pct: 40 }], now }).map(a => a.key).sort();
  assert.deepEqual(keys, ['failrate', 'loop-2', 'quiet-1', 'usage-Claude-5-hour window'], 'done issue 3 is not a loop; OpenAI under threshold');
});

test('orchestrator hook: edits only in task worktrees; orchestrator never edits, commits or pushes', async () => {
  const { decide } = await import(pathToFileURL(path.join(here, '..', 'orch-hook.mjs')).href);
  const base = path.join(os.tmpdir(), 'proj', 'repo');
  assert.equal(decide({ tool: 'write', input: { file_path: '../wt-task-4/src/a.js' }, cwd: base, isRoot: false }), null);
  assert.match(decide({ tool: 'write', input: { file_path: 'src/a.js' }, cwd: base, isRoot: false }), /task worktree/);
  assert.match(decide({ tool: 'apply_patch', input: { patch: '*** Begin Patch\n*** Update File: src/a.js\n' }, cwd: base, isRoot: false }), /task worktree/);
  assert.match(decide({ tool: 'edit', input: { file_path: '../wt-task-4/a.js' }, cwd: base, isRoot: true }), /orchestrator must not edit/);
  assert.match(decide({ tool: 'bash', input: { command: 'git commit -m x && git push' }, cwd: base, isRoot: true }), /must not commit/);
  assert.equal(decide({ tool: 'bash', input: { command: 'node hk.mjs status' }, cwd: base, isRoot: true }), null);
  assert.equal(decide({ tool: 'bash', input: { command: 'git commit -m x' }, cwd: base, isRoot: false }), null, 'workers may commit');
});

test('brain log syncs to main and both laptops can still pull', () => {
  const w = world();
  assert.equal(w.hk(w.a, 'log', '--kind', 'decision', '--agent', 'orch', '--text', 'use sliders').status, 0);
  const r = w.hk(w.a, 'brain-sync'); assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).localMainUpdated, true);
  fs.writeFileSync(path.join(w.b, 'x.txt'), 'b'); sh(w.b, 'add', '-A'); sh(w.b, 'commit', '-q', '-m', 'b work'); sh(w.b, 'pull', '-q', '--no-rebase', '--no-edit'); sh(w.b, 'push', '-q', 'origin', 'HEAD:main');
  sh(w.a, 'pull', '-q', '--no-rebase', '--no-edit');
  assert.ok(fs.readFileSync(path.join(w.b, 'docs', 'brain', 'log', `${os.hostname()}.md`), 'utf8').includes('use sliders'));
  assert.equal(sh(w.a, 'status', '--porcelain').replace('?? .hk/', '').trim(), '', 'log is tracked, nothing left dangling');
});

test('a released issue is blocked so it cannot loop; --retry gives it back', () => {
  const w = world();
  assert.equal(w.hk(w.a, 'claim', '--agent', 'A', '--issue', '7').status, 0);
  assert.equal(w.hk(w.a, 'release', '--issue', '7', '--reason', 'API host does not resolve').status, 0);
  assert.ok(w.gh().issues.find(i => i.number === 7).labels.includes('blocked'));
  assert.equal(w.hk(w.b, 'claim', '--agent', 'B').status, 1, 'blocked issue is not claimed again');
  const s = w.gh(); s.issues.find(i => i.number === 7).labels = ['ready']; fs.writeFileSync(w.state, JSON.stringify(s));
  assert.equal(w.hk(w.b, 'claim', '--agent', 'B', '--issue', '7').status, 0);
  assert.equal(w.hk(w.b, 'release', '--issue', '7', '--retry', '--reason', 'out of usage').status, 0);
  assert.ok(!w.gh().issues.find(i => i.number === 7).labels.includes('blocked'));
  assert.equal(w.hk(w.a, 'claim', '--agent', 'A', '--issue', '7').status, 0, 'retry release is claimable');
});
