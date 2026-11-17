#!/usr/bin/env node
// Installs the hk skills (and the vendored helper skills) for Claude Code, Codex and jcode on this laptop.
//   node install.mjs            install / update
//   node install.mjs --check    show what is installed, change nothing
// Claude Code reads ~/.claude/skills; Codex and jcode read ~/.agents/skills.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const kit = path.dirname(fileURLToPath(import.meta.url));
const home = os.homedir();
const targets = { claude: path.join(home, '.claude', 'skills'), agents: path.join(home, '.agents', 'skills') };
const check = process.argv.includes('--check');

const skills = [
  ...fs.readdirSync(path.join(kit, 'skills'), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => ({ name: d.name, src: path.join(kit, 'skills', d.name), to: ['claude', 'agents'] })),
  ...['systematic-debugging', 'verification-before-completion', 'webapp-testing'].map(n => ({ name: n, src: path.join(kit, 'vendor', n), to: ['claude', 'agents'] })),
  { name: 'frontend-design', src: path.join(kit, 'vendor', 'frontend-design'), to: ['claude'] },
];

for (const s of skills) {
  for (const t of s.to) {
    const dst = path.join(targets[t], s.name);
    if (check) { console.log(`${fs.existsSync(path.join(dst, 'SKILL.md')) ? 'ok     ' : 'missing'} ${t}/${s.name}`); continue; }
    fs.mkdirSync(dst, { recursive: true });
    fs.cpSync(s.src, dst, { recursive: true, force: true });
    console.log(`installed ${t}/${s.name}`);
  }
}
if (!check) console.log('\nDone. New agent sessions will see the skills. Run with --check to verify.');
