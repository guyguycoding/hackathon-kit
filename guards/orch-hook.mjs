#!/usr/bin/env node
// jcode hook (pre_tool, turn_end). Enforces two rules outside the model, and logs one event per agent turn.
//  1. File edits are allowed only inside a claimed task worktree (a folder named wt-task-<N>). Nobody edits the main checkout.
//  2. The orchestrator (any session that has used the swarm tool) may not commit, push or write files from bash. It delegates.
// Active only inside a repo that has a .hk folder (run `hk.mjs preflight` once). Exit 2 blocks the tool call.
// Setup: set JCODE_HOOK_PRE_TOOL and JCODE_HOOK_TURN_END to `node <path>/orch-hook.mjs` before starting `jcode serve`.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const E = process.env;
const ev = E.JCODE_HOOK_EVENT || '';
const sid = E.JCODE_HOOK_SESSION_ID || '';
const tool = (E.JCODE_HOOK_TOOL_NAME || '').toLowerCase();
const cwd = E.JCODE_HOOK_CWD || process.cwd();

export function findHk(start) {
  for (let d = path.resolve(start); ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.hk'))) return path.join(d, '.hk');
    if (path.dirname(d) === d) return null;
  }
}

export function editPaths(input) {
  const out = [];
  for (const k of ['file_path', 'filePath', 'path', 'file', 'target']) if (typeof input[k] === 'string') out.push(input[k]);
  const patch = typeof input.patch === 'string' ? input.patch : typeof input.input === 'string' ? input.input : JSON.stringify(input);
  for (const m of patch.matchAll(/\*\*\* (?:Add|Update|Delete) File: ([^\n\\"]+)/g)) out.push(m[1].trim());
  return out;
}

export const inTaskWorktree = (p, base) => path.resolve(base, p).replace(/\\/g, '/').split('/').some(seg => /^wt-task-\d+$/.test(seg));
const EDIT_TOOLS = new Set(['edit', 'write', 'multiedit', 'apply_patch', 'patch', 'str_replace', 'create']);
const ROOT_BASH = /git\s+(commit|push|merge|rebase|reset)|set-content|out-file|add-content|\s>>?\s|tee\s/i;

export function decide({ tool, input, cwd, isRoot }) {
  if (EDIT_TOOLS.has(tool)) {
    const paths = editPaths(input);
    if (isRoot) return 'The orchestrator must not edit files. Create or update a GitHub issue and let a worker claim it (hk.mjs claim).';
    if (paths.length && !paths.every(p => inTaskWorktree(p, cwd))) return `Edits are only allowed inside your task worktree (wt-task-<N>). Run "node hk.mjs claim --agent <you>" and cd into the worktree it prints. Blocked path: ${paths.find(p => !inTaskWorktree(p, cwd))}`;
  }
  if (tool === 'bash' && isRoot && ROOT_BASH.test(JSON.stringify(input))) return 'The orchestrator must not commit, push or write files from bash. Delegate the change to a worker. (Allowed: hk.mjs, board.mjs, watch.mjs, merge-gate.mjs, gh issue ..., read-only git.)';
  return null;
}

if (ev) {
  const hk = findHk(cwd);
  if (!hk) process.exit(0);
  let input = {};
  if (ev === 'pre_tool') { try { input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch {} }
  const rootsF = path.join(hk, 'roots.txt');
  const roots = new Set(fs.existsSync(rootsF) ? fs.readFileSync(rootsF, 'utf8').split(/\s+/) : []);
  if (tool === 'swarm' && !roots.has(sid)) { fs.appendFileSync(rootsF, sid + '\n'); roots.add(sid); }
  const evDir = path.join(hk, 'events'); fs.mkdirSync(evDir, { recursive: true });
  const log = rec => fs.appendFileSync(path.join(evDir, `jcode-${os.hostname()}.jsonl`), JSON.stringify({ t: new Date().toISOString(), machine: os.hostname(), agent: sid.slice(-8), ...rec }) + '\n');
  if (ev === 'turn_end') log({ cmd: 'turn', result: E.JCODE_HOOK_STATUS === 'ok' || !E.JCODE_HOOK_STATUS ? 'ok' : E.JCODE_HOOK_STATUS, model: E.JCODE_HOOK_MODEL, tokens_out: +E.JCODE_HOOK_OUTPUT_TOKENS || 0, root: roots.has(sid) });
  if (ev === 'pre_tool') {
    const why = decide({ tool, input, cwd, isRoot: roots.has(sid) });
    if (why) { log({ cmd: 'hook', result: 'blocked', tool, root: roots.has(sid) }); process.stderr.write('BLOCKED: ' + why); process.exit(2); }
  }
  process.exit(0);
}
