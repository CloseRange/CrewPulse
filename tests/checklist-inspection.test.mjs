import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
require.extensions[".ts"] = (module, filename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  module._compile(outputText, filename);
};
const { isInspectionIssue, requiresChecklistEvidence, inspectionResults } = require("../src/lib/checklist-inspection.ts");
const { checklistStepSchema } = require("../src/lib/checklist-response.ts");

test("legacy checkbox definitions default to compatible evidence conditions", () => {
  const parsed = checklistStepSchema.parse({ name: "Clean", instructions: "", requiresPhoto: true });
  assert.equal(parsed.responseType, "checkbox");
  assert.equal(parsed.photoCondition, "always");
  assert.equal(parsed.expectedAnswer, null);
  assert.equal(parsed.explanationCondition, "never");
  assert.equal(checklistStepSchema.safeParse({ name: "Clean", instructions: "", requiresPhoto: false,
    responseType: "checkbox", photoCondition: "no" }).success, false);
  assert.equal(checklistStepSchema.safeParse({ name: "Question", instructions: "", requiresPhoto: false,
    responseType: "yes_no", expectedAnswer: null, explanationCondition: "unexpected" }).success, false);
});

test("inspection issues depend on the configured expected answer", () => {
  assert.equal(isInspectionIssue({ answer: false, expectedAnswer: false }), false);
  assert.equal(isInspectionIssue({ answer: false, expectedAnswer: true }), true);
  assert.equal(isInspectionIssue({ answer: true, expectedAnswer: false }), true);
  assert.equal(isInspectionIssue({ answer: false, expectedAnswer: null }), false);
  assert.equal(isInspectionIssue({ answer: null, expectedAnswer: true }), false);
});

test("conditional evidence follows the actual answer, including informational questions", () => {
  assert.equal(requiresChecklistEvidence("always", { answer: null, expectedAnswer: null }), true);
  assert.equal(requiresChecklistEvidence("never", { answer: false, expectedAnswer: true }), false);
  assert.equal(requiresChecklistEvidence("yes", { answer: true, expectedAnswer: null }), true);
  assert.equal(requiresChecklistEvidence("no", { answer: false, expectedAnswer: null }), true);
  assert.equal(requiresChecklistEvidence("no", { answer: null, expectedAnswer: true }), false);
  assert.equal(requiresChecklistEvidence("unexpected", { answer: false, expectedAnswer: false }), false);
  assert.equal(requiresChecklistEvidence("unexpected", { answer: false, expectedAnswer: true }), true);
  assert.equal(requiresChecklistEvidence("unexpected", { answer: false, expectedAnswer: null }), false);
});

test("inspection score excludes informational and unanswered questions", () => {
  const questions = [
    { answer: true, expectedAnswer: true },
    { answer: false, expectedAnswer: false },
    { answer: true, expectedAnswer: true },
    { answer: false, expectedAnswer: true },
    { answer: true, expectedAnswer: false },
    { answer: false, expectedAnswer: null },
    { answer: null, expectedAnswer: true },
  ];
  assert.deepEqual(inspectionResults(questions), { answered: 6, passed: 3, issues: 2, scored: 5, score: 60 });
  assert.deepEqual(inspectionResults([{ answer: true, expectedAnswer: null }]),
    { answered: 1, passed: 0, issues: 0, scored: 0, score: null });
});
