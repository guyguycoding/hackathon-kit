#!/usr/bin/env node
// Set up a hackathon repo for the hk workflow. Run once from inside the repo's main checkout:
//   node <kit>/guards/init.mjs [--no-labels]
// Copies the tools to tools/hk/, brain + issue templates (never overwrites), adds rules to AGENTS.md, ignores .hk/, creates labels.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ctx, gh } from './hk.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const tpl = path.join(here, '..', 'templates');
const c = ctx();
const done = [];
fs.mkdirSync(path.join(c.top, 'tools', 'hk'), { recursive: true });
for (const f of ['hk.mjs', 'board.mjs', 'watch.mjs', 'merge-gate.mjs', 'orch-hook.mjs']) fs.copyFileSync(path.join(here, f), path.join(c.top, 'tools', 'hk', f));
done.push('tools/hk/ (5 scripts, overwritten with the kit version)');
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
for (const src of walk(tpl)) {
  const rel = path.relative(tpl, src);
  if (rel === 'AGENTS.hk.md') continue;
  const dst = path.join(c.top, rel);
  if (fs.existsSync(dst)) { done.push(`kept existing ${rel}`); continue; }
  fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(src, dst); done.push(`added ${rel}`);
}
const agents = path.join(c.top, 'AGENTS.md');
const rules = fs.readFileSync(path.join(tpl, 'AGENTS.hk.md'), 'utf8');
const cur = fs.existsSync(agents) ? fs.readFileSync(agents, 'utf8') : '';
if (!cur.includes('## Hackathon rules (hk)')) { fs.writeFileSync(agents, (cur ? cur.trimEnd() + '\n\n' : '') + rules); done.push('AGENTS.md: added hk rules'); }
const gi = path.join(c.top, '.gitignore');
const giCur = fs.existsSync(gi) ? fs.readFileSync(gi, 'utf8') : '';
const add = ['.hk/', 'docs/brain/STATUS.md', 'docs/brain/.obsidian/workspace*.json'].filter(l => !giCur.split(/\r?\n/).includes(l));
if (add.length) { fs.appendFileSync(gi, (giCur && !giCur.endsWith('\n') ? '\n' : '') + add.join('\n') + '\n'); done.push(`.gitignore: ${add.join(', ')}`); }
if (!process.argv.includes('--no-labels') && c.repo) {
  for (const [name, color] of [['ready', '0e8a16'], ['blocked', 'b60205'], ['review', 'fbca04'], ['merge-approved', '1d76db']]) {
    const r = gh(['label', 'create', name, '-R', c.repo, '--color', color, '--force'], { cwd: c.top });
    done.push(`label ${name}: ${r.code === 0 ? 'ok' : 'FAILED ' + r.stderr.slice(0, 80)}`);
  }
}
console.log(done.map(d => '- ' + d).join('\n'));
console.log('\nNext: review, commit and push these files to main, then each agent runs: node tools/hk/hk.mjs preflight --agent <name>');
