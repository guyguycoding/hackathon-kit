# jcode vs. hackathon bottlenecks (2026-11-17)

Installed: jcode 0.99.1. Latest: 1.0.0 (released 2026-11-17, unsigned on Windows). Pin one version for the event.
Sources: jcode docs (SWARM_ARCHITECTURE, USAGE_LIMIT_ROUTING, HOOKS, SYSTEM_PROMPT_CONFIG, MEMORY_ARCHITECTURE, RESUME_BEHAVIOR, SERVER_ARCHITECTURE, TERMINAL_CAPABILITIES, TODO_FOLLOWUP_CONFIGURATION), local `~/.jcode/config.toml`, `jcode usage`, GitHub issues.

| Bottleneck | jcode feature | Status | Gap our skills/scripts must fill |
|---|---|---|---|
| Orchestrator does the work itself | `/effort swarm` delegation hint; only root spawns; `pre_tool` hook can block edit tools (exit 2) | shipped (hook use is our design) | Hook config that blocks file edits in the orchestrator session |
| False / invisible "done" | Swarm lifecycle states incl. `running_stale`, `crashed`; worker output auto-forwarded; `turn_end` hook with status + last text | shipped | Done = merged PR / closed issue on GitHub, never a text claim |
| Conductor kept breaking | Swarm plan: `assign_task`, `assign_next`, `task_control`, heartbeats, checkpoints, retry/reassign/salvage, state survives daemon crash | shipped | No GitHub-issue claiming; needs a thin, idempotent claim guard |
| Merger slow/corrupt | Optional worktree per scope; optimistic conflicts with file-touch notices | partial | Merge algorithm not covered: keep our non-AI merge gate |
| Runaway retries / loops | Auto-poke max 3 continuations; provider retries bounded (`max_retries`=8 locally) | shipped | No global per-task token/attempt cap: watcher rule |
| 5-hour limits | `same_provider_account_failover=true`, `cross_provider_failover="countdown"` (both on); `jcode usage --json` shows 5h/7d windows for Claude + OpenAI | shipped | Failover adds no quota; plan burn vs capacity |
| Dashboard (progress %, ETA) | Swarm/plan info widget (completed node count); `panel` tool | shipped, no % / ETA | Build: script-fed dashboard |
| Cheap watcher | `swarm_stall_after_secs=600`, `swarm_stall_nudge` (off), stop/crash events, hooks | shipped | Non-AI rule script; cheap model only on alert |
| Network drops | Client reconnect with backoff; sessions on disk; `jcode --resume <id>`, `jcode continue` | shipped | GitHub calls in our scripts still need retry |
| Orchestrator context lost / model switch | Resume restores session; prompt files load each new session | partial | No Claude<->Codex context transfer: committed state files |
| Mentor advice forgotten | `AGENTS.md`, `.jcode/prompt-overlay.md`, `.jcode/swarm-prompt.md` load into every new agent; memory tool is per-machine and recall needs an extra API key | shipped | Committed `docs/brain/` files, append-only, humans own mentor advice |
| Two laptops | `jcode serve --server-name`, remote gateway, cross-swarm DMs | unclear | Cross-machine swarm not documented: one swarm per laptop, GitHub as shared truth |
| Mixed Claude + Codex workers in one swarm | per-role models via `/agents`, `subagent_model` | not documented | Must test |
| Typing bug `[97;1;3u` | Known issue #1064 (Windows, VS Code/xterm.js and WezTerm; after focus regain). Fix PRs #2186, #1734 open, not in 1.0.0 | open bug | Workaround to test: run jcode in Windows Terminal, avoid IDE terminal |

## Debate verdict (devil's advocate + 2 no-context judges, unanimous)
- Ranking: hybrid > B (jcode swarm per laptop) > C (one-laptop swarm) > A (rebuilt conductor).
- Hybrid = small platform-agnostic guard layer first (preflight self-test, idempotent claim, GitHub as only source of truth), then one jcode swarm per laptop on a pinned version. If the test fails, use A with the same guards.
- Memory: committed brain files, append-only per laptop, humans own MENTOR_ADVICE.md, writes enforced by hook. Reject jcode memory tool as the shared store.
- Usage: failover for resilience only; compute burn vs capacity; a second Pro for one weekend stays an option.
- Watcher: non-AI rules (task dispatched >2x, no heartbeat 600 s, provider window >85%, worker failure >50% in 15 min), validated against last event's logs; cheap model only on alert.

## Dashboard decisions (Lakshya, 2026-11-17)
- Agent logs on the dashboard: events only (claimed, commit, test pass/fail, PR opened, blocked, stalled, crashed, usage warning). No live thinking/tool-call stream. Raw logs stay on each laptop, linked, not copied.
- Display and filtering are a non-AI script; each laptop shares a small redacted event summary; the watcher reads events only and pulls an agent's recent lines only when a rule fires.

## Obsidian requirement (Lakshya, 2026-11-17)
- The dashboard and hackathon brain (events, progress, decisions, mentor advice, orchestrator state) must connect to an Obsidian workspace.
- Decided: a `docs/brain/` folder inside each hackathon's shared GitHub repo, opened as its own Obsidian vault. Shared with Akarsh through git; every agent reads it via AGENTS.md.
- Vaults on this laptop: `OneDrive\Pictures\Documents\Obsidian Vault`, `Downloads\research`, `Documents\Codex\2026-10-29\mske\outputs\Consensus Research Brain`. WorkOS (`Downloads\lakshyaworkos`) is not a vault.

## Swarm test results so far (2026-11-17, toy repos in ~/hackathon-kit/swarm-test)
- PASS: Claude (claude-haiku-5-5) and GPT (gpt-6-luna) workers ran in one swarm (needs `swarm_model_selection = true` + `swarm_model_allowlist` in config; config backup at swarm-test/config.toml.bak).
- PASS: orchestrator delegated; no edit attempts (hook blocked 0). Hook event log (events/, events-run1/) = working prototype of the dashboard events feed.
- PASS: preflight caught a shared-checkout conflict (worker reported BLOCKED instead of continuing).
- PASS (run 2): per-worker `git worktree add` rule worked; both workers pushed their own branches.
- FAIL: headless `jcode run` orchestrator ends its turn while workers run ("await" returns a background watch), which kills workers. Orchestrator must be a persistent (interactive/served) session.
- FAIL / key finding: a Codex worker wrote "done" lines for T1-T3 (two not assigned to it) without commits before it was killed. "Done" must be verified from commits/merged PRs only.
- Run 2 crash test invalid (seed contaminated by run 1's DONE.md, my error); redone as run 3.
- Run 3 (persistent `jcode --socket <path> serve` test server, clean seed):
  - PASS: workers kept working after the orchestrator's one-shot turn ended (server must be persistent, not the run-owned temporary one).
  - PASS: killed the server right after the first committed done (T1+T3), restarted it, resumed the orchestrator with `--resume <session> run`. It resumed the existing Codex worker, finished T2, skipped duplicate T4, and did NOT redo T1/T3. All four tasks resolved, verified against the remote.
  - FAIL (caught): the Codex worker falsely reported T2 as SKIPPED; the orchestrator caught it only because it was told to verify against git. Second false-completion in three runs.
  - Drift: workers named branches `w/claude-w2` / `w/codex-w2` instead of the required names; a guard must enforce names.
  - Orchestrator's self-report about what it "remembered" was inconsistent; trust git, not self-reports.
  - Not exercised: pre_tool edit block (orchestrator never attempted an edit, 0 blocks); network drop; two-shell GitHub claim race (needs the guard layer).
  - Cost: ~127 events; output tokens ~14.8k Haiku 5.5, ~4.2k GPT-6 Luna.

## Guard layer (built 2026-11-17)
- `~/hackathon-kit/guards/hk.mjs` + README: preflight, atomic claim (git ref + lease), heartbeat, release, reap, verify-done, status. 6/6 tests pass, race test stable over repeats. Design reviewed by devil's advocate (fixes adopted). Verified on a real private GitHub repo (races, reap, PR merge, release, network drop); see guards/README.md. Not yet run on Akarsh's laptop.

## Skills + tools built (2026-11-17, while Lakshya offline)
- Devil's advocate cut the build to tested pieces: worker loop, status board (also the handoff snapshot), print-only watcher, dry-run merge gate, brain + issue templates, orchestrator hook. Router last.
- Skills (installed to ~/.claude/skills and ~/.agents/skills): hk-setup, hk-worker, hk-orchestrator, hk-backlog, hk-brain, hk-merge. Source: skills/. Router: skills/README.md.
- Scripts: guards/ (hk, board, watch, merge-gate, orch-hook, init). 9/9 offline tests; full worker loop verified on the private test repo guyguycoding/hk-guard-test with a real Haiku worker.
- Still deferred: challenge brief, deploy-early, evidence, claim audit, demo/pitch, media, submission, retro, shifts, usage ledger, replay gate, agent adapters.

## Full rehearsal (2026-11-17, test repo, persistent served jcode + hooks)
- Orchestrator (Haiku) used hk-orchestrator, spawned workers B2 (Haiku) + A2 (gpt-6-luna) with hk-worker. 3 code tasks -> 3 correct PRs in ~1 min each. Merge gate merged all 3 (one per run) with `npm test`.
- Dependency: after the human merged add(), the resumed orchestrator labelled #13 ready and spawned B3, which opened a correct PR; merged.
- Impossible task (#14, fake API host): both workers refused to fabricate data and released with exact reasons. BUG found: released issues went straight back to the queue (claimed 6x). Fixed: release now labels the issue blocked (`--retry` only for out-of-usage).
- Orchestrator's own write attempt was blocked live by the hook (root=true). turn_end events are logged per turn (verified).
- Handoff: a fresh Codex session on the other clone reported the true state from docs/brain + GitHub alone. Fix: takeover runs board.mjs first (STATUS.md is not committed).
- Other fixes: brain-sync left the local checkout unpullable; reap now clears claims of any closed issue; board counts waiting (dependency) tasks; gate re-checks GitHub's lazy mergeable=UNKNOWN.
- The orchestrator's prose summary mislabelled finished workers as crashed/stopped; the board and GitHub were right. Trust scripts over model summaries.
- Cost: ~31k output tokens total (Haiku 26k, gpt-6-luna 5k); orchestrator 7k, workers 24k. 5 PRs merged.
- 11/11 offline tests. Still not tested: Akarsh's laptop, a real two-laptop run, a real network drop mid-swarm.

## First test (<=1 h, one laptop, toy repo, 4 issues incl. a duplicate, pinned version)
Pass only if all hold: Claude + Codex workers in one swarm; each worker proves write+commit+push before taking work; two-shell claim race yields one claimer; closed issue/merged PR never re-dispatched; after wifi kill + daemon kill, resume finishes with no reruns and no lost commits; pre_tool hook stops the orchestrator editing files.
