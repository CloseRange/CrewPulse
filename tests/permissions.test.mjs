import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
require.extensions[".ts"] = (module, filename) => {
  const source = fs.readFileSync(filename, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  module._compile(outputText, filename);
};
const { hasPermission, hasAnyPermission, hasAllPermissions, subordinateIds, wouldCreateReportingCycle, canAssignRole } = require("../src/lib/permissions.ts");

test("unknown and missing permissions are denied, including any/all requirements", () => {
  const crew = ["tasks.view", "recognition.view"];
  assert.equal(hasPermission(crew, "tasks.view"), true);
  assert.equal(hasPermission(crew, "tasks.verify"), false);
  assert.equal(hasPermission(["unknown.key"], "unknown.key"), false);
  assert.equal(hasAnyPermission(crew, ["tasks.verify", "tasks.view"]), true);
  assert.equal(hasAllPermissions(crew, ["tasks.view", "tasks.verify"]), false);
  assert.equal(hasAnyPermission(crew, []), false);
  assert.equal(hasAllPermissions(crew, []), false);
});

test("reporting scope includes direct and indirect reports without looping through cycles", () => {
  const members = [
    { userId: 1, leaderId: 4 },
    { userId: 2, leaderId: 1 },
    { userId: 3, leaderId: 2 },
    { userId: 4, leaderId: 3 },
    { userId: 5, leaderId: null },
  ];
  assert.deepEqual(subordinateIds(members, 1, true), [2]);
  assert.deepEqual(subordinateIds(members, 1), [2, 3, 4]);
  assert.equal(wouldCreateReportingCycle(members, 1, 3), true);
  assert.equal(wouldCreateReportingCycle(members, 1, 1), true);
  assert.equal(wouldCreateReportingCycle(members, 1, 5), false);
  assert.equal(wouldCreateReportingCycle(members, 5, 2), true);
});

test("role delegation requires permission, store scope, lower ranks and no privilege escalation", () => {
  const base = {
    actorId: 1, targetId: 2, actorRank: 30, currentRank: 10, proposedRank: 20,
    inManagementScope: true, actorPermissions: ["employees.assign_role", "tasks.view"],
    proposedPermissions: ["tasks.view"],
  };
  assert.equal(canAssignRole(base), true);
  assert.equal(canAssignRole({ ...base, actorId: 2 }), false);
  assert.equal(canAssignRole({ ...base, inManagementScope: false }), false);
  assert.equal(canAssignRole({ ...base, currentRank: 30 }), false);
  assert.equal(canAssignRole({ ...base, proposedRank: 40 }), false);
  assert.equal(canAssignRole({ ...base, proposedRank: null }), false);
  assert.equal(canAssignRole({ ...base, actorPermissions: ["tasks.view"] }), false);
  assert.equal(canAssignRole({ ...base, proposedPermissions: ["tasks.verify"] }), false);
  assert.equal(canAssignRole({ ...base, proposedPermissions: ["unknown.key"] }), false);
});
