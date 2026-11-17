# Vendored third-party skills

Installed 2026-11-16. Source repo, pinned commit, license, and SHA-256 of SKILL.md. Install from this folder, not from the internet.

| Skill | Source | Commit | License | SKILL.md sha256 | Installed to |
|---|---|---|---|---|---|
| frontend-design | anthropics/skills | e4bb5d960d87 | Apache-2.0 | b8009ae690dfa69e | ~/.claude/skills |
| systematic-debugging | obra/superpowers | 22f0b463e7a5 | MIT | 51c6435d98c83c42 | ~/.claude/skills, ~/.agents/skills |
| verification-before-completion | obra/superpowers | 22f0b463e7a5 | MIT | 2befe7fc55bcadaa | ~/.claude/skills, ~/.agents/skills |
| webapp-testing | anthropics/skills | e4bb5d960d87 | Apache-2.0 | 8bc27790f6e6dfc2 | ~/.claude/skills, ~/.agents/skills |

Notes
- superpowers skills mention `superpowers:<name>`; here they are installed without the plugin prefix (e.g. `verification-before-completion`).
- webapp-testing `scripts/with_server.py` starts servers with `shell=True`; on Windows terminate() may leave the child server running. Check for orphan servers after use (last event a leftover server froze the conductor).
- Already available, not vendored: skill-creator (built into Claude Code; Codex ships it in ~/.codex/skills/.system).
- Considered and cut after devil's advocate review: writing-skills, dispatching-parallel-agents, subagent-driven-development, writing-plans, executing-plans, using-git-worktrees, openai playwright/screenshot/gh-fix-ci, ooiyeefei/ccc (no pitch-package skill exists there).
