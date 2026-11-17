#!/usr/bin/env node
// Watcher. Plain rules, no AI. Prints alerts; optionally runs one command per new batch of alerts (e.g. a cheap model or a toast).
// Usage: node watch.mjs [--loop 120] [--on-alert "cmd ..."]   (alert text is passed in the HK_ALERTS env var)
// Thresholds: hk.config.json at the repo root, key "watch" (see DEFAULTS). Exit 1 if there are new alerts (single run).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ctx, event } from './hk.mjs';
import { snapshot } from './board.mjs';

export const DEFAULTS = { maxClaimsPerIssue: 2, quietMin: 10, usagePct: 85, failWindowMin: 15, failRate: 0.5, failMinEvents: 4, repeatAfterMin: 30 };
const FAIL = new Set(['fail', 'lost', 'not-ours', 'error', 'crashed', 'stopped']);

export function config(c) {
  const f = path.join(c.top, 'hk.config.json');
  const user = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')).watch || {} : {};
  return { ...DEFAULTS, ...user };
}

function allEvents(c) {
  const dir = path.join(c.hk, 'events');
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.jsonl')))
    for (const l of fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean)) { try { out.push(JSON.parse(l)); } catch {} }
  return out;
}

export function usage() {
  const cmd = process.env.HK_USAGE_CMD ? process.env.HK_USAGE_CMD.split(' ') : ['jcode', 'usage', '--json'];
  const r = spawnSync(cmd[0], cmd.slice(1), { encoding: 'utf8', shell: false, windowsHide: true, timeout: 30000 });
  if (r.status !== 0) return null;
  try {
    return JSON.parse(r.stdout).providers.flatMap(p => (p.limits || []).map(l => ({ provider: p.provider_name.replace(/\s*\(.*\)$/, ''), name: l.name, pct: l.usage_percent, reset: l.reset_in })));
  } catch { return null; }
}

export function rules(c, cfg, { snap, events, limits, now = Date.now() }) {
  const alerts = [];
  const won = {};
  for (const e of events) if (e.cmd === 'claim' && e.result === 'won') won[e.issue] = (won[e.issue] || 0) + 1;
  for (const [n, k] of Object.entries(won)) {
    const row = snap.rows.find(r => String(r.n) === n);
    if (k > cfg.maxClaimsPerIssue && row && row.state !== 'done') alerts.push({ key: `loop-${n}`, msg: `#${n} has been claimed ${k} times and is not done: likely a loop. Split it, fix its spec, or label it blocked.` });
  }
  for (const r of snap.rows) {
    if (r.state === 'working' && r.quietMin >= cfg.quietMin) alerts.push({ key: `quiet-${r.n}`, msg: `#${r.n}: ${r.agent} has shown no heartbeat for ${r.quietMin} min. Check it is alive; reap frees it at 20 min.` });
    if (r.state === 'blocked') alerts.push({ key: `blocked-${r.n}`, msg: `#${r.n} is blocked and needs a human decision.` });
  }
  for (const l of limits || []) if (l.pct >= cfg.usagePct) alerts.push({ key: `usage-${l.provider}-${l.name}`, msg: `${l.provider} ${l.name} at ${l.pct}% (resets in ${l.reset}). Move work to the other provider or pause low-value tasks.` });
  const recent = events.filter(e => now - Date.parse(e.t) <= cfg.failWindowMin * 60000 && e.result);
  const bad = recent.filter(e => FAIL.has(e.result));
  if (recent.length >= cfg.failMinEvents && bad.length / recent.length > cfg.failRate)
    alerts.push({ key: 'failrate', msg: `${bad.length} of ${recent.length} agent events failed in the last ${cfg.failWindowMin} min (${[...new Set(bad.map(e => e.cmd + ':' + e.result))].join(', ')}). Stop and check setup (permissions, auth, network).` });
  if (snap.refErrors.length) alerts.push({ key: 'network', msg: 'Cannot reach GitHub for claims. Agents keep working; do not reassign tasks until it is back.' });
  return alerts;
}

// Only report an alert again after repeatAfterMin, so the orchestrator is not spammed.
export function fresh(c, cfg, alerts, now = Date.now()) {
  const f = path.join(c.hk, 'watch-seen.json');
  const seen = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
  const out = alerts.filter(a => !seen[a.key] || now - seen[a.key] >= cfg.repeatAfterMin * 60000);
  for (const a of out) seen[a.key] = now;
  fs.writeFileSync(f, JSON.stringify(seen));
  return out;
}

export function once(c, onAlert) {
  const cfg = config(c);
  const snap = snapshot(c);
  const alerts = fresh(c, cfg, rules(c, cfg, { snap, events: allEvents(c), limits: usage() }));
  const head = `${snap.pct}% (${snap.done}/${snap.total})`;
  if (!alerts.length) { console.log(`${new Date().toISOString().slice(11, 19)} ok ${head}`); return 0; }
  for (const a of alerts) { console.log(`ALERT ${a.msg}`); event(c, { cmd: 'watch', result: 'alert', key: a.key }); }
  if (onAlert) spawnSync(onAlert, { shell: true, stdio: 'inherit', env: { ...process.env, HK_ALERTS: alerts.map(a => a.msg).join('\n') } });
  return 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  const opt = k => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  try {
    const c = ctx();
    const loop = +opt('--loop') || 0;
    if (!loop) process.exit(once(c, opt('--on-alert')));
    for (;;) { try { once(c, opt('--on-alert')); } catch (e) { console.log(`watch error (will retry): ${e.message.slice(0, 160)}`); } Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, loop * 1000); }
  } catch (e) { console.error(e.message); process.exit(2); }
}
