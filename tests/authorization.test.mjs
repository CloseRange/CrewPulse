import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const require = createRequire(import.meta.url);
const Module = require("node:module");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
require.extensions[".ts"] = (module, filename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  module._compile(outputText, filename);
};

let data;
let session;
let selectedStore;
let rpcCalls;
let rpcError;
let revalidations;

function reset() {
  session = { userId: 1 };
  selectedStore = undefined;
  rpcCalls = [];
  rpcError = null;
  revalidations = [];
  data = {
    cp_user: [
      { id: 1, username: "manager", first_name: "M", last_name: "One", profile_picture: 0, status: 1, is_global_admin: true },
      { id: 2, username: "lead", first_name: "L", last_name: "Two", profile_picture: 0, status: 1, is_global_admin: false },
      { id: 3, username: "crew", first_name: "C", last_name: "Three", profile_picture: 0, status: 1, is_global_admin: false },
      { id: 4, username: "peer", first_name: "P", last_name: "Four", profile_picture: 0, status: 1, is_global_admin: false },
      { id: 5, username: "agm", first_name: "A", last_name: "Five", profile_picture: 0, status: 1, is_global_admin: false },
    ],
    cp_store: [{ id: 11, name: "North", number: "1" }, { id: 12, name: "South", number: "2" }],
    cp_store_user: [
      { user_id: 1, store_id: 11, role_id: 21, leader_id: null, is_primary: true, is_active: true },
      { user_id: 1, store_id: 12, role_id: 24, leader_id: null, is_primary: false, is_active: true },
      { user_id: 2, store_id: 11, role_id: 23, leader_id: 1, is_primary: true, is_active: true },
      { user_id: 3, store_id: 11, role_id: 24, leader_id: 2, is_primary: true, is_active: true },
      { user_id: 4, store_id: 11, role_id: 21, leader_id: null, is_primary: true, is_active: true },
      { user_id: 5, store_id: 11, role_id: 22, leader_id: null, is_primary: true, is_active: true },
    ],
    cp_role: [
      { id: 21, name: "GM", rank: 30 }, { id: 22, name: "AGM", rank: 20 },
      { id: 23, name: "Lead", rank: 10 }, { id: 24, name: "Crew", rank: 0 },
    ],
    cp_permission: [
      { id: 31, key: "tasks.view" }, { id: 32, key: "tasks.verify" },
      { id: 33, key: "employees.manage_all" }, { id: 34, key: "roles.manage_permissions" },
      { id: 40, key: "employees.edit" },
    ],
    cp_role_permission: [
      ...[31, 32, 33, 34, 40].map((permission_id) => ({ role_id: 21, permission_id })),
      ...[31, 32].map((permission_id) => ({ role_id: 22, permission_id })),
      ...[31, 32].map((permission_id) => ({ role_id: 23, permission_id })),
      { role_id: 24, permission_id: 31 },
    ],
  };
  for (const user of data.cp_user) {
    user.hire_date = "2024-01-01T00:00:00Z";
    user.crew_credits = 7;
  }
  for (const member of data.cp_store_user) member.applause_points = 3;
}

class Query {
  constructor(table) { this.table = table; this.filters = []; this.start = 0; this.end = Infinity; }
  select() { return this; }
  eq(key, value) { this.filters.push((row) => row[key] === value); return this; }
  in(key, values) { this.filters.push((row) => values.includes(row[key])); return this; }
  order() { return this; }
  range(start, end) { this.start = start; this.end = end + 1; return this; }
  rows() { return data[this.table].filter((row) => this.filters.every((filter) => filter(row))).slice(this.start, this.end); }
  maybeSingle() { return Promise.resolve({ data: this.rows()[0] ?? null, error: null }); }
  then(resolve, reject) { return Promise.resolve({ data: this.rows(), error: null }).then(resolve, reject); }
}

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "server-only") return {};
  if (request === "next/headers") return { cookies: async () => ({
    get: () => selectedStore ? { value: selectedStore } : undefined,
    set: (_name, value) => { selectedStore = value; },
  }) };
  if (request === "next/navigation") return { redirect: (url) => { throw new Error(`redirect:${url}`); } };
  if (request === "next/cache") return { revalidatePath: (path, type) => { revalidations.push([path, type]); } };
  if (request === "@/lib/session") return { getSession: async () => session, selectedStoreCookie: "crewpulse_store" };
  if (request === "@/lib/cp-db") return {
    createCrewPulseClient: () => ({
      from: (table) => new Query(table),
      rpc: async (name, args) => { rpcCalls.push({ name, args }); return { error: rpcError }; },
    }),
    readPages: async (schema, query) => {
      const rows = [];
      for (let offset = 0; ; offset += 500) {
        const result = await query(offset, offset + 499);
        if (result.error) throw new Error(result.error.message);
        const page = schema.parse(result.data);
        rows.push(...page);
        if (page.length < 500) return rows;
      }
    },
  };
  if (request.startsWith("@/")) return originalLoad.call(this, path.join(root, `${request.slice(2)}.ts`), parent, isMain);
  return originalLoad.call(this, request, parent, isMain);
};

const auth = require("../src/lib/authorization.ts");
const { saveRolePermissions, manageRole } = require("../src/app/actions/roles.ts");
const { selectStore } = require("../src/app/actions/workspace.ts");
const { requirePageAccess } = require("../src/lib/page-access.ts");
const { getEmployeeDirectory, getEmployeeMemberships } = require("../src/lib/employees.ts");
const { manageEmployee } = require("../src/app/actions/employees.ts");
const { manageTeam } = require("../src/app/actions/teams.ts");
const { getTeamDirectory } = require("../src/lib/teams.ts");
const { teamStatistics } = require("../src/lib/team-statistics.ts");

test("team statistics use distinct active people and preserve hidden or missing balances", async () => {
  reset();
  data.cp_store_user.find((member) => member.user_id === 3 && member.store_id === 11).applause_points = 9;
  data.cp_team = [{ id: 1, store_id: 11, leader_id: 2, name: "One", description: null, color: null, icon: null, is_active: true, created_at: "2026-01-01" },
    { id: 2, store_id: 11, leader_id: 2, name: "Two", description: null, color: null, icon: null, is_active: true, created_at: "2026-01-01" }];
  data.cp_team_user = [{ team_id: 1, store_id: 11, user_id: 2 }, { team_id: 1, store_id: 11, user_id: 3 },
    { team_id: 2, store_id: 11, user_id: 2 }, { team_id: 2, store_id: 11, user_id: 4 }];
  const directory = await getTeamDirectory(await auth.getWorkspaceContext());
  assert.deepEqual(teamStatistics(directory.teams[0].members), { count: 2, total: 12, average: 6 });
  assert.deepEqual(teamStatistics(directory.teams[1].members), { count: 2, total: null, average: null });
  assert.deepEqual(teamStatistics([directory.employees.find((person) => person.id === 3), directory.employees.find((person) => person.id === 3)]), { count: 1, total: 9, average: 9 });
  assert.deepEqual(teamStatistics([]), { count: 0, total: 0, average: 0 });
  assert.equal(directory.employees.find((person) => person.id === 4).applausePoints, null);
  assert.deepEqual(directory.employees.find((person) => person.id === 2).teamNames, ["One", "Two"]);
  assert.equal(directory.employees.find((person) => person.id === 3).leaderId, 2);
  data.cp_store_user.find((member) => member.user_id === 3 && member.store_id === 11).applause_points = null;
  const missing = await getTeamDirectory(await auth.getWorkspaceContext());
  assert.equal(teamStatistics(missing.teams[0].members).total, null);
});

test("team action derives actor and selected store, validates input and revalidates teams", async () => {
  reset();
  selectedStore = "12";
  const result = await manageTeam({ operation: "create", name: " Crew ", description: "",
    color: "#123456", icon: "users", leaderId: 1, actorId: 999, storeId: 999 });
  assert.equal(result.success, "Team change saved.");
  assert.deepEqual(rpcCalls[0], { name: "cp_manage_team_checked", args: {
    p_actor_id: 1, p_store_id: 12, p_operation: "create", p_team_id: null,
    p_data: { name: "Crew", description: "", color: "#123456", icon: "users", leader_id: 1 },
  } });
  assert.deepEqual(revalidations, [["/teams", "layout"]]);
  assert.match((await manageTeam({ operation: "add_members", teamId: 1, userIds: [2, 2] })).error, /distinct/);
  assert.match((await manageTeam({ operation: "create", leaderId: 1, name: "A", description: "",
    color: "#fff", icon: "users" })).error, /valid/);
  assert.equal(rpcCalls.length, 1);
  await manageTeam({ operation: "edit", teamId: 1, name: "A", description: "", color: "legacy", icon: null });
  assert.equal(rpcCalls[1].args.p_data.color, "legacy");
  assert.equal(rpcCalls[1].args.p_data.icon, null);
  session = null;
  assert.match((await manageTeam({ operation: "deactivate", teamId: 1 })).error, /Sign in/);
});

test("active memberships select the primary store and apply each store's role", async () => {
  reset();
  let context = await auth.getWorkspaceContext();
  assert.equal(context.current.store.id, 11);
  assert.equal(context.current.role.name, "GM");
  assert.ok(context.current.permissions.includes("roles.manage_permissions"));
  selectedStore = "12";
  context = await auth.getWorkspaceContext();
  assert.equal(context.current.role.name, "Crew");
  assert.deepEqual(context.current.permissions, ["tasks.view"]);
  selectedStore = "999";
  assert.equal((await auth.getWorkspaceContext()).current.store.id, 11);
  assert.equal(await auth.canAccessStore(1, 999), false);
  assert.equal(await auth.canAccessStore(2, 11), false);
});

test("permission lookup is scoped to the authenticated user and active store membership", async () => {
  reset();
  assert.ok((await auth.getUserPermissions(1, 11)).includes("employees.edit"));
  assert.deepEqual(await auth.getUserPermissions(1, 12), ["tasks.view"]);
  assert.deepEqual(await auth.getUserPermissions(1, 99), []);
  assert.deepEqual(await auth.getUserPermissions(2, 11), []);
  data.cp_store_user[1].is_active = false;
  assert.deepEqual(await auth.getUserPermissions(1, 12), []);
});

test("store switching rejects unauthorized and inactive memberships", async () => {
  reset();
  assert.match((await selectStore(99)).error, /do not have access/);
  assert.equal(selectedStore, undefined);
  assert.deepEqual(await selectStore(12), {});
  assert.equal((await auth.getWorkspaceContext()).current.store.id, 12);
  data.cp_store_user[0].is_active = false;
  assert.match((await selectStore(11)).error, /do not have access/);
  data.cp_user[0].status = 2;
  assert.match((await selectStore(12)).error, /do not have access/);
});

test("protected pages reject missing and revoked permissions after store changes", async () => {
  reset();
  await requirePageAccess("/approvals");
  await selectStore(12);
  await assert.rejects(requirePageAccess("/approvals"), /redirect:\/access-denied/);
  await selectStore(11);
  data.cp_role_permission = data.cp_role_permission.filter((item) => !(item.role_id === 21 && item.permission_id === 32));
  await assert.rejects(requirePageAccess("/approvals"), /redirect:\/access-denied/);
  await assert.rejects(requirePageAccess("/not-a-protected-page"), /No navigation access rule/);
});

test("employee directory limits management fields and cross-store memberships", async () => {
  reset();
  data.cp_permission.push({ id: 42, key: "employees.view" });
  data.cp_role_permission.push({ role_id: 21, permission_id: 42 });
  data.cp_store_user.push({ user_id: 3, store_id: 12, role_id: 24, leader_id: null, is_primary: false, is_active: true, applause_points: 3 });
  const workspace = await auth.getWorkspaceContext();
  let directory = await getEmployeeDirectory(workspace);
  const report = directory.employees.find((employee) => employee.id === 3);
  const outside = directory.employees.find((employee) => employee.id === 5);
  assert.equal(report.username, "crew");
  assert.equal(report.roleRank, 0);
  assert.equal(report.applausePoints, 3);
  assert.equal(outside.username, null);
  assert.equal(outside.hireDate, null);
  assert.equal(outside.crewCredits, null);
  assert.equal(outside.canManage, true);
  const memberships = await getEmployeeMemberships(workspace, report);
  assert.deepEqual(memberships.map((member) => member.id), [11]);
  data.cp_user[4].status = 2;
  directory = await getEmployeeDirectory(await auth.getWorkspaceContext());
  assert.equal(directory.employees.some((employee) => employee.id === 5), false);
  data.cp_permission.push({ id: 41, key: "employees.view_all" });
  data.cp_role_permission.push({ role_id: 21, permission_id: 41 });
  directory = await getEmployeeDirectory(await auth.getWorkspaceContext());
  assert.equal(directory.employees.find((employee) => employee.id === 5).status, 2);
});

test("profile memberships apply the visibility and reporting scope of each store", async () => {
  reset();
  data.cp_permission.push({ id: 42, key: "employees.view" });
  data.cp_role_permission.push({ role_id: 21, permission_id: 42 }, { role_id: 24, permission_id: 42 });
  data.cp_store_user.push({ user_id: 3, store_id: 12, role_id: 24, leader_id: null, is_primary: false, is_active: true, applause_points: 17 });
  const workspace = await auth.getWorkspaceContext();
  const directory = await getEmployeeDirectory(workspace);
  const employee = directory.employees.find((person) => person.id === 3);
  let memberships = await getEmployeeMemberships(workspace, employee, directory);
  assert.equal(memberships[0].applausePoints, 3);
  assert.equal(memberships[1].number, "2");
  assert.equal(memberships[1].applausePoints, null);
  assert.equal(memberships[1].primary, null);
  data.cp_store_user.find((member) => member.user_id === 3 && member.store_id === 12).leader_id = 1;
  memberships = await getEmployeeMemberships(workspace, employee, directory);
  assert.equal(memberships[1].applausePoints, 17);
  assert.equal(memberships[1].leaderName, "M One");
  data.cp_store_user.find((member) => member.user_id === 1 && member.store_id === 12).is_active = false;
  memberships = await getEmployeeMemberships(await auth.getWorkspaceContext(), employee);
  assert.deepEqual(memberships.map((member) => member.id), [11]);
});

test("own store memberships remain visible without employee directory permission", async () => {
  reset();
  const workspace = await auth.getWorkspaceContext();
  assert.equal(workspace.current.permissions.includes("employees.view"), false);
  const directory = await getEmployeeDirectory(workspace);
  const own = directory.employees.find((person) => person.id === workspace.user.id);
  const memberships = await getEmployeeMemberships(workspace, own, directory);
  assert.deepEqual(memberships.map((member) => member.id), [11, 12]);
  assert.equal(memberships[1].applausePoints, 3);
});

test("employee server action derives actor and selected store from the session", async () => {
  reset();
  const result = await manageEmployee({ operation: "pin", targetId: 3, pin: "1111", actorId: 999, storeId: 999 });
  assert.match(result.success, /saved/);
  assert.equal(rpcCalls[0].args.p_actor_id, 1);
  assert.equal(rpcCalls[0].name, "cp_manage_employee_checked");
  assert.equal(rpcCalls[0].args.p_store_id, 11);
  assert.equal(rpcCalls[0].args.p_target_id, 3);
  selectedStore = "12";
  await manageEmployee({ operation: "role", targetId: 3, roleId: 24 });
  assert.equal(rpcCalls[1].name, "cp_manage_employee_role_checked");
  assert.equal(rpcCalls[1].args.p_store_id, 12);
  await manageEmployee({ operation: "bulk_role", targetIds: [3, 5], roleId: 24 });
  assert.equal(rpcCalls[2].name, "cp_manage_employee_role_checked");
  assert.equal(rpcCalls[2].args.p_operation, "bulk_role");
  assert.equal(rpcCalls[2].args.p_target_id, null);
  assert.deepEqual(rpcCalls[2].args.p_data, { role_id: 24, target_ids: [3, 5] });
  assert.deepEqual(revalidations, [["/employees", "layout"], ["/", "layout"], ["/", "layout"]]);
  data.cp_user[0].status = 0;
  assert.match((await manageEmployee({ operation: "pin", targetId: 3, pin: "1111" })).error, /active store/);
  assert.equal(rpcCalls.length, 3);
});

test("missing role RPC fails closed without falling back or revalidating", async () => {
  reset();
  rpcError = { code: "PGRST202", message: "function not found" };
  for (const input of [
    { operation: "role", targetId: 3, roleId: 24 },
    { operation: "bulk_role", targetIds: [3, 5], roleId: 24 },
  ]) {
    assert.match((await manageEmployee(input)).error, /role assignment and role RPC migrations/);
  }
  assert.deepEqual(rpcCalls.map((call) => call.name), ["cp_manage_employee_role_checked", "cp_manage_employee_role_checked"]);
  assert.deepEqual(revalidations, []);
  assert.match((await manageEmployee({ operation: "pin", targetId: 3, pin: "1111" })).error, /employee management migration/);
  assert.equal(rpcCalls[2].name, "cp_manage_employee_checked");
});

test("inactive accounts and inactive or null memberships never grant store access", async () => {
  reset();
  for (const status of [0, 2, 3, null, 99]) {
    data.cp_user[0].status = status;
    assert.equal(await auth.getWorkspaceContext(), null);
  }
  data.cp_user[0].status = 1;
  data.cp_store_user[0].is_active = null;
  data.cp_store_user[1].is_active = false;
  assert.equal((await auth.getWorkspaceContext()).current, null);
  assert.equal(await auth.canAccessStore(1, 11), false);
});

test("lead, AGM and GM permissions resolve from their actual roles and revoked grants refresh", async () => {
  reset();
  for (const [userId, role, verifies] of [[2, "Lead", true], [3, "Crew", false], [4, "GM", true], [5, "AGM", true]]) {
    session = { userId };
    const context = await auth.getWorkspaceContext();
    assert.equal(context.current.role.name, role);
    assert.equal(context.current.permissions.includes("tasks.verify"), verifies);
  }
  session = { userId: 1 };
  data.cp_role_permission = data.cp_role_permission.filter((item) => !(item.role_id === 21 && item.permission_id === 34));
  assert.equal((await auth.getWorkspaceContext()).current.permissions.includes("roles.manage_permissions"), false);
});

test("direct page access and management scope enforce current membership and rank", async () => {
  reset();
  assert.deepEqual(await auth.getDirectSubordinates(1, 11), [2]);
  assert.deepEqual(await auth.getAllSubordinates(1, 11), [2, 3]);
  assert.equal(await auth.canManageEmployee(1, 3, 11, "employees.edit"), true);
  data.cp_user[2].status = 0;
  assert.equal(await auth.canManageEmployee(1, 3, 11, "employees.edit"), true);
  assert.equal(await auth.canManageEmployee(1, 5, 11, "employees.edit"), true);
  assert.equal(await auth.canManageEmployee(1, 4, 11, "employees.edit"), false);
  assert.equal(await auth.canManageEmployee(1, 3, 12, "employees.edit"), false);
  assert.equal(await auth.canManageEmployee(1, 3, 11, "employees.reset_pin"), false);
  data.cp_role_permission = data.cp_role_permission.filter((item) => !(item.role_id === 21 && item.permission_id === 33));
  assert.equal(await auth.canManageEmployee(1, 5, 11, "employees.edit"), false);
  assert.equal(await auth.canManageEmployee(1, 3, 11, "employees.edit"), true);
  selectedStore = "12";
  await assert.rejects(auth.requirePermission({ permission: "roles.view" }), /redirect:\/access-denied/);
});

test("permission update action rejects missing permission, non-global and inactive actors before RPC", async () => {
  reset();
  const input = { roleId: 23, permissionIds: [31] };
  data.cp_user[0].is_global_admin = false;
  assert.match((await saveRolePermissions(input)).error, /not authorized/);
  data.cp_user[0].is_global_admin = true;
  selectedStore = "12";
  assert.match((await saveRolePermissions(input)).error, /not authorized/);
  selectedStore = undefined;
  data.cp_user[0].status = 2;
  assert.match((await saveRolePermissions(input)).error, /not authorized/);
  assert.equal(rpcCalls.length, 0);
  data.cp_user[0].status = 1;
  assert.match((await saveRolePermissions(input)).success, /saved/);
  assert.equal(rpcCalls[0].args.p_actor_id, 1);
});

test("unknown permission keys cannot be submitted through the server action", async () => {
  reset();
  data.cp_permission.push({ id: 90, key: "future.unknown" });
  const result = await saveRolePermissions({ roleId: 23, permissionIds: [90] });
  assert.match(result.error, /unknown permissions/);
  assert.equal(rpcCalls.length, 0);
});

test("role definition actions require their own permission and a global administrator", async () => {
  reset();
  const input = { operation: "create", name: "Lead", rank: 10 };
  assert.match((await manageRole(input)).error, /not authorized/);
  data.cp_permission.push({ id: 35, key: "roles.create" });
  data.cp_role_permission.push({ role_id: 21, permission_id: 35 });
  data.cp_user[0].is_global_admin = false;
  assert.match((await manageRole(input)).error, /not authorized/);
  data.cp_user[0].is_global_admin = true;
  assert.match((await manageRole(input)).success, /saved/);
  assert.equal(rpcCalls[0].args.p_actor_id, 1);
  assert.equal(rpcCalls[0].args.p_operation, "create");
});
