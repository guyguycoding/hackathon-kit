---
name: hk-backlog
description: Use when writing or splitting hackathon task issues for the GitHub queue. Produces small issues with owned files, shared files, dependencies and a runnable done-check, labelled ready only when they can start.
---

# Writing task issues

Use `.github/ISSUE_TEMPLATE/task.md`. Rules:
- One outcome per issue, about 45 min of agent work. Split anything bigger, and anything claimed twice without a PR.
- **Owned files** listed explicitly; two ready issues never own the same file. Shared files (tests, configs, package.json) are listed with a reason.
- **Depends on**: label `ready` only when every dependency is merged. Interfaces and the data schema go first, with working placeholders, before parallel tasks.
- **Done when**: a command or visible check anyone can run. "Looks good" is not a check.
- Pitch, demo and story tasks cite `docs/brain/PLAN.md` and `MENTOR_ADVICE.md`.

Create with `gh issue create --title "..." --body-file body.md`, then `gh issue edit N --add-label ready` once it is unblocked.
