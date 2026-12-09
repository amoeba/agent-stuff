import { test } from "node:test";
import assert from "node:assert/strict";
import { runGates, addedLinesInDiff, type ChangedFile } from "./gates.ts";

const file = (path: string, content: string, extra: Partial<ChangedFile> = {}): ChangedFile => ({ path, content, ...extra });

test("flags hardcoded AWS key", () => {
  const findings = runGates([file("src/config.ts", `const key = "AKIA1234567890ABCDEF";`)]);
  assert.ok(findings.some(f => f.gate === "secrets" && f.severity === "critical"));
});

test("flags hardcoded password", () => {
  const findings = runGates([file("src/config.ts", `const password = "hunter2-very-secret";`)]);
  assert.ok(findings.some(f => f.gate === "secrets"));
});

test("flags console.log debug leftover", () => {
  const findings = runGates([file("src/index.ts", `console.log("debug");\nconst x = 1;`)]);
  assert.ok(findings.some(f => f.gate === "debug-leftovers"));
});

test("flags empty catch", () => {
  const findings = runGates([file("src/index.ts", `try {\n  run();\n} catch {\n}`)]);
  assert.ok(findings.some(f => f.gate === "swallowed-error"));
});

test("flags TODO density above budget", () => {
  const findings = runGates([file("src/index.ts", ["TODO: one", "FIXME: two", "HACK: three", "XXX: four"].join("\n"))], { todoBudget: 3 });
  assert.ok(findings.some(f => f.gate === "todo-density"));
});

test("flags large change", () => {
  const findings = runGates([file("src/big.ts", "// content", { diffAdded: 300 })], { maxAddedLines: 250 });
  assert.ok(findings.some(f => f.gate === "large-change"));
});

test("flags hardcoded URL (low severity)", () => {
  const findings = runGates([file("src/api.ts", `const url = "https://example.com/api/data";`)]);
  assert.ok(findings.some(f => f.gate === "hardcoded-url" && f.severity === "low"));
});

test("flags missing tests when source changed and no tests changed", () => {
  const findings = runGates([file("src/api.ts", "export const x = 1;")]);
  assert.ok(findings.some(f => f.gate === "no-tests"));
});

test("does not flag missing tests when tests changed", () => {
  const findings = runGates([
    file("src/api.ts", "export const x = 1;"),
    file("test/api.test.ts", "test('x', () => {});"),
  ]);
  assert.ok(!findings.some(f => f.gate === "no-tests"));
});

test("does not flag clean code", () => {
  const findings = runGates([
    file("src/api.ts", "export function compute(x: number) { return x * 2; }"),
    file("test/api.test.ts", "test('compute', () => {});"),
  ]);
  assert.equal(findings.length, 0);
});

test("addedLinesInDiff counts additions for a file", () => {
  const diff = [
    "diff --git a/src/a.ts b/src/a.ts",
    "index 111..222 100644",
    "--- a/src/a.ts",
    "+++ b/src/a.ts",
    "@@ -1,2 +1,3 @@",
    " ctx",
    "+added one",
    "+added two",
    " ctx",
    "diff --git a/src/b.ts b/src/b.ts",
    "--- a/src/b.ts",
    "+++ b/src/b.ts",
    "@@ -1 +1 @@",
    "-old",
    "+new",
  ].join("\n");
  assert.equal(addedLinesInDiff(diff, "src/a.ts"), 2);
  assert.equal(addedLinesInDiff(diff, "src/b.ts"), 1);
});
