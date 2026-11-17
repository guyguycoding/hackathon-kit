## Hackathon rules (hk)

Tools live in `tools/hk/`. GitHub is the only source of truth. Done = merged PR or issue closed as completed; nothing else.

**Workers**
1. `node tools/hk/hk.mjs preflight --agent <you>`. If it fails, stop and report the failing step.
2. `node tools/hk/hk.mjs claim --agent <you>`. Work only in the worktree it prints, on the branch it names.
3. Every ~5 min and before each commit: `node tools/hk/hk.mjs heartbeat --issue N`. Exit 3 = stop immediately. Exit 2 = network; keep working.
4. Commit, then `node tools/hk/hk.mjs pr --issue N`. Never say a task is done; the merge gate decides.
5. Stuck after 2 tries: `node tools/hk/hk.mjs release --issue N --reason "<what blocks you>"` (labels it blocked). Out of usage: add `--retry`.

**Orchestrator**: never edits files (a hook blocks it). Write issues, run `board.mjs`, `watch.mjs`, `merge-gate.mjs`, record decisions with `hk.mjs log --kind decision`. When taking over, read `docs/brain/` first.

Read `docs/brain/MENTOR_ADVICE.md` before planning or pitch work.
