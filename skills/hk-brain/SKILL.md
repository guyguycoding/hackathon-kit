---
name: hk-brain
description: Use when recording or recalling hackathon decisions, mentor advice, the plan or handoff notes in docs/brain/ (the team's Obsidian vault). Says who may write which note and how logs sync between laptops.
---

# Hackathon brain (`docs/brain/`, an Obsidian vault)

- `STATUS.md`: written by `board.mjs`. Never edit it. Not committed.
- `MENTOR_ADVICE.md`: humans only. Agents read it and never edit it (the merge gate rejects PRs that touch it). If you hear advice in chat, ask a human to add it.
- `PLAN.md`, `DECISIONS.md`: change them through a normal task PR.
- `log/<laptop>.md`: append-only, one per laptop, so it never conflicts.
  - Add: `node tools/hk/hk.mjs log --kind decision|note|handoff --agent <you> --text "..."`
  - Share: `node tools/hk/hk.mjs brain-sync` (commits only this laptop's log to main).
- Before handing off (end of a shift, a model switch, low usage): write one `--kind handoff` entry covering what is in flight, what is next and open questions. Then brain-sync.
