# Hackathon brain

Open this `docs/brain/` folder as an Obsidian vault. Every agent reads it (see AGENTS.md).

| Note | Who writes it | What it is |
|---|---|---|
| [[STATUS]] | `board.mjs` (script, every few minutes) | Progress %, ETA, who is working on what, alerts, recent events. Not committed. |
| [[MENTOR_ADVICE]] | Humans only | Mentor and judge advice. Always applies. Agents never edit it. |
| [[PLAN]] | Humans + orchestrator (via PR) | Scope, must-haves, judging criteria, story/narrative. |
| [[DECISIONS]] | Humans + orchestrator (via PR) | Decisions with the reason, newest first. |
| `log/<laptop>.md` | `hk.mjs log` (append-only, one file per laptop) | Running notes, handoffs, decisions made mid-run. |

Orchestrator handoff (Claude <-> Codex, or after a disconnect): read STATUS, MENTOR_ADVICE, PLAN, DECISIONS, then the latest `log/` notes. Never trust a previous session's memory over these files and GitHub.
