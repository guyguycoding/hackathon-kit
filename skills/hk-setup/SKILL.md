---
name: hk-setup
description: Use at the start of a hackathon (or when a new laptop/agent joins) to set up the repo and prove every agent can claim, write, commit and push before any real work. Covers init, labels, the Obsidian brain folder, jcode hooks and preflight.
---

# Hackathon setup (before kickoff)

1. In the team repo's main checkout (path without spaces): `node ~/hackathon-kit/guards/init.mjs`. Review, commit, push to main. The other laptop pulls.
2. Set `mergeTest` in `hk.config.json` to the project's real test command.
3. Start jcode with the hooks. They block orchestrator edits and edits outside task worktrees, and log one event per blocked call:
   ```powershell
   $env:JCODE_HOOK_PRE_TOOL = "node $PWD/tools/hk/orch-hook.mjs"; $env:JCODE_HOOK_TURN_END = $env:JCODE_HOOK_PRE_TOOL
   jcode --socket $env:TEMP\hk.sock serve --server-name hk   # persistent: workers survive the orchestrator's turn
   ```
   Use Windows Terminal, not the IDE terminal (typing bug #1064).
4. Every agent, every laptop: `node tools/hk/hk.mjs preflight --agent <A1|B1|A2|B2>`. All steps must pass. Fix the named step; never start work around it.
5. Smoke test: one tiny `ready` issue per agent; each must reach an open PR via the hk-worker loop. Anything else is a setup bug: fix it now, not mid-event.
6. Open `docs/brain/` in Obsidian as a vault. Humans write mentor advice into `MENTOR_ADVICE.md` the same hour they hear it.
