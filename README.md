# Hackathon kit

Skills and small scripts for running a hackathon with AI coding agents (Claude, Codex, jcode) on two laptops. Built from what went wrong at NASA Space Apps 2026 (REDLINE).

It keeps the buffet workflow:
- every task is a GitHub issue in one shared queue;
- each agent claims the next ready task;
- one quality check (tests plus a human approval) runs before a script, not an AI, merges.

GitHub is the only source of truth: a task is done only when its PR is merged.

## What's inside

| Folder | What it is |
|---|---|
| `skills/` | 6 agent skills: `hk-setup`, `hk-worker`, `hk-orchestrator`, `hk-backlog`, `hk-brain`, `hk-merge`. `skills/README.md` says which to use when. |
| `guards/` | Dependency-free Node scripts the skills call. `guards/README.md` has the full command list. <br>`hk.mjs` covers preflight, claim, heartbeat, release, reap, PR, verify-done, log and brain-sync. <br>The others are `board.mjs` (status note), `watch.mjs` (alerts), `merge-gate.mjs`, `orch-hook.mjs` (jcode hook) and `init.mjs` (repo setup). |
| `templates/` | What `init.mjs` copies into a hackathon repo: the `docs/brain/` Obsidian vault, the task issue template, `hk.config.json` and the agent rules. |
| `vendor/` | 4 third-party skills, pinned with their licenses (see `vendor/SOURCES.md`). |
| `JCODE-MAP.md` | Notes covering: <br>- which problem from last time each piece fixes <br>- jcode features <br>- debate verdicts <br>- test and rehearsal results |

## Set up on a laptop (once)

Needs Node 18+, git, the GitHub CLI (`gh auth login`) and jcode.

```bash
git clone https://github.com/guyguycoding/hackathon-kit.git ~/hackathon-kit
cd ~/hackathon-kit
node install.mjs          # installs the skills for Claude Code, Codex and jcode
node --test guards/test/  # should print: pass 11, fail 0
```

To let one jcode swarm mix Claude and Codex workers, add the following under `[agents]` in `~/.jcode/config.toml`. Use model names your accounts actually have.

```toml
swarm_model_selection = true
swarm_model_allowlist = ["claude-haiku-5-5", "gpt-6-luna"]
```

## At the hackathon

Follow the `hk-setup` skill. In short:
1. From the team repo's main checkout, using a path with no spaces: `node ~/hackathon-kit/guards/init.mjs`. Commit and push the result; the other laptop pulls.
2. Set `mergeTest` in `hk.config.json` to the project's test command.
3. Start a persistent jcode server with the hook (commands are in `skills/hk-setup/SKILL.md`). Use Windows Terminal, not the IDE terminal, because of the typing bug.
4. Every agent runs `node tools/hk/hk.mjs preflight --agent <A1|B1|A2|B2>`, and every step must pass.
5. The orchestrator uses `hk-orchestrator`, and workers use `hk-worker`. Humans add the `merge-approved` label, then run `node tools/hk/merge-gate.mjs --merge`.
6. Open `docs/brain/` in Obsidian. Put mentor advice in `MENTOR_ADVICE.md` right away.

## Status (2026-11-17)

Tested:
- 11 offline tests pass.
- On a private test repo:
  - claim races between six agents produce exactly one winner;
  - stale claims are freed;
  - the merge gate behaves correctly.
- A full one-laptop rehearsal: a Haiku orchestrator with Claude and Codex workers.
  - All 4 code tasks were merged.
  - A dependency was respected.
  - An impossible task was blocked honestly.
  - The orchestrator was stopped from editing files.
  - A Codex session took over cleanly.

Not yet tested: a second laptop, a real two-laptop run, and a network drop during a swarm run. Do a short two-laptop rehearsal before the event.
