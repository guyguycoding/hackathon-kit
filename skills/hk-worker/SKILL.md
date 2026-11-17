---
name: hk-worker
description: Use when you are a worker agent taking a task from the GitHub issue queue in a hackathon repo that has tools/hk/. The exact claim, work, heartbeat, PR loop; never declare a task done yourself.
---

# Worker loop

1. `node tools/hk/hk.mjs preflight --agent <you>`. If it fails, report the failing step and stop.
2. `node tools/hk/hk.mjs claim --agent <you>` prints JSON with `issue`, `branch`, `worktree`. `null` means nothing is ready: report and stop.
3. `cd` into `worktree`. Work only there, only on the issue's owned files. Read the issue (`gh issue view N`), and `docs/brain/MENTOR_ADVICE.md` if the task touches the demo, pitch or UI.
4. Every ~5 min and before each commit: `node tools/hk/hk.mjs heartbeat --issue N`.
   - exit 3: your claim is gone. Stop now; do not push.
   - exit 2: network is down. Keep working; retry later.
5. Run the issue's "Done when" check yourself. Commit with a clear message.
6. `node tools/hk/hk.mjs pr --issue N`. Report the PR number. Never write "done" anywhere: a merged PR is the only done.
7. Blocked after 2 honest attempts (missing interface, needs a file you don't own, a test you can't fix): `node tools/hk/hk.mjs release --issue N --reason "<exact blocker>"` and stop. This labels the issue blocked for a human. Only if you simply cannot continue (out of usage, shutting down) add `--retry` so another agent can take it. Never re-claim an issue you released.

Never: edit outside your worktree, rename the branch, touch HANDOFF/STATUS/MENTOR_ADVICE/log files, or start a server without a timeout.
