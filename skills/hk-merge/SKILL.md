---
name: hk-merge
description: Use when reviewing or merging hackathon task PRs. Runs the non-AI merge gate (dry run by default) that merges only approved, green, mergeable task PRs, one at a time.
---

# Merging

1. `node tools/hk/merge-gate.mjs` (dry run). Each PR shows `would-merge` or `wait: <reasons>`.
2. A human reviews the `would-merge` PRs and adds the `merge-approved` label (`gh pr edit N --add-label merge-approved`).
3. `node tools/hk/merge-gate.mjs --merge`. It merges at most one PR per run, re-checks the rest on the next run (main moved), runs `mergeTest` from `hk.config.json` on PR+main, and deletes the branch.
4. What a `wait` reason means:
   - conflict: the worker rebases on main.
   - checks not green: the worker fixes them.
   - protected files: drop those changes from the PR.
   - mergeable=UNKNOWN: run again in a minute.
5. Then `node tools/hk/hk.mjs reap` clears the claims of merged tasks.
