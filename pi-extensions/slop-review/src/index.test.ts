import { test } from "node:test";
import assert from "node:assert/strict";
import { parseArgs } from "./index.ts";

test("defaults to dirty scope", () => {
  const r = parseArgs("");
  assert.equal(r.scope.kind, "dirty");
  assert.equal(r.requireTests, true);
});

test("parses staged", () => {
  const r = parseArgs("staged");
  assert.equal(r.scope.kind, "staged");
});

test("parses range with head and flags", () => {
  const r = parseArgs('range main HEAD --todo-budget 5 --max-added 100 --no-tests --context "test intent"');
  assert.equal(r.scope.kind, "range");
  assert.equal(r.scope.base, "main");
  assert.equal(r.scope.head, "HEAD");
  assert.equal(r.todoBudget, 5);
  assert.equal(r.maxAdded, 100);
  assert.equal(r.requireTests, false);
  assert.equal(r.context, "test intent");
});

test("parses branch with --base", () => {
  const r = parseArgs("branch --base origin/main");
  assert.equal(r.scope.kind, "branch");
  assert.equal(r.scope.base, "origin/main");
});

test("rejects unknown arguments", () => {
  assert.throws(() => parseArgs("--bogus"), /Unknown argument/);
});

test("rejects invalid todo budget", () => {
  assert.throws(() => parseArgs("--todo-budget -1"), /todo-budget/);
});
