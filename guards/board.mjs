#!/usr/bin/env node
// Status board. No AI, no dependencies. Reads GitHub (issues, PRs, claim/heartbeat refs) and this laptop's event log,
// then writes docs/brain/STATUS.md (an Obsidian note) and prints a short summary.
// Usage: node board.mjs [--out docs/brain/STATUS.md] [--print-only] [--json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ctx, ghJson, git } from './hk.mjs';

const RATE_WINDOW_MIN = 90;

// Claim and heartbeat refs with their commit time and agent (parsed from the parentless commit message).
export function refInfo(c, ns) {
  const r = git(['fetch', '-q', '--prune', 'origin', `+refs/${ns}/*:refs/hk-seen/${ns}/*`], { cwd: c.top });
  if (r.code !== 0) return { error: r.stderr.slice(0, 160), refs: {} };
  const out = git(['for-each-ref', '--format=%(refname) %(committerdate:unix) %(subject)', `refs/hk-seen/${ns}/`], { cwd: c.top }).stdout;
  const refs = {};
  for (const line of out.split('\n').filter(Boolean)) {
    const [ref, t, ...subj] = line.split(' ');
    const n = ref.split('/').pop();
    const m = subj.join(' ').match(/ by (\S+) on (\S+)/);
    refs[n] = { t: +t * 1000, agent: m ? m[1] : '?', machine: m ? m[2] : '?' };
  }
  return { refs };
}

export function readEvents(c, limit = 15) {
  const dir = path.join(c.hk, 'events');
  if (!fs.existsSync(dir)) return [];
  const all = [];
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.jsonl')))
    for (const l of fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean)) { try { all.push(JSON.parse(l)); } catch {} }
  return all.filter(e => !['lost-race', 'nothing-available'].includes(e.result)).sort((a, b) => (a.t < b.t ? -1 : 1)).slice(-limit);
}

export function snapshot(c, now = Date.now()) {
  const issues = ghJson(['issue', 'list', '-R', c.repo, '--state', 'all', '--limit', '500', '--json', 'number,title,state,stateReason,labels,closedAt'], c);
  const merged = ghJson(['pr', 'list', '-R', c.repo, '--state', 'merged', '--limit', '500', '--json', 'number,headRefName,mergedAt'], c);
  const open = ghJson(['pr', 'list', '-R', c.repo, '--state', 'open', '--limit', '300', '--json', 'number,headRefName'], c);
  const claims = refInfo(c, 'claims'), beats = refInfo(c, 'heartbeats');
  const taskOf = h => (h.match(/^task\/(\d+)-/) || [])[1];
  const mergedBy = {}; for (const p of merged) { const n = taskOf(p.headRefName); if (n) mergedBy[n] = p; }
  const openBy = {}; for (const p of open) { const n = taskOf(p.headRefName); if (n) openBy[n] = p; }
  const rows = issues.map(i => {
    const n = String(i.number), labels = (i.labels || []).map(l => l.name || l);
    const doneAt = mergedBy[n] ? Date.parse(mergedBy[n].mergedAt) : i.state === 'CLOSED' && i.stateReason === 'COMPLETED' ? Date.parse(i.closedAt) : null;
    const cl = claims.refs[n], hb = beats.refs[n];
    const lastSign = cl ? Math.max(cl.t, hb ? hb.t : 0) : null;
    let state = doneAt ? 'done' : i.state === 'CLOSED' ? 'dropped' : labels.includes('blocked') ? 'blocked' : openBy[n] ? 'review' : cl ? 'working' : labels.includes('ready') ? 'ready' : 'waiting';
    return { n: i.number, title: i.title, state, doneAt, pr: (mergedBy[n] || openBy[n] || {}).number, agent: cl ? `${cl.agent}@${cl.machine}` : '', quietMin: lastSign ? Math.round((now - lastSign) / 60000) : null };
  }).sort((a, b) => a.n - b.n);
  const counted = rows.filter(r => r.state !== 'dropped');
  const done = counted.filter(r => r.state === 'done');
  const remaining = counted.length - done.length;
  const recent = done.filter(r => now - r.doneAt <= RATE_WINDOW_MIN * 60000).length;
  const perMin = recent / RATE_WINDOW_MIN;
  return {
    at: new Date(now).toISOString(), repo: c.repo, total: counted.length, done: done.length,
    pct: counted.length ? Math.round((100 * done.length) / counted.length) : 0,
    etaMin: remaining === 0 ? 0 : perMin > 0 ? Math.round(remaining / perMin) : null,
    ratePerHour: Math.round(perMin * 60 * 10) / 10, rows,
    refErrors: [claims.error, beats.error].filter(Boolean), events: readEvents(c),
  };
}

const fmtEta = m => (m === null ? 'unknown (nothing finished in the last 90 min)' : m === 0 ? 'finished' : m < 60 ? `~${m} min` : `~${Math.floor(m / 60)} h ${m % 60} min`);

export function render(s) {
  const by = st => s.rows.filter(r => r.state === st);
  const bar = '█'.repeat(Math.round(s.pct / 5)) + '░'.repeat(20 - Math.round(s.pct / 5));
  const L = [];
  L.push('---', `updated: ${s.at}`, 'generated-by: board.mjs (do not edit; regenerated)', '---', '');
  L.push(`# Status: ${s.repo}`, '', `**${s.pct}%** \`${bar}\` ${s.done}/${s.total} tasks done · ETA ${fmtEta(s.etaMin)} · ${s.ratePerHour}/h`, '');
  if (s.refErrors.length) L.push(`> [!warning] Could not read claims from GitHub (network?). Working rows may be stale.`, '');
  const quiet = by('working').filter(r => r.quietMin >= 10);
  if (quiet.length || by('blocked').length) {
    L.push('## Needs attention');
    for (const r of quiet) L.push(`- #${r.n} ${r.title}: **${r.agent}** quiet for ${r.quietMin} min`);
    for (const r of by('blocked')) L.push(`- #${r.n} ${r.title}: **blocked** (human decision)`);
    L.push('');
  }
  L.push('## Agents working');
  L.push(by('working').length ? by('working').map(r => `- **${r.agent}** on #${r.n} ${r.title} (last sign ${r.quietMin} min ago)`).join('\n') : '- none');
  L.push('', '## Queue', '| # | Task | State | PR |', '|---|---|---|---|');
  for (const r of s.rows) L.push(`| ${r.n} | ${r.title.replace(/\|/g, '/')} | ${r.state} | ${r.pr ? '#' + r.pr : ''} |`);
  L.push('', '## Recent events (this laptop, UTC)');
  L.push(s.events.length ? s.events.map(e => `- ${e.t.slice(11, 19)} ${e.agent || ''} ${e.cmd}${e.issue ? ' #' + e.issue : ''} ${e.result || e.action || ''}`.replace(/\s+/g, ' ')).join('\n') : '- none');
  L.push('', '## Orchestrator handoff', 'Read in this order when taking over (Claude or Codex):', '1. This note (state of the work)', '2. [[MENTOR_ADVICE]] (human-owned, always applies)', '3. [[DECISIONS]] and the `log/` notes (what was decided and why)', '4. [[PLAN]] (scope and what is next)', '');
  return L.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  try {
    const c = ctx();
    const s = snapshot(c);
    if (a.includes('--json')) { console.log(JSON.stringify(s)); process.exit(0); }
    const md = render(s);
    if (!a.includes('--print-only')) {
      const oi = a.indexOf('--out');
      const out = path.resolve(c.top, oi >= 0 ? a[oi + 1] : 'docs/brain/STATUS.md');
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, md);
    }
    const w = s.rows.filter(r => r.state === 'working');
    console.log(`${s.pct}% (${s.done}/${s.total}) ETA ${fmtEta(s.etaMin)} | working ${w.length} | review ${s.rows.filter(r => r.state === 'review').length} | blocked ${s.rows.filter(r => r.state === 'blocked').length}`);
  } catch (e) { console.error(e.message); process.exit(2); }
}
