# /roborev

`/roborev` runs a roborev code review inline (foreground), with an interactive picker in pi.

- **Skill**: `skills/roborev/SKILL.md` — plain markdown, portable across harnesses. Do not modify it in a way that breaks other harnesses; keep the "ask before running" contract.
- **Extension**: `pi-extensions/roborev/src/index.ts` — adds `/roborev` to pi. Uses `ctx.ui` dialogs to confirm the target (HEAD / commit / uncommitted / branch / commits since a ref / range of commits), review `--type`, and mode (daemon vs `--local`), then hands a pinned spec to the agent via `pi.sendUserMessage(...)`. The agent executes the review inline per the skill.
- **Skill path**: `/skill:roborev` (or copied SKILL.md in other harnesses). The agent asks you the same questions in plain text, then runs the review inline.

Target/mode/type flags: `--dirty`, `--branch` (+ optional `--base`), `--since <ref>`, a single commit (`/roborev abc1234`), a range (`/roborev abc1234 def5678`), `--type security|design`, `--local`.
