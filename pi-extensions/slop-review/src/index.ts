import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { addedLinesInDiff, runGates, type SlopFinding } from "./gates.ts";
import { diffFor, parseChangedFiles, repoRoot, type DiffScope } from "./git.ts";

const HELP = `Usage:
/slop-review [dirty|staged|branch [--base REF]|range BASE [HEAD]]  (default: dirty)
Deterministic anti-slop gates over the diff. No model, no network.
Flags:
  --todo-budget N    Max TODO/FIXME per file (default 3)
  --max-added N      Warn on files with more added lines (default 250)
  --no-tests         Do not flag source-without-test changes
  --context "intent" Accepted for parity with /pr-review; recorded, not acted on`;

export function parseArgs(args: string): { scope: DiffScope; todoBudget?: number; maxAdded?: number; requireTests: boolean; context?: string } {
  const tokens = args.match(/"[^"]*"|'[^']*'|\S+/g) ?? [];
  let i = 0;
  let scopeKind: DiffScope["kind"] = "dirty";
  let base: string | undefined;
  let head: string | undefined;
  let todoBudget: number | undefined;
  let maxAdded: number | undefined;
  let requireTests = true;
  let context: string | undefined;
  while (i < tokens.length) {
    const t = tokens[i];
    if (t === "dirty" || t === "staged" || t === "branch") { scopeKind = t; i++; continue; }
    if (t === "range") {
      scopeKind = "range";
      base = tokens[i + 1];
      if (!base || base.startsWith("--")) throw new Error("range requires a base ref");
      i += 2;
      // Optional head ref: next token that is not an option.
      if (i < tokens.length && !tokens[i].startsWith("--")) { head = tokens[i]; i++; }
      continue;
    }
    if (t === "--base") { base = tokens[i + 1]; if (!base || base.startsWith("--")) throw new Error("--base requires a ref"); i += 2; continue; }
    if (t === "--todo-budget") { todoBudget = Number(tokens[i + 1]); i += 2; continue; }
    if (t === "--max-added") { maxAdded = Number(tokens[i + 1]); i += 2; continue; }
    if (t === "--no-tests") { requireTests = false; i++; continue; }
    if (t === "--context") { context = tokens[i + 1]?.replace(/^["']|["']$/g, ""); i += 2; continue; }
    throw new Error(`Unknown argument: ${t}\n\n${HELP}`);
  }
  if (scopeKind === "range" && !base) throw new Error("range requires a base ref");
  if (todoBudget !== undefined && (Number.isNaN(todoBudget) || todoBudget < 0)) throw new Error("--todo-budget must be a non-negative number");
  if (maxAdded !== undefined && (Number.isNaN(maxAdded) || maxAdded < 0)) throw new Error("--max-added must be a non-negative number");
  return { scope: { kind: scopeKind, base, head }, todoBudget, maxAdded, requireTests, context };
}

const SEVERITY_ORDER = ["critical", "high", "medium", "low"];

function renderFindings(findings: SlopFinding[]): string {
  if (!findings.length) return "Clean — no slop gate violations.";
  const sorted = [...findings].sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity));
  const lines = [`Found ${findings.length} issue(s):`];
  for (const f of sorted) {
    lines.push(`- [${f.severity}] (${f.gate}) ${f.path}${f.line ? `:${f.line}` : ""} — ${f.message}`);
    if (f.evidence) lines.push(`  evidence: ${f.evidence}`);
  }
  return lines.join("\n");
}

export default function (pi: ExtensionAPI) {
  pi.registerCommand("slop-review", {
    description: "Deterministic anti-slop gates over a diff (dirty/staged/branch/range). No model, no network.",
    handler: async (args, ctx) => {
      try {
        const { scope, todoBudget, maxAdded, requireTests } = parseArgs(args ?? "");
        const cwd = ctx.cwd;
        const root = await repoRoot(cwd);
        const diff = await diffFor(cwd, scope);
        const changedFiles = parseChangedFiles(diff);
        const files: { path: string; content: string; diffAdded?: number }[] = [];
        for (const rel of changedFiles) {
          const abs = path.join(root, rel);
          let content: string;
          try { content = await fs.readFile(abs, "utf8"); }
          catch { continue; } // deleted/untracked in diff but missing on disk — skip with note
          files.push({ path: rel, content, diffAdded: addedLinesInDiff(diff, rel) });
        }
        const findings = runGates(files, { todoBudget, maxAddedLines: maxAdded, requireTests });
        const report = [
          `# Slop review — ${scope.kind}${scope.base ? ` (${scope.base})` : ""}`,
          "",
          `Scope: ${scope.kind} · files changed: ${changedFiles.length} · files analyzed: ${files.length}`,
          "",
          renderFindings(findings),
          "",
          "Note: gates are deterministic and syntactic. They flag patterns associated with vibe-coding slop; they do not prove correctness or security.",
        ].join("\n");
        pi.sendMessage({ customType: "slop-review", content: report, display: true });
        ctx.ui.notify(`Slop review: ${findings.length} gate finding(s)`, findings.some(f => f.severity === "critical" || f.severity === "high") ? "error" : "warning");
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        ctx.ui.notify(message, "error");
        pi.sendMessage({ customType: "slop-review", content: `/slop-review failed: ${message}`, display: true });
      }
    },
  });
}
