---
name: roborev
description: Use only when the user explicitly invokes /roborev. Runs a code review with roborev inline (foreground, not background) and presents the results.
disable-model-invocation: true
---

# roborev

## Portability

This skill is plain markdown and works in any agent harness. In pi, `/roborev` in this repo's extension (`pi-extensions/roborev/`) drives the same spec via interactive picker dialogs and sends you a pinned spec that already answers the target/mode/type questions — in that case do NOT re-ask. With no picker (other harnesses, or bare `/skill:roborev`), ask as below.

Run a roborev code review **inline** (foreground) and present the results.

## Usage

```
/roborev [commit | --dirty | --branch | --since <ref>] [--type security|design] [--panel <name>|none] [--local]
```

## Explicit invocation only

Invocation must be explicit: literal `/roborev` in this conversation.
Requests such as "review this commit" without one of these explicit mechanisms must use native
behavior and must not run roborev.

## When NOT to invoke this skill

Do NOT invoke this skill when the user is presenting or pasting existing review results.
Messages that contain review findings, verdicts, or summaries are outputs, not requests to
start a new review.

## Ask first

Do **not** run a review until you have confirmed the target and mode with the user.
Parse the arguments after `/roborev`. If the target is already pinned (a commit ref,
`--dirty`, `--branch`, or `--since <ref>`), skip the target question; otherwise ask the user:

> What should I review?
> 1. HEAD (default) or a single commit
> 2. Uncommitted changes (`--dirty`)
> 3. Current branch vs. base (`--branch`)
> 4. Range / commits since a ref
> 5. Specific commits you name

Also confirm, in the same message if not given:
- Review type: default, `security`, or `design` (default: none).
- Daemon or local: default `--wait` (daemon, same as upstream), or `--local` (inline,
  no daemon, streams output) if daemon is unreachable or user asks.

Wait for the user's answer. Do not guess. Do not run a review based on a partial answer.

## Build and validate the command

Validation: any commit/ref you will name must resolve first:

```bash
git rev-parse --verify --end-of-options "$REF" || exit 1
```

Construct the command accordingly (omit `--wait` only if the user explicitly wants a
non-blocking run; otherwise always include it):

- HEAD:            `roborev review --from-skill --wait [--type <type>] [--panel <name>|none] [--local]`
- Single commit:   `roborev review --from-skill <commit> --wait [--type <type>] [--panel <name>|none] [--local]`
- Uncommitted:     `roborev review --from-skill --dirty --wait [--type <type>] [--panel <name>|none] [--local]`
- Branch:          `roborev review --from-skill --branch --wait [--base <branch>] [--type <type>] [--panel <name>|none] [--local]`
- Commits since:   `roborev review --from-skill --since <ref> --wait [--type <type>] [--panel <name>|none] [--local]`
- Range:           `roborev review --from-skill <start> <end> --wait [--type <type>] [--panel <name>|none] [--local]`

If validation fails, inform the user the ref is invalid and stop.

## Run inline

Execute the command in the foreground — do NOT background it. Tell the user what you're
reviewing and that it will block the turn.

If the command fails with `permission denied` or cannot reach the daemon, report that to
the user. Do not start/restart the daemon. You may suggest retrying with `--local`.

## Present the results

Show the verdict prominently (Pass or Fail). If there are findings, list them grouped by
severity with file paths and line numbers so the user can navigate directly. If the review
passed, a brief confirmation is sufficient.

If the review has findings (verdict is Fail), offer to address them:

> Would you like me to fix these findings? You can run `/roborev-fix <job_id>`

Extract the job ID from the review output (the `Enqueued job <id>` line or the review header).

If passed, confirm the result and do not offer `/roborev-fix`.

## Sandbox access

roborev uses a local daemon. If a command fails with `permission denied`, the sandbox may be
blocking access to its loopback port or Unix socket. Retry the same command with
`dangerouslyDisableSandbox: true` if the harness supports it. Do not start or restart the daemon
because a sandboxed status probe cannot reach it.
