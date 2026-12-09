/**
 * Deterministic slop gates for AI-generated code.
 *
 * These checks are purely syntactic: they flag patterns associated with
 * "vibe coding" output (unreviewed shortcuts, debug leftovers, snapshot
 * literals, swallowed errors, missing tests). They are deliberately
 * conservative — findings are review prompts, not verdicts.
 */

export type Severity = "critical" | "high" | "medium" | "low";

export interface SlopFinding {
  gate: string;
  severity: Severity;
  path: string;
  line?: number;
  message: string;
  evidence?: string;
}

export interface ChangedFile {
  /** Repo-relative path of the changed file. */
  path: string;
  /** Full text of the file after the change ("new" version). */
  content: string;
  /** Heuristic: path looks like a test file. */
  isTest?: boolean;
  /** Number of added lines in the diff for this file (as counted by addedLinesInDiff). */
  diffAdded?: number;
}

export interface GateOptions {
  /** Max TODO/FIXME markers allowed before the gate trips (default 3). */
  todoBudget?: number;
  /** Flag large single-file changes (default 250 added lines). */
  maxAddedLines?: number;
    /** Allow a changed source file with no nearby test change (default false = flag). */
  requireTests?: boolean;
}

const DEFAULT_TODO_BUDGET = 3;
const DEFAULT_MAX_ADDED_LINES = 250;

const SECRET_PATTERNS: { name: string; regex: RegExp }[] = [
  { name: "AWS access key", regex: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: "GitHub token", regex: /\b(ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{20,}\b/ },
  { name: "OpenAI-style key", regex: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
  { name: "PEM private key", regex: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { name: "hardcoded password literal", regex: /(?:password|passwd|pwd|secret|token|api[_-]?key)\s*[:=]\s*["'][^"']{6,}["']/i },
  { name: "hardcoded AWS credential", regex: /\baws(?:_?access(?:_?key(?:_id)?|secret(?:_access)?(?:_key)?))\b/i },
];

const DEBUG_PATTERNS: { name: string; regex: RegExp }[] = [
  { name: "console.log", regex: /\bconsole\.(log|debug|info|warn|error)\s*\(/ },
  { name: "debugger statement", regex: /\bdebugger\b/ },
  { name: "print statement (python)", regex: /^\s*print\s*\(/m },
  { name: "fmt.Print* (go)", regex: /\bfmt\.Print(?:ln|f|t|v|h)?\s*\(/ },
  { name: "System.out (java)", regex: /\bSystem\.out\./ },
];

const EMPTY_CATCH = /catch\s*(?:\([^)]*\))?\s*\{\s*\}/;
const URL_PATTERN = /https?:\/\/[^\s"'`)\]}>」]+/g;

function lineOf(content: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < content.length; i++) if (content[i] === "\n") line++;
  return line;
}

function fileIsTest(path: string): boolean {
  return /(^|\/)(test|tests|__tests__|spec|specs)\/|\.(test|spec)\.[^.]+$|_test\.[^.]+$|\.test\.[^.]+$/i.test(path);
}

function looksCode(path: string): boolean {
  return /\.(ts|tsx|js|jsx|mjs|cjs|go|rs|py|rb|java|kt|swift|c|cc|cpp|h|hpp|cs|ts\.)$/i.test(path);
}

/** Count added lines in a unified diff touching the given file. */
export function addedLinesInDiff(diff: string, path: string): number {
  let inFile = false;
  let added = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      const match = line.match(/ b\/(.+)$/m);
      inFile = !!match && match[1] === path;
      continue;
    }
    if (!inFile) continue;
    if (line.startsWith("+++")) continue;
    if (line.startsWith("+")) added++;
  }
  return added;
}

export function runGates(files: ChangedFile[], options: GateOptions = {}): SlopFinding[] {
  const findings: SlopFinding[] = [];
  const todoBudget = options.todoBudget ?? DEFAULT_TODO_BUDGET;
  const maxAdded = options.maxAddedLines ?? DEFAULT_MAX_ADDED_LINES;
  const requireTests = options.requireTests ?? true;

  let anySourceChanged = false;
  let anyTestChanged = false;

  for (const file of files) {
    const path = file.path;
    const content = file.content;
    const isTest = file.isTest ?? fileIsTest(path);
    const isCode = looksCode(path);

    // Secrets gate (critical) — never expected in committed code.
    for (const pattern of SECRET_PATTERNS) {
      const re = new RegExp(pattern.regex.source, pattern.regex.flags.includes("g") ? pattern.regex.flags : pattern.regex.flags + "g");
      for (const match of content.matchAll(re)) {
        findings.push({
          gate: "secrets", severity: "critical", path, line: lineOf(content, match.index ?? 0),
          message: `Possible hardcoded credential (${pattern.name})`,
          evidence: match[0].slice(0, 120),
        });
      }
    }

    // Debug leftovers (high).
    for (const pattern of DEBUG_PATTERNS) {
      const re = new RegExp(pattern.regex.source, pattern.regex.flags.includes("g") ? pattern.regex.flags : pattern.regex.flags + "g");
      for (const match of content.matchAll(re)) {
        findings.push({
          gate: "debug-leftovers", severity: "high", path, line: lineOf(content, match.index ?? 0),
          message: `Debug/output leftover (${pattern.name})`,
          evidence: match[0].slice(0, 120),
        });
      }
    }

    // Swallowed errors (high).
    for (const match of content.matchAll(new RegExp(EMPTY_CATCH.source, "g"))) {
      findings.push({
        gate: "swallowed-error", severity: "high", path, line: lineOf(content, match.index ?? 0),
        message: "Empty catch block swallows an error",
        evidence: match[0].slice(0, 120),
      });
    }

    // TODO/FIXME density (medium).
    const todoMatches = [...content.matchAll(/\b(TODO|FIXME|HACK|XXX)\b/g)];
    if (todoMatches.length > todoBudget) {
      findings.push({
        gate: "todo-density", severity: "medium", path,
        message: `${todoMatches.length} TODO/FIXME/HACK/XXX markers (budget ${todoBudget})`,
        evidence: `${path}: ${todoMatches.length} markers`,
      });
    }

    // Hardcoded URLs/endpoints (low) — warn, not fail.
    const urls = [...content.matchAll(URL_PATTERN)].map(m => m[0].slice(0, 120));
    for (const url of urls) {
      findings.push({
        gate: "hardcoded-url", severity: "low", path,
        message: "Hardcoded URL (move to config/env)", evidence: url,
      });
    }

    // Oversized change (medium).
    if (file.diffAdded !== undefined && file.diffAdded > maxAdded) {
      findings.push({
        gate: "large-change", severity: "medium", path,
        message: `${file.diffAdded} added lines (budget ${maxAdded}) — a large change is a slop multiplier`,
      });
    }

    if (isCode && !isTest) anySourceChanged = true;
    if (isTest) anyTestChanged = true;
  }

  // Missing test coverage gate: source changed without any test change.
  if (requireTests && anySourceChanged && !anyTestChanged) {
    findings.push({
      gate: "no-tests", severity: "medium", path: ".",
      message: "Source files changed but no test files changed — verify the happy path is not the only thing covered",
    });
  }

  return findings;
}
