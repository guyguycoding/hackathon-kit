#!/usr/bin/env node
// Merge gate. No AI. Dry run by default: prints which task PRs would merge and why others wait.
// A PR merges only if: head is task/<N>-*, labelled merge-approved (a human or reviewer added it), not draft,
// GitHub says mergeable, every CI check passed, it does not touch protected files, and (optional) --test passes on PR+main.
// Usage: node merge-gate.mjs [--merge] [--test "npm test"] [--label merge-approved]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ctx, ghJson, gh, git, event } from './hk.mjs';

export const PROTECTED = [/(^|\/)HANDOFF\.md$/i, /^docs\/brain\/(STATUS|MENTOR_ADVICE)\.md$/, /^docs\/brain\/log\//, /^\.hk\//];
const OK_CHECK = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED']);

export function judge(p, label) {
  const why = [];
  if (!/^task\/\d+-/.test(p.headRefName)) why.push('not a task/<N>- branch');
  if (!(p.labels || []).some(l => (l.name || l) === label)) why.push(`missing label ${label}`);
  if (p.isDraft) why.push('draft');
  if (p.mergeable !== 'MERGEABLE') why.push(p.mergeable === 'CONFLICTING' ? 'merge conflict: worker must rebase on main' : `GitHub mergeable=${p.mergeable} (retry next run)`);
  const checks = p.statusCheckRollup || [];
  const bad = checks.filter(k => !OK_CHECK.has(k.conclusion || k.state));
  if (bad.length) why.push(`checks not green: ${bad.map(k => `${k.name || k.context}=${k.conclusion || k.state || 'PENDING'}`).join(', ')}`);
  const prot = (p.files || []).map(f => f.path).filter(f => PROTECTED.some(r => r.test(f)));
  if (prot.length) why.push(`touches protected files: ${prot.join(', ')}`);
  if (!(p.files || []).length) why.push('empty PR');
  return why;
}

function localTest(c, p, cmd) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `hk-gate-${p.number}-`));
  try {
    git(['fetch', '-q', 'origin', 'main', `+refs/pull/${p.number}/head:refs/hk-gate/${p.number}`], { cwd: c.top });
    if (git(['worktree', 'add', '-q', '--detach', dir, 'origin/main'], { cwd: c.top }).code !== 0) return 'could not create test worktree';
    const m = git(['-c', 'user.name=hk-gate', '-c', 'user.email=hk-gate@localhost', 'merge', '-q', '--no-edit', `refs/hk-gate/${p.number}`], { cwd: dir });
    if (m.code !== 0) return 'does not merge cleanly with current main';
    const t = spawnSync(cmd, { cwd: dir, shell: true, encoding: 'utf8', timeout: 15 * 60000 });
    return t.status === 0 ? null : `test failed (exit ${t.status}): ${(t.stdout + t.stderr).trim().split('\n').slice(-3).join(' | ').slice(0, 300)}`;
  } finally { git(['worktree', 'remove', '--force', dir], { cwd: c.top }); }
}

export function gate(c, { merge = false, test, label = 'merge-approved' } = {}) {
  const list = ghJson(['pr', 'list', '-R', c.repo, '--state', 'open', '--limit', '100', '--json', 'number'], c).map(p => p.number).sort((a, b) => a - b);
  const report = [];
  let mergedOne = false;
  for (const n of list) {
    const view = () => ghJson(['pr', 'view', String(n), '-R', c.repo, '--json', 'number,title,headRefName,isDraft,mergeable,labels,files,statusCheckRollup'], c);
    let p = view();
    // GitHub computes mergeability lazily; the first read after a change is often UNKNOWN.
    for (let k = 0; k < 3 && p.mergeable === 'UNKNOWN'; k++) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000); p = view(); }
    const why = judge(p, label);
    // After one merge, main moved: re-judge the rest next run instead of merging on stale mergeable/test results.
    if (!why.length && mergedOne) why.push('main changed this run: re-check next run');
    if (!why.length && test) { const t = localTest(c, p, test); if (t) why.push(t); }
    if (why.length) { report.push({ pr: n, title: p.title, action: 'wait', why }); continue; }
    if (!merge) { report.push({ pr: n, title: p.title, action: 'would-merge' }); continue; }
    const r = gh(['pr', 'merge', String(n), '-R', c.repo, '--merge', '--delete-branch'], { cwd: c.top });
    const ok = r.code === 0;
    report.push({ pr: n, title: p.title, action: ok ? 'merged' : 'merge-failed', why: ok ? [] : [r.stderr.slice(0, 200)] });
    event(c, { cmd: 'merge-gate', pr: n, result: ok ? 'merged' : 'fail' });
    if (ok) mergedOne = true;
  }
  return report;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  const opt = k => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  try {
    const c = ctx();
    const cf = path.join(c.top, 'hk.config.json');
    const cfgTest = fs.existsSync(cf) ? JSON.parse(fs.readFileSync(cf, 'utf8')).mergeTest : undefined;
    const rep = gate(c, { merge: a.includes('--merge'), test: a.includes('--no-test') ? undefined : opt('--test') || cfgTest, label: opt('--label') || 'merge-approved' });
    if (!a.includes('--merge')) console.log('DRY RUN (add --merge to merge)');
    for (const r of rep) console.log(`#${r.pr} ${r.action}${r.why && r.why.length ? ': ' + r.why.join('; ') : ''}  (${r.title})`);
    if (!rep.length) console.log('no open PRs');
  } catch (e) { console.error(e.message); process.exit(2); }
}
