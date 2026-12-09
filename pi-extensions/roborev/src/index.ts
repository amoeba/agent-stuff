import { type ExtensionAPI } from "@earendil-works/pi-coding-agent";

type ReviewType = "default" | "security" | "design";
type ReviewMode = "daemon" | "local";

type Target =
  | { kind: "head" }
  | { kind: "commit"; ref: string }
  | { kind: "dirty" }
  | { kind: "branch"; base?: string }
  | { kind: "since"; ref: string }
  | { kind: "range"; start: string; end: string };

interface ParsedArgs {
  type?: string;
  local: boolean;
  dirty: boolean;
  branch: boolean;
  since?: string;
  base?: string;
  panel?: string;
  positional: string[];
}

function parseArgs(args: string): ParsedArgs {
  const tokens = (args ?? "").split(/\s+/).filter(Boolean);
  const out: ParsedArgs = { local: false, dirty: false, branch: false, positional: [] };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === "--dirty") out.dirty = true;
    else if (t === "--branch") out.branch = true;
    else if (t === "--local") out.local = true;
    else if (t === "--since") out.since = tokens[++i];
    else if (t === "--type") out.type = tokens[++i];
    else if (t === "--base") out.base = tokens[++i];
    else if (t === "--panel") out.panel = tokens[++i];
    else if (t === "--wait") { /* always implied */ }
    else out.positional.push(t);
  }
  return out;
}

function targetFromArgs(parsed: ParsedArgs): Target | undefined {
  if (parsed.dirty) return { kind: "dirty" };
  if (parsed.branch) return { kind: "branch", base: parsed.base };
  if (parsed.since) return { kind: "since", ref: parsed.since };
  if (parsed.positional.length === 2) {
    return { kind: "range", start: parsed.positional[0], end: parsed.positional[1] };
  }
  if (parsed.positional.length === 1) {
    return { kind: "commit", ref: parsed.positional[0] };
  }
  return undefined; // let the user pick
}

/** Human-readable command spec, handed to the agent verbatim. */
function describeTarget(target: Target, mode: ReviewMode, type: ReviewType, panel?: string): string {
  const parts: string[] = [];
  switch (target.kind) {
    case "head":
      parts.push("HEAD");
      break;
    case "commit":
      parts.push(`commit ${target.ref}`);
      break;
    case "dirty":
      parts.push("uncommitted changes (--dirty)");
      break;
    case "branch":
      parts.push(`current branch${target.base ? ` vs ${target.base}` : ""} (--branch)`);
      break;
    case "since":
      parts.push(`commits since ${target.ref} (--since)`);
      break;
    case "range":
      parts.push(`range ${target.start}..${target.end}`);
      break;
  }
  const flags: string[] = [];
  if (type !== "default") flags.push(`--type ${type}`);
  if (panel) flags.push(`--panel ${panel}`);
  if (mode === "local") flags.push("--local");
  flags.push("--wait");
  let cmd: string;
  switch (target.kind) {
    case "head":
      cmd = `roborev review --from-skill ${flags.join(" ")}`;
      break;
    case "commit":
      cmd = `roborev review --from-skill ${target.ref} ${flags.join(" ")}`;
      break;
    case "dirty":
      cmd = `roborev review --from-skill --dirty ${flags.join(" ")}`;
      break;
    case "branch":
      cmd = `roborev review --from-skill --branch ${target.base ? `--base ${target.base} ` : ""}${flags.join(" ")}`;
      break;
    case "since":
      cmd = `roborev review --from-skill --since ${target.ref} ${flags.join(" ")}`;
      break;
    case "range":
      cmd = `roborev review --from-skill ${target.start} ${target.end} ${flags.join(" ")}`;
      break;
  }
  return `Target: ${parts.join("")}\nExact command: ${cmd}`;
}

export default function (pi: ExtensionAPI) {
  pi.registerCommand("roborev", {
    description:
      "Run a roborev code review inline (foreground). Asks what to review (HEAD / commit / uncommitted / branch / range) before running.",
    handler: async (args, ctx) => {
      const parsed = parseArgs(args ?? "");

      // Fast path: target pinned entirely via args; no UI needed.
      const pinned = targetFromArgs(parsed);

      let target: Target | undefined;
      let mode: ReviewMode;
      let type: ReviewType;
      let panel = parsed.panel;

      if (!ctx.hasUI) {
        // Headless: do not prompt. Fall back to args + skill defaults.
        target = pinned ?? { kind: "head" };
        mode = parsed.local ? "local" : "daemon";
        type = parsed.type === "security" || parsed.type === "design" ? parsed.type : "default";
      } else {
        // Target
        if (pinned) {
          target = pinned;
        } else {
          const kind = await ctx.ui.select("What should I review?", [
            "HEAD",
            "single commit",
            "uncommitted changes (--dirty)",
            "current branch (--branch)",
            "commits since a ref (--since)",
            "range of commits",
          ]);
          if (kind == null) {
            ctx.ui.notify("roborev: cancelled.", "warning");
            return;
          }
          if (kind === "HEAD") {
            target = { kind: "head" };
          } else if (kind === "single commit") {
            const ref = await ctx.ui.input("Commit ref", "e.g. abc1234");
            if (ref == null || ref.trim() === "") return;
            target = { kind: "commit", ref: ref.trim() };
          } else if (kind === "uncommitted changes (--dirty)") {
            target = { kind: "dirty" };
          } else if (kind === "current branch (--branch)") {
            const base = await ctx.ui.input("Base branch (optional)", "default: auto-detect");
            target = { kind: "branch", base: base?.trim() || undefined };
          } else if (kind === "commits since a ref (--since)") {
            const ref = await ctx.ui.input("Commit ref (exclusive)", "e.g. v0.1.0 or HEAD~5");
            if (ref == null || ref.trim() === "") return;
            target = { kind: "since", ref: ref.trim() };
          } else {
            const start = await ctx.ui.input("Range start", "e.g. abc1234");
            if (start == null || start.trim() === "") return;
            const end = await ctx.ui.input("Range end", "e.g. def5678");
            if (end == null || end.trim() === "") return;
            target = { kind: "range", start: start.trim(), end: end.trim() };
          }
        }

        // Type
        const typeChoice = parsed.type
          ? null
          : await ctx.ui.select("Review type", ["default", "security", "design"]);
        type =
          parsed.type && ["security", "design"].includes(parsed.type)
            ? (parsed.type as ReviewType)
            : ((typeChoice as ReviewType) ?? "default");
        if (parsed.type && !["security", "design"].includes(parsed.type)) {
          ctx.ui.notify(`roborev: ignoring unknown --type "${parsed.type}"`, "warning");
          type = "default";
        }

        // Mode
        mode = parsed.local
          ? "local"
          : ((await ctx.ui.select("Review mode", ["daemon (default)", "--local (inline, no daemon)"])) ===
              "--local (inline, no daemon)"
            ? "local"
            : "daemon");
      }

      if (!target) {
        ctx.ui.notify("roborev: cancelled.", "warning");
        return;
      }

      const spec = describeTarget(target, mode, type, panel);

      pi.sendUserMessage(
        [
          "Use the `roborev` skill to run a roborev review INLINE (foreground — do NOT background it).",
          "",
          "The user confirmed the following spec interactively via the /roborev picker — do NOT re-ask about the target.",
          "",
          spec,
          "",
          "Validate any refs per the skill (`git rev-parse --verify --end-of-options <ref>`), build and run the exact command, and present the verdict plus findings grouped by severity. Offer the fix step on Fail.",
        ].join("\n"),
        { expandPromptTemplates: true },
      );
    },
  });
}
