# Hackathon guards (`hk.mjs`)

Small, dependency-free Node script that every agent (jcode swarm worker, Codex, Claude) runs around its task. GitHub is the only source of truth. Built 2026-11-17 from last event's failures and the jcode swarm tests (see ../JCODE-MAP.md).

| Command | What it guarantees |
|---|---|
| `node hk.mjs preflight --agent A2` | Before any work: no spaces in path, git identity, `gh auth`, can write files, can create a claim ref on GitHub, a second create is rejected, can delete it. Prints the failing step. |
| `node hk.mjs claim --agent A2 [--issue N]` | Takes the lowest open `ready` issue that is not blocked/review, has no open PR, is not already done, and is not claimed. Atomic across laptops: creates `refs/claims/N` with a "must not exist" lease; exactly one agent wins. Creates the worktree `../wt-task-N` on branch `task/N-<slug>` (name set by the guard). |
| `node hk.mjs heartbeat --issue N` | Every ~5 min. Exit 3 = your claim was reaped or taken: stop work. Pushes `refs/heartbeats/N`; the claim ref itself never moves. |
| `node hk.mjs release --issue N --reason "..."` | Drops your claim (only if still yours) and comments the reason. |
| `node hk.mjs reap --stale-min 20` | Frees claims whose claim+heartbeat stayed unchanged for 20 min on this machine's clock. Never reaps an issue with an open PR. Clears claims of done issues. Third reap labels the issue `blocked`. |
| `node hk.mjs verify-done --issue N` | The only definition of done: merged PR from `task/N-*`, or issue closed as completed. Agent text and DONE files are ignored. |
| `node hk.mjs status` | One cheap JSON snapshot for the dashboard (ready / claimed / pr-open / blocked). |

| `node hk.mjs pr --issue N` | Pushes the task branch and opens (or finds) its PR with "Closes #N". Refuses empty PRs, uncommitted work, or a lost claim (exit 3). |
| `node hk.mjs log --kind decision --text "..."` / `brain-sync` | Append-only brain log per laptop (`docs/brain/log/<machine>.md`); brain-sync commits only that file to main. |

Other scripts (same folder, copied into each repo's `tools/hk/` by `init.mjs`):
| Script | What it does |
|---|---|
| `init.mjs` | One-time repo setup: tools, `docs/brain/` vault, issue template, AGENTS.md rules, `.gitignore`, labels. Never overwrites existing files. |
| `board.mjs` | Writes `docs/brain/STATUS.md` (Obsidian): % done, ETA (rate over the last 90 min), agents working, quiet agents, queue, recent events, handoff reading order. |
| `watch.mjs [--loop 120] [--on-alert cmd]` | Rule alerts, no AI: issue claimed >2x, agent quiet >=10 min, provider window >=85% (`jcode usage --json`), >50% failed events in 15 min, GitHub unreachable. Same alert repeats only after 30 min. Thresholds in `hk.config.json`. |
| `merge-gate.mjs [--merge]` | Dry run by default. Merges only `task/N-*` PRs labelled `merge-approved`, not draft, mergeable, CI green, `mergeTest` passing on PR+main, no protected files (HANDOFF, STATUS, MENTOR_ADVICE, brain logs). One merge per run. |
| `orch-hook.mjs` | jcode pre_tool hook: file edits only inside `wt-task-N`; the orchestrator (any session that used `swarm`) cannot edit, commit or push. |

Events: each command appends a line to `.hk/events/<machine>.jsonl` (add `.hk/` to `.gitignore`).

## Tests
`node --test test/` (9 tests: the 6 below plus merge-gate rules, watcher rules and the hook's edit rules;, local bare repos + fake `gh`, no network): six agents on two clones race for one issue and exactly one wins; a fast-forward takeover is rejected; merged/closed/in-review issues are never claimed; a stale claim is reaped only after staying unchanged, renewal resets the clock, the reaped owner gets exit 3 and cannot resurrect the claim; open-PR claims are never reaped; third reap blocks; preflight passes and names the failing step.

## Lessons baked in
- Git's `--force-with-lease=<ref>:<sha>` does NOT stop re-creating a ref that was deleted, so claims never move (heartbeats use a separate ref).
- Claim commits are parentless so a claim can never fast-forward over another.

Exit codes: 0 ok, 1 nothing to claim / preflight failed, **2 error or network down (keep working, retry later)**, **3 claim lost: stop work**. Network errors are retried twice (1 s, 3 s) before exit 2.

## Verified on real GitHub (2026-11-17, private repo guyguycoding/hk-guard-test)
- Preflight passes: GitHub accepts custom `refs/claims/*` refs, a second create is rejected, delete works.
- 6 agents on 2 clones racing for issue #1: exactly one winner.
- 6 agents racing the open queue (#1 claimed, #4 closed): #2 and #3 each claimed once, #4 skipped, 4 agents got nothing.
- Heartbeat renewal stopped a reap; unchanged claims were reaped; the reaped owner got exit 3.
- Open PR #5 kept its claim through reaps; after merge, verify-done = true, reap cleared the claim, re-claim refused.
- Release removes the refs and comments the reason on the issue.
- Network down (dead proxy): exit 2 after retries, claim kept; heartbeat works again once the network is back. Fixed: "Failed to connect / Couldn't connect" was not treated as a network error.

## Verified end to end (2026-11-17)
- init on the test repo; a Haiku jcode worker given only "use the hk-worker skill" ran preflight, claimed #8, committed in its worktree and opened PR #9 in ~30 s; the merge gate ran the done-check and merged it; reap cleared the claim and removed the worktree; board went to 80%.
- Live jcode hook: a write outside a task worktree was blocked and no file was created.
- Merge gate held back a PR that touched HANDOFF.md and a PR whose test failed.

## Not yet verified
- Running on Akarsh's laptop.
- An orchestrator session hitting the edit block (unit-tested; the live block test was a worker session).
- `turn_end` events from the hook in a one-shot `jcode run` (none were logged; check with a served session).
- A full swarm run (orchestrator + 4 workers) using these skills.
- Two clones on one machine share `../wt-task-N`; fine on separate laptops, but give each clone its own parent folder when testing on one machine.
