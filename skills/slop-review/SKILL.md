---
name: slop-review
description: Use when you want to find vibe-coding slop signs in agent-generated code before it ships — deterministic gates over a diff, plus an adversarial review loop. This is the harness half of the anti-slop methodology.
---

# Slop review

Vibe coding produces code that *runs* but violates the spirit of engineering: happy-path-only testing, unreviewed shortcuts, debug leftovers, hidden technical debt. This skill and the bundled `/slop-review` command target that failure mode.

## What the deterministic gates check

Run `/slop-review [dirty|staged|branch|range BASE [HEAD]]`. Gates, in severity order:

- **critical — secrets**: hardcoded AWS keys, GitHub/OpenAI tokens, PEM private keys, hardcoded password literals.
- **high — debug-leftovers**: `console.log`, `debugger`, Python `print`, Go `fmt.Print*`, Java `System.out`.
- **high — swallowed-error**: empty `catch {}` blocks.
- **medium — todo-density**: more TODO/FIXME/HACK/XXX markers than budget (default 3).
- **medium — large-change**: a single file with >250 added lines.
- **medium — no-tests**: source files changed without any test files changing.
- **low — hardcoded-url**: literals of the form `https://…` inline.

Gates are syntactic and conservative. They flag review prompts, not verdicts; findings do not prove a defect — read them alongside the code.

## The adversarial loop (what an LLM harness should add)

Deterministic gates catch *patterns*; a sloppy review can still miss semantics. The harness shape — used by the VDD methodology (`method.md` by dollspace-gay) and by /pr-review — adds:

1. **Builder**: the agent that did the work.
2. **Adversary**: a separate reviewer agent, a *fresh context* every turn, negative/cynical prompting, zero patience for lazy output. Never let the builder grade its own work — same-context self-review is untrustworthy.
3. **Fresh context per turn** for the adversary — resists both entropy and politeness/tone bias.
4. **Objective exit**: stop on gates passing + tests green + CI checks — not on "I'm done". VDD uses hallucination-based termination; the safer variant is formal exit conditions (tests, coverage, lint, security scan).
5. **Human hold-out**: humans remain the final gate; slop-review is a review aid, not a merge button.

## How to use inside this repo

- `/slop-review` runs gates only — nothing is executed against the model or the network.
- After fixing findings, re-run. The gates are cheap; run them before committing.
- For semantic review, use /pr-review (or a fresh adversarial session with the commands above in context) — don't rely on gates alone.

## Common slop signs this harness is designed to catch

- Happy-path-only tests → no-tests gate + adversarial review.
- Silent wrong-problem-solving → adversarial review (gates cannot see semantics).
- Unreviewed shortcuts / auth bypass → secrets + adversarial review.
- Debug/print leftovers → debug-leftovers gate.
- Hidden technical debt → large-change + todo-density + human review.
