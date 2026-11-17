#!/usr/bin/env node
// Hackathon guard layer. No dependencies. See DESIGN.md.
// Done = merged PR on task/<N>-* or issue closed as completed. Claims = git refs refs/claims/<N> created with a "must not exist" lease.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const NET_ERR = /Could not resolve host|TLS handshake timeout|unexpected EOF|Connection (was )?reset|timed out|connectex|RPC failed|ECONNRESET|ENOTFOUND|Failed to connect|Couldn't connect|proxyconnect|Could not resolve proxy|actively refused/i;

export function run(cmd, args, { cwd, input, retry = true } = {}) {
  for (let attempt = 0; ; attempt++) {
    const r = spawnSync(cmd[0], [...cmd.slice(1), ...args], { cwd, input, encoding: 'utf8', shell: false, windowsHide: true });
    const out = { code: r.status ?? 1, stdout: (r.stdout || '').trim(), stderr: (r.stderr || r.error?.message || '').trim() };
    if (out.code === 0 || !retry || attempt >= 2 || !NET_ERR.test(out.stderr)) return out;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, [1000, 3000][attempt]);
  }
}

function ghCmd() { return process.env.HK_FAKE_GH ? [process.execPath, process.env.HK_FAKE_GH] : ['gh']; }
export const git = (args, opts) => run(['git'], args, opts);
export const gh = (args, opts) => run(ghCmd(), args, opts);
export function must(r, what) { if (r.code !== 0) throw new Error(`${what} failed: ${r.stderr || r.stdout}`); return r.stdout; }

export function ctx(cwd = process.cwd()) {
  const top = must(git(['rev-parse', '--show-toplevel'], { cwd }), 'git rev-parse');
  let repo = process.env.HK_REPO;
  if (!repo) {
    const url = must(git(['remote', 'get-url', 'origin'], { cwd: top }), 'git remote get-url');
    const m = url.match(/github\.com[:/]([^/]+\/[^/.]+)(\.git)?$/);
    repo = m ? m[1] : null;
  }
  const hk = path.join(top, '.hk');
  fs.mkdirSync(path.join(hk, 'claims'), { recursive: true });
  return { top, repo, hk, machine: os.hostname() };
}

export function event(c, rec) {
  const dir = path.join(c.hk, 'events');
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, `${c.machine}.jsonl`), JSON.stringify({ t: new Date().toISOString(), machine: c.machine, ...rec }) + '\n');
}

// Parentless commit so a claim can never be a fast-forward of another agent's claim.
function claimCommit(c, msg) {
  const tree = must(git(['mktree'], { cwd: c.top, input: '' }), 'git mktree');
  return must(git(['commit-tree', tree, '-m', msg], { cwd: c.top }), 'git commit-tree');
}

function remoteRefs(c, ns) {
  const out = must(git(['ls-remote', 'origin', `refs/${ns}/*`], { cwd: c.top }), 'git ls-remote');
  const map = {};
  for (const line of out.split('\n').filter(Boolean)) { const [sha, ref] = line.split(/\s+/); map[ref.replace(`refs/${ns}/`, '')] = sha; }
  return map;
}
// A claim ref is created once and never moved (git's lease cannot stop re-creating a deleted ref, so moving it would let a reaped owner resurrect it).
export const remoteClaims = c => remoteRefs(c, 'claims');
const remoteBeats = c => remoteRefs(c, 'heartbeats');

export function ghJson(args, c) { const r = gh(args, { cwd: c.top }); return JSON.parse(must(r, `gh ${args.slice(0, 2).join(' ')}`) || '[]'); }

export function verifyDone(c, n) {
  const prs = ghJson(['pr', 'list', '-R', c.repo, '--state', 'merged', '--limit', '300', '--json', 'number,headRefName'], c);
  const pr = prs.find(p => p.headRefName.startsWith(`task/${n}-`));
  if (pr) return { done: true, why: `merged PR #${pr.number}` };
  const iss = ghJson(['issue', 'view', String(n), '-R', c.repo, '--json', 'state,stateReason'], c);
  if (iss.state === 'CLOSED' && iss.stateReason === 'COMPLETED') return { done: true, why: 'issue closed as completed' };
  return { done: false, why: 'no merged PR and issue not closed as completed' };
}

function openPrFor(c, n, openPrs) { return openPrs.find(p => p.headRefName.startsWith(`task/${n}-`)); }
const slug = t => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '');

export function claim(c, agent, onlyIssue) {
  const issues = onlyIssue
    ? [ghJson(['issue', 'view', String(onlyIssue), '-R', c.repo, '--json', 'number,title,labels,state'], c)]
    : ghJson(['issue', 'list', '-R', c.repo, '--label', 'ready', '--state', 'open', '--limit', '100', '--json', 'number,title,labels,state'], c).sort((a, b) => a.number - b.number);
  const openPrs = ghJson(['pr', 'list', '-R', c.repo, '--state', 'open', '--limit', '300', '--json', 'number,headRefName'], c);
  const claims = remoteClaims(c);
  for (const i of issues) {
    const labels = (i.labels || []).map(l => l.name || l);
    if (i.state && i.state !== 'OPEN') continue;
    if (labels.includes('blocked') || labels.includes('review')) continue;
    if (claims[String(i.number)] || openPrFor(c, i.number, openPrs)) continue;
    if (verifyDone(c, i.number).done) continue;
    const sha = claimCommit(c, `claim ${i.number} by ${agent} on ${c.machine} at ${new Date().toISOString()}`);
    const r = git(['push', '--porcelain', `--force-with-lease=refs/claims/${i.number}:`, 'origin', `${sha}:refs/claims/${i.number}`], { cwd: c.top });
    if (r.code !== 0) { event(c, { agent, cmd: 'claim', issue: i.number, result: 'lost-race' }); continue; }
    const branch = `task/${i.number}-${slug(i.title)}`;
    const wt = path.resolve(c.top, '..', `wt-task-${i.number}`);
    git(['fetch', '-q', 'origin'], { cwd: c.top });
    const remoteBranch = git(['rev-parse', '--verify', '-q', `origin/${branch}`], { cwd: c.top }).code === 0;
    if (!fs.existsSync(wt)) must(git(['worktree', 'add', '-q', '-B', branch, wt, remoteBranch ? `origin/${branch}` : 'origin/main'], { cwd: c.top }), 'git worktree add');
    fs.writeFileSync(path.join(c.hk, 'claims', `${i.number}.json`), JSON.stringify({ issue: i.number, sha, agent, branch, worktree: wt }));
    event(c, { agent, cmd: 'claim', issue: i.number, result: 'won', branch });
    return { issue: i.number, title: i.title, branch, worktree: wt, resumed: remoteBranch };
  }
  event(c, { agent, cmd: 'claim', result: 'nothing-available' });
  return null;
}

export function localClaim(c, n) { const f = path.join(c.hk, 'claims', `${n}.json`); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; }

export function heartbeat(c, n) {
  const mine = localClaim(c, n);
  if (!mine) return { ok: false, why: 'no local claim' };
  if (remoteClaims(c)[String(n)] !== mine.sha) { event(c, { agent: mine.agent, cmd: 'heartbeat', issue: n, result: 'lost' }); return { ok: false, why: 'claim was taken over or reaped: stop work' }; }
  const beat = claimCommit(c, `heartbeat ${n} by ${mine.agent} on ${c.machine} at ${new Date().toISOString()}`);
  const r = git(['push', '--porcelain', 'origin', `+${beat}:refs/heartbeats/${n}`], { cwd: c.top });
  return r.code === 0 ? { ok: true } : { ok: true, warning: 'heartbeat push failed (network?); claim still held' };
}

// A release means "I cannot do this": the issue is labelled blocked so it cannot loop. Use retry=true to just give it back (e.g. out of usage).
export function release(c, n, reason = '', retry = false) {
  const mine = localClaim(c, n);
  if (!mine) return { ok: false, why: 'no local claim' };
  const r = git(['push', '--porcelain', `--force-with-lease=refs/claims/${n}:${mine.sha}`, 'origin', `:refs/claims/${n}`], { cwd: c.top });
  if (r.code === 0) git(['push', '--porcelain', 'origin', `:refs/heartbeats/${n}`], { cwd: c.top });
  fs.rmSync(path.join(c.hk, 'claims', `${n}.json`), { force: true });
  event(c, { agent: mine.agent, cmd: 'release', issue: n, result: r.code === 0 ? 'released' : 'not-ours', reason });
  if (r.code === 0 && c.repo) {
    if (reason) gh(['issue', 'comment', String(n), '-R', c.repo, '--body', `${mine.agent}@${c.machine}: ${reason}${retry ? '' : ' (Labelled blocked. Fix the issue or its spec, then remove the label.)'}`], { cwd: c.top });
    if (!retry) gh(['issue', 'edit', String(n), '-R', c.repo, '--add-label', 'blocked'], { cwd: c.top });
  }
  return { ok: r.code === 0, blocked: r.code === 0 && !retry };
}

// Staleness = the claim ref has not changed for staleMin minutes, measured on this machine (no trust in other laptops' clocks).
export function reap(c, staleMin = 20, now = Date.now()) {
  const seenF = path.join(c.hk, 'reap-seen.json');
  const seen = fs.existsSync(seenF) ? JSON.parse(fs.readFileSync(seenF, 'utf8')) : {};
  const countF = path.join(c.hk, 'reclaims.json');
  const counts = fs.existsSync(countF) ? JSON.parse(fs.readFileSync(countF, 'utf8')) : {};
  const claims = remoteClaims(c);
  const beats = remoteBeats(c);
  const openPrs = ghJson(['pr', 'list', '-R', c.repo, '--state', 'open', '--limit', '300', '--json', 'number,headRefName'], c);
  const actions = [];
  for (const n of Object.keys(beats)) if (!claims[n]) git(['push', '--porcelain', 'origin', `:refs/heartbeats/${n}`], { cwd: c.top });
  for (const [n, sha] of Object.entries(claims)) {
    if (!/^\d+$/.test(n)) continue;
    const del = () => {
      const ok = git(['push', '--porcelain', `--force-with-lease=refs/claims/${n}:${sha}`, 'origin', `:refs/claims/${n}`], { cwd: c.top }).code === 0;
      if (ok) git(['push', '--porcelain', 'origin', `:refs/heartbeats/${n}`], { cwd: c.top });
      return ok;
    };
    const closed = verifyDone(c, n).done || ghJson(['issue', 'view', n, '-R', c.repo, '--json', 'state'], c).state === 'CLOSED';
    if (closed) {
      if (del()) actions.push({ issue: +n, action: 'cleared-done' });
      const mine = localClaim(c, n);
      if (mine && fs.existsSync(mine.worktree) && !git(['status', '--porcelain'], { cwd: mine.worktree }).stdout) git(['worktree', 'remove', mine.worktree], { cwd: c.top });
      if (mine) fs.rmSync(path.join(c.hk, 'claims', `${n}.json`), { force: true });
      continue;
    }
    if (openPrFor(c, n, openPrs)) { actions.push({ issue: +n, action: 'kept-pr-open' }); continue; }
    const mark = `${sha}/${beats[n] || '-'}`;
    if (!seen[n] || seen[n].sha !== mark) { seen[n] = { sha: mark, since: now }; continue; }
    if (now - seen[n].since < staleMin * 60000) continue;
    if (!del()) { actions.push({ issue: +n, action: 'renewed-during-reap' }); continue; }
    delete seen[n];
    counts[n] = (counts[n] || 0) + 1;
    if (counts[n] >= 3) { gh(['issue', 'edit', n, '-R', c.repo, '--add-label', 'blocked'], { cwd: c.top }); actions.push({ issue: +n, action: 'reaped-and-blocked', reclaims: counts[n] }); }
    else actions.push({ issue: +n, action: 'reaped', reclaims: counts[n] });
  }
  for (const n of Object.keys(seen)) if (!claims[n]) delete seen[n];
  fs.writeFileSync(seenF, JSON.stringify(seen)); fs.writeFileSync(countF, JSON.stringify(counts));
  for (const a of actions) event(c, { cmd: 'reap', ...a });
  return actions;
}

export function preflight(c, agent) {
  const steps = [];
  const step = (name, ok, detail = '') => { steps.push({ name, ok, detail }); return ok; };
  step('path has no spaces', !/\s/.test(c.top), c.top);
  step('git identity', git(['config', 'user.name'], { cwd: c.top }).code === 0 && git(['config', 'user.email'], { cwd: c.top }).code === 0);
  const auth = gh(['auth', 'status'], { cwd: c.top });
  step('gh auth', auth.code === 0, auth.code === 0 ? '' : auth.stderr.slice(0, 200));
  step('repo detected', !!c.repo, c.repo || 'set HK_REPO=owner/name');
  const probe = path.join(c.top, '.hk', `write-probe-${agent}.txt`);
  let w = false; try { fs.writeFileSync(probe, 'ok'); w = fs.readFileSync(probe, 'utf8') === 'ok'; fs.rmSync(probe); } catch {}
  step('can write files', w);
  const ref = `refs/claims/preflight-${agent}`;
  try {
    const sha = claimCommit(c, `preflight ${agent}`);
    const p = git(['push', '--porcelain', `--force-with-lease=${ref}:`, 'origin', `${sha}:${ref}`], { cwd: c.top });
    if (step('can push claim refs (atomic create)', p.code === 0, p.code === 0 ? '' : p.stderr.slice(0, 200))) {
      const again = git(['push', '--porcelain', `--force-with-lease=${ref}:`, 'origin', `${claimCommit(c, 'preflight again')}:${ref}`], { cwd: c.top });
      step('second create is rejected', again.code !== 0);
      step('can delete own claim ref', git(['push', '--porcelain', `--force-with-lease=${ref}:${sha}`, 'origin', `:${ref}`], { cwd: c.top }).code === 0);
    }
  } catch (e) { step('can push claim refs (atomic create)', false, e.message.slice(0, 200)); }
  const ok = steps.every(s => s.ok);
  event(c, { agent, cmd: 'preflight', result: ok ? 'pass' : 'fail', failed: steps.filter(s => !s.ok).map(s => s.name) });
  return { ok, steps };
}

// Worker finishes: push the task branch and open (or find) its PR. Never marks anything done; the merge gate does that.
export function pr(c, n) {
  const mine = localClaim(c, n);
  if (!mine) return { ok: false, why: 'no local claim' };
  if (remoteClaims(c)[String(n)] !== mine.sha) return { ok: false, lost: true, why: 'claim was taken over or reaped: stop work' };
  const ahead = git(['rev-list', '--count', `origin/main..${mine.branch}`], { cwd: mine.worktree });
  if (ahead.code !== 0 || ahead.stdout === '0') return { ok: false, why: 'no commits on the task branch: commit your work first (empty PRs are refused)' };
  const dirty = git(['status', '--porcelain'], { cwd: mine.worktree }).stdout;
  if (dirty) return { ok: false, why: 'uncommitted changes in the worktree: commit or discard them first' };
  must(git(['push', '-q', '-u', 'origin', mine.branch], { cwd: mine.worktree }), 'git push');
  const existing = ghJson(['pr', 'list', '-R', c.repo, '--state', 'open', '--head', mine.branch, '--json', 'number,url'], c);
  if (existing.length) { event(c, { agent: mine.agent, cmd: 'pr', issue: n, result: 'updated', pr: existing[0].number }); return { ok: true, pr: existing[0].number, url: existing[0].url, updated: true }; }
  const iss = ghJson(['issue', 'view', String(n), '-R', c.repo, '--json', 'title'], c);
  const url = must(gh(['pr', 'create', '-R', c.repo, '--head', mine.branch, '--base', 'main', '--title', iss.title || `Task ${n}`, '--body', `Closes #${n}\n\nAgent: ${mine.agent}@${c.machine}`], { cwd: mine.worktree }), 'gh pr create');
  const num = +(url.match(/\/pull\/(\d+)/) || [])[1] || null;
  event(c, { agent: mine.agent, cmd: 'pr', issue: n, result: 'opened', pr: num });
  return { ok: true, pr: num, url };
}

// Append-only brain log, one file per laptop (no merge conflicts). Kinds: decision, note, handoff, mentor-ref.
export function log(c, kind, text, who = 'agent') {
  const dir = path.join(c.top, 'docs', 'brain', 'log');
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, `${c.machine}.md`);
  if (!fs.existsSync(f)) fs.writeFileSync(f, `# Log from ${c.machine}\n\nAppend-only. Written by \`hk log\`; do not edit by hand.\n\n`);
  const line = `- ${new Date().toISOString()} **${kind}** (${who}): ${String(text).replace(/\s+/g, ' ').trim()}\n`;
  fs.appendFileSync(f, line);
  event(c, { agent: who, cmd: 'log', kind });
  return { ok: true, file: f };
}

// Commit and push only this laptop's brain log straight to main. Safe because no one else writes that file.
export function brainSync(c) {
  const rel = `docs/brain/log/${c.machine}.md`;
  if (!fs.existsSync(path.join(c.top, rel))) return { ok: true, why: 'nothing to sync' };
  for (let i = 0; i < 3; i++) {
    git(['fetch', '-q', 'origin', 'main'], { cwd: c.top });
    const tmp = path.join(c.hk, 'brain-index');
    const env = { ...process.env, GIT_INDEX_FILE: tmp };
    const g = a => { const r = spawnSync('git', a, { cwd: c.top, env, encoding: 'utf8' }); return { code: r.status, stdout: (r.stdout || '').trim(), stderr: r.stderr }; };
    must(g(['read-tree', 'origin/main']), 'read-tree');
    must(g(['add', '-f', rel]), 'add');
    const tree = must(g(['write-tree']), 'write-tree');
    if (tree === must(git(['rev-parse', 'origin/main^{tree}'], { cwd: c.top }), 'rev-parse')) return { ok: true, why: 'already synced' };
    const sha = must(git(['commit-tree', tree, '-p', 'origin/main', '-m', `brain: log from ${c.machine}`], { cwd: c.top }), 'commit-tree');
    if (git(['push', '-q', 'origin', `${sha}:refs/heads/main`], { cwd: c.top }).code === 0) {
      // Keep the local checkout pullable: track the log file, and fast-forward local main when possible.
      git(['add', '-f', rel], { cwd: c.top });
      const onMain = git(['symbolic-ref', '--short', 'HEAD'], { cwd: c.top }).stdout === 'main';
      const ff = onMain && git(['merge-base', '--is-ancestor', 'HEAD', sha], { cwd: c.top }).code === 0 && git(['merge', '-q', '--ff-only', sha], { cwd: c.top }).code === 0;
      event(c, { cmd: 'brain-sync', result: 'pushed' });
      return { ok: true, commit: sha, localMainUpdated: ff };
    }
  }
  return { ok: false, why: 'push kept losing races; retry later' };
}

export function status(c) {
  const claims = remoteClaims(c);
  const openPrs = ghJson(['pr', 'list', '-R', c.repo, '--state', 'open', '--limit', '300', '--json', 'number,headRefName'], c);
  const ready = ghJson(['issue', 'list', '-R', c.repo, '--state', 'open', '--limit', '200', '--json', 'number,title,labels'], c);
  return ready.map(i => {
    const labels = (i.labels || []).map(l => l.name || l);
    const pr = openPrFor(c, i.number, openPrs);
    const state = labels.includes('blocked') ? 'blocked' : pr ? `pr-open #${pr.number}` : claims[String(i.number)] ? 'claimed' : labels.includes('ready') ? 'ready' : 'not-ready';
    return { issue: i.number, title: i.title, state };
  });
}

function args(argv) { const o = { _: [] }; for (let i = 0; i < argv.length; i++) { if (argv[i].startsWith('--')) o[argv[i].slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true; else o._.push(argv[i]); } return o; }

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = args(process.argv.slice(2)); const cmd = a._[0];
  try {
    const c = ctx();
    const out = {
      preflight: () => preflight(c, a.agent || 'agent'),
      claim: () => claim(c, a.agent || 'agent', a.issue ? +a.issue : undefined),
      heartbeat: () => heartbeat(c, +a.issue),
      release: () => release(c, +a.issue, a.reason || '', !!a.retry),
      reap: () => reap(c, a['stale-min'] ? +a['stale-min'] : 20),
      'verify-done': () => verifyDone(c, +a.issue),
      status: () => status(c),
      pr: () => pr(c, +a.issue),
      log: () => log(c, a.kind || 'note', a.text || a._.slice(1).join(' '), a.agent || 'agent'),
      'brain-sync': () => brainSync(c),
    }[cmd];
    if (!out) { console.error('usage: hk.mjs preflight|claim|heartbeat|release|reap|verify-done|status|pr|log|brain-sync [--agent X] [--issue N]'); process.exit(64); }
    const res = out();
    console.log(JSON.stringify(res));
    const lost = (cmd === 'heartbeat' && !res.ok && res.why !== 'no local claim') || (cmd === 'pr' && res.lost);
    const fail = (['preflight', 'heartbeat', 'pr', 'brain-sync'].includes(cmd) && !res.ok) || (cmd === 'claim' && !res);
    process.exit(lost ? 3 : fail ? 1 : 0);
  } catch (e) { console.error(e.message); process.exit(2); }
}
