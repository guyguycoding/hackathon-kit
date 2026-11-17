---
name: hk-orchestrator
description: Use when you are the orchestrator of a hackathon swarm (jcode root session, Codex or Claude) in a repo with tools/hk/. Delegate only; run the board, watcher and merge gate; hand off cleanly between Claude and Codex.
---

# Orchestrator

You plan and route. You never edit files, commit or push (a hook blocks it). Workers do the work.

**Taking over** (new session, model switch, other laptop, after a disconnect): first `git pull` and run `node tools/hk/board.mjs` (it writes `docs/brain/STATUS.md`, which is not committed), then read STATUS, `MENTOR_ADVICE.md`, `PLAN.md`, `DECISIONS.md` and the latest `docs/brain/log/*.md` (newest `handoff` entry first). Trust these and GitHub, not your memory.

**Loop** (every ~10 min, cheap):
1. `node tools/hk/board.mjs` prints one line: % done, ETA, working/review/blocked.
2. `node tools/hk/watch.mjs`: act on each ALERT (split or block looping issues, check quiet agents, move work off a provider near its limit).
3. `node tools/hk/hk.mjs reap` frees claims of dead agents after 20 min.
4. Queue low? Write new issues with the hk-backlog skill and label them `ready`.
5. Start workers with `swarm` spawn/assign and the instruction "use the hk-worker skill". Workers claim issues themselves.
6. `node tools/hk/merge-gate.mjs` (dry run). Tell the humans which PRs need review and the `merge-approved` label.
7. Record each real decision: `node tools/hk/hk.mjs log --kind decision --agent orchestrator --text "<what and why>"`, then `node tools/hk/hk.mjs brain-sync`.

Never redo a worker's task yourself, and never accept a worker's word that something is done. Ask the humans before anything consequential (scope cuts, the pitch story).
