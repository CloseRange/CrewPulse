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
let poolResult;
let revalidations;
let featureSettings;

function reset() {
  session = { userId: 1 };
  selectedStore = undefined;
  rpcCalls = [];
  rpcError = null;
  poolResult = undefined;
  revalidations = [];
  featureSettings = { features: Object.fromEntries(["overview", "tasks", "approvals", "employees", "teams", "training",
    "time_off", "events", "communication", "recognition", "reports", "achievements", "rewards_shop", "settings"]
    .map((key) => [key, "enabled"])), preferences: { theme: "system", defaultStoreId: null } };
  data = {
    cp_user: [
      { id: 1, username: "manager", first_name: "M", last_name: "One", profile_picture: 0, status: 1, is_global_admin: true },
      { id: 2, username: "lead", first_name: "L", last_name: "Two", profile_picture: 0, status: 1, is_global_admin: false },
      { id: 3, username: "crew", first_name: "C", last_name: "Three", profile_picture: 0, status: 1, is_global_admin: false },
      { id: 4, username: "peer", first_name: "P", last_name: "Four", profile_picture: 0, status: 1, is_global_admin: false },
      { id: 5, username: "agm", first_name: "A", last_name: "Five", profile_picture: 0, status: 1, is_global_admin: false },
    ],
    cp_store: [{ id: 11, name: "North", number: "1", timezone: "America/Chicago", business_day_start: "08:00:00" }, { id: 12, name: "South", number: "2", timezone: "America/New_York", business_day_start: "08:00:00" }],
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
  or(expression) {
    const filters = expression.split(",").map((part) => {
      const [key, , value] = part.split(".");
      return (row) => row[key] === Number(value);
    });
    this.filters.push((row) => filters.some((filter) => filter(row)));
    return this;
  }
  order() { return this; }
  range(start, end) { this.start = start; this.end = end + 1; return this; }
  rows() { return data[this.table].filter((row) => this.filters.every((filter) => filter(row))).slice(this.start, this.end); }
  maybeSingle() { return Promise.resolve({ data: this.rows()[0] ?? null, error: null }); }
  single() { return this.maybeSingle(); }
  then(resolve, reject) {
    const result = data[this.table] ? { data: this.rows(), error: null }
      : { data: null, error: { code: "42P01", message: "relation does not exist" } };
    return Promise.resolve(result).then(resolve, reject);
  }
}

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "server-only") return {};
  if (request === "next/headers") return { cookies: async () => ({
    get: () => selectedStore ? { value: selectedStore } : undefined,
    set: (_name, value) => { selectedStore = value; },
  }) };
  if (request === "next/navigation") return { redirect: (url) => { throw new Error(`redirect:${url}`); },
    notFound: () => { throw new Error("not-found"); } };
  if (request === "next/cache") return { revalidatePath: (path, type) => { revalidations.push([path, type]); } };
  if (request === "@/lib/session") return { getSession: async () => session, selectedStoreCookie: "crewpulse_store" };
  if (request === "@/lib/v1-settings") return { getV1Settings: async () => featureSettings };
  if (request === "@/lib/cp-db") return {
    createCrewPulseClient: () => ({
      from: (table) => new Query(table),
      rpc: async (name, args) => { rpcCalls.push({ name, args }); return {
        data: name === "cp_assigned_task_scheduler_checked" ? false : name === "cp_cleaning_pool_view_checked" ? poolResult : undefined,
        error: typeof rpcError === "function" ? rpcError(name) : rpcError }; },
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
const { getTransferOptions } = require("../src/lib/store-management.ts");
const { manageEmployee } = require("../src/app/actions/employees.ts");
const { manageTeam } = require("../src/app/actions/teams.ts");
const { getTeamDirectory } = require("../src/lib/teams.ts");
const { teamStatistics } = require("../src/lib/team-statistics.ts");
const { getTrainingWorkspace, getTrainingNotifications } = require("../src/lib/training.ts");
const { getProfileTraining } = require("../src/lib/profile-training.ts");
const { crewTrainingStatus } = require("../src/lib/training-notifications.ts");
const { trainingAction } = require("../src/app/actions/training.ts");
const { getAssignedTaskWorkspace } = require("../src/lib/assigned-tasks.ts");
const { timeOffAction } = require("../src/app/(app)/time-off/actions.ts");
const { calendarAction } = require("../src/app/(app)/calendar/actions.ts");
const { getCleaningPool } = require("../src/lib/cleaning-pool.ts");
const { assignedTaskAction } = require("../src/app/actions/assigned-tasks.ts");
const { settingsAction } = require("../src/app/actions/settings.ts");

test("settings mutations use the authenticated actor and store, not submitted identifiers", async () => {
  reset();
  selectedStore = "12";
  assert.equal((await settingsAction({ operation: "feature", key: "tasks", state: "hidden", actor: 99, store: 99 })).success, "Settings saved.");
  assert.deepEqual(rpcCalls.at(-1), { name: "cp_v1_feature_change_checked",
    args: { p_actor: 1, p_store: 12, p_key: "tasks", p_state: "hidden" } });
  assert.ok(revalidations.some(([path, kind]) => path === "/" && kind === "layout"));
  const before = rpcCalls.length;
  assert.match((await settingsAction({ operation: "feature", key: "bogus", state: "hidden" })).error, /valid/);
  assert.equal(rpcCalls.length, before);
  session = null;
  assert.match((await settingsAction({ operation: "theme", theme: "dark" })).error, /Sign in/);
});

test("disabled features reject direct pages and mutations while enabled workflows remain available", async () => {
  reset();
  featureSettings.features.tasks = "hidden";
  featureSettings.features.training = "coming_soon";
  featureSettings.features.time_off = "admin_preview";
  await assert.rejects(requirePageAccess("/tasks"), /not-found/);
  assert.match((await assignedTaskAction({ operation: "start", assignmentId: 7 })).error, /unavailable/);
  assert.match((await trainingAction({ operation: "confirm", ids: [7] })).error, /unavailable/);
  assert.match((await timeOffAction({ operation: "delete", requestId: 7 })).error, /unavailable/);
  assert.equal((await calendarAction({ operation: "delete", eventId: 7 })).success, "Calendar updated.");
  assert.equal(rpcCalls.filter((call) => call.name === "cp_assigned_task_start_checked").length, 0);
});

test("preferred store is used only when active and no explicit store is selected", async () => {
  reset();
  featureSettings.preferences.defaultStoreId = 12;
  assert.equal((await auth.getWorkspaceContext()).current.store.id, 12);
  selectedStore = "11";
  assert.equal((await auth.getWorkspaceContext()).current.store.id, 11);
  selectedStore = undefined;
  data.cp_store_user.find((member) => member.user_id === 1 && member.store_id === 12).is_active = false;
  assert.equal((await auth.getWorkspaceContext()).current.store.id, 11);
});

test("time-off actions derive actor and selected store from the session", async () => {
  reset();
  selectedStore = "12";
  assert.equal((await timeOffAction({ operation: "save", requestId: null, startDate: "2027-01-02", endDate: "2027-01-03",
    actorId: 999, storeId: 999 })).success, "Time off updated.");
  assert.deepEqual(rpcCalls.at(-1), { name: "cp_time_off_save_checked",
    args: { p_actor: 1, p_store: 12, p_request: null, p_start: "2027-01-02", p_end: "2027-01-03" } });
  assert.ok((await timeOffAction({ operation: "save", requestId: null, startDate: "2027-01-04", endDate: "2027-01-03" })).error);
  session = null;
  assert.ok((await timeOffAction({ operation: "delete", requestId: 1 })).error);
});

test("calendar event actions derive actor and store from session and reject invalid inputs", async () => {
  reset();
  selectedStore = "12";
  assert.equal((await calendarAction({ operation: "save", eventId: null, date: "2027-01-02",
    title: " Meeting ", description: "", icon: "star", color: "#6366F1", actorId: 999, storeId: 999 })).success, "Calendar updated.");
  assert.deepEqual(rpcCalls.at(-1), { name: "cp_calendar_event_save_checked",
    args: { p_actor: 1, p_store: 12, p_event: null, p_date: "2027-01-02", p_title: "Meeting", p_description: "", p_icon: "star", p_color: "#6366F1" } });
  rpcError = { code: "23505" };
  assert.match((await calendarAction({ operation: "save", eventId: null, date: "2027-01-02",
    title: "Another", description: "", icon: "star", color: "#6366F1" })).error, /already has an event/);
  rpcError = null;
  assert.ok((await calendarAction({ operation: "save", eventId: null, date: "2027-01-02",
    title: "Another", description: "", icon: "unknown", color: "#6366F1" })).error);
  assert.ok((await calendarAction({ operation: "save", eventId: null, date: "2027-02-30", title: "", description: "" })).error);
  session = null;
  assert.ok((await calendarAction({ operation: "delete", eventId: 1 })).error);
});

test("cleaning pool uses scoped reward snapshots and store business dates for cooldown", async () => {
  reset();
  const context = await auth.getWorkspaceContext();
  context.current.permissions.push("tasks.create", "tasks.assign", "tasks.assign_store");
  data.cp_team = [{ id: 4, store_id: 11, name: "Blue", icon: "Sparkles", color: "#6366F1", is_active: true },
    { id: 5, store_id: 12, name: "Other", icon: null, color: null, is_active: true }];
  data.cp_task_instance = [{ id: 10, store_id: 11, crew_credits: 4, config: { cleaningCooldown: 3 } },
    { id: 11, store_id: 12, crew_credits: 99, config: { cleaningCooldown: 100 } }];
  poolResult = { businessDate: "2026-12-10", schedulerReady: true, settings: null,
    tasks: [{ id: 1, name: "Cleaning", instructions: "", area: "Kitchen", minutes: 15, requiresPhoto: false,
      applause: 10, credits: 30, approval: true, cooldown: 9, active: true, eligible: false,
      availability: "Cooldown", missedCount: 0, pending: false, steps: [] }],
    assignments: [{ id: 20, instanceId: 10, taskId: 1, name: "Cleaning", teamId: 4, teamName: "Blue",
      businessDate: "2026-12-08", dueAt: null, completedAt: "2026-12-09T12:00:00Z",
      status: 5, completedSteps: 0, totalSteps: 0, applause: 10 }] };
  const pool = await getCleaningPool(context);
  assert.equal(pool.assignments[0].credits, 4);
  assert.equal(pool.tasks[0].cooldownRemaining, 1);
  assert.deepEqual(pool.teams.map((team) => team.name), ["Blue"]);
  poolResult.assignments[0].instanceId = 11;
  await assert.rejects(getCleaningPool(context), /missing task instance/);
});

test("custom task creation uses the authenticated store and falls back only to equivalent legacy windows", async () => {
  reset();
  data.cp_store[0].business_day_start = "08:00:00";
  const task = { operation: "create", name: "Test", description: "", priority: 1,
    businessDate: "2099-12-09", dueDate: "2099-12-09", startMode: "business", openTime: null,
    endMode: "business", endTime: null, people: [3], teams: [], storeWide: false, sharedStore: false,
    teamMode: 0, approvalRequired: false, requiresPhoto: false, applause: 0, credits: 0, steps: [],
    actorId: 999, storeId: 999 };
  assert.equal((await assignedTaskAction(task)).success, "Task updated.");
  assert.equal(rpcCalls.at(-1).name, "cp_assigned_task_create_custom_window_checked");
  assert.equal(rpcCalls.at(-1).args.p_actor, 1);
  assert.equal(rpcCalls.at(-1).args.p_store, 11);
  rpcCalls = [];
  rpcError = (name) => name === "cp_assigned_task_create_custom_window_checked" ? { code: "PGRST202" } : null;
  assert.equal((await assignedTaskAction(task)).success, "Task updated.");
  assert.equal(rpcCalls.at(-1).name, "cp_assigned_task_create_business_checked");
  assert.equal(rpcCalls.at(-1).args.p_open, "08:00:00");
  rpcCalls = [];
  assert.match((await assignedTaskAction({ ...task, startMode: "specific", openTime: "04:00" })).error, /migration/);
  assert.equal(rpcCalls.length, 1);
  rpcCalls = [];
  assert.match((await assignedTaskAction({ ...task, endMode: "specific", endTime: "18:00" })).error, /migration/);
  assert.equal(rpcCalls.length, 1);
  rpcCalls = [];
  rpcError = null;
  const repeating = { ...task, people: [], sharedStore: true, excludedRoles: [24],
    recurrence: { unit: "day", interval: 7, weekdays: [], until: null, allowance: null } };
  assert.equal((await assignedTaskAction(repeating)).success, "Task updated.");
  assert.equal(rpcCalls[0].name, "cp_assigned_task_create_recurring_checked");
  assert.equal(rpcCalls[0].args.p_actor, 1);
  assert.equal(rpcCalls[0].args.p_store, 11);
  assert.deepEqual(rpcCalls[0].args.p_excluded_roles, [24]);
  assert.equal(rpcCalls[0].args.p_interval, 7);
  rpcCalls = [];
  rpcError = { code: "PGRST202" };
  assert.match((await assignedTaskAction(repeating)).error, /recurring task migration/i);
  assert.equal(rpcCalls.length, 1);
});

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
  data.cp_user.find((user) => user.id === 3).status = 0;
  const inactive = await getTeamDirectory(await auth.getWorkspaceContext());
  assert.deepEqual(inactive.teams[0].members.map((person) => person.id), [2]);
  assert.equal(inactive.employees.find((person) => person.id === 3).active, false);
  data.cp_user.find((user) => user.id === 3).status = 1;
  data.cp_store_user.find((member) => member.user_id === 3 && member.store_id === 11).applause_points = null;
  const missing = await getTeamDirectory(await auth.getWorkspaceContext());
  assert.equal(teamStatistics(missing.teams[0].members).total, null);
});

test("assigned task reads respect store, reporting scope, team snapshots and submission privacy", async () => {
  reset();
  session = { userId: 2 };
  data.cp_permission.push({ id: 55, key: "tasks.view_subordinates" });
  data.cp_role_permission.push({ role_id: 23, permission_id: 55 });
  data.cp_store_user.find((member) => member.user_id === 5 && member.store_id === 11).leader_id = 2;
  data.cp_task_instance = [
    { id: 1, store_id: 11, category: 4, name: "Team task", description: "", subcategory: "Kitchen", priority: 1, approval_mode: 3,
      requires_photo: true, applause_points: 0, crew_credits: 0, due_at: null, created_by: 1, created_at: "2026-01-01", available_at: "2026-01-01", generation_key: null, is_optional: false, config: {}, business_date: null },
    { id: 2, store_id: 12, category: 4, name: "Other store", description: "", subcategory: null, priority: 1, approval_mode: 0,
      requires_photo: false, applause_points: 0, crew_credits: 0, due_at: null, created_by: 1, created_at: "2026-01-01", available_at: "2026-01-01", generation_key: null, is_optional: false, config: {}, business_date: null },
  ];
  data.cp_task_assignment = [
    { id: 1, instance_id: 1, store_id: 11, assignee_type: 1, user_id: null, team_id: 9, status: 3,
      assigned_by: 1, due_at: null, completed_by: null, submitted_at: null, completed_at: null },
    { id: 2, instance_id: 2, store_id: 12, assignee_type: 0, user_id: 1, team_id: null, status: 1,
      assigned_by: 1, due_at: null, completed_by: null, submitted_at: null, completed_at: null },
    { id: 3, instance_id: 1, store_id: 11, assignee_type: 0, user_id: 5, team_id: null, status: 1,
      assigned_by: 1, due_at: null, completed_by: null, submitted_at: null, completed_at: null },
  ];
  data.cp_task_team_recipient = [{ store_id: 11, assignment_id: 1, user_id: 3, exempted_at: null }, { store_id: 11, assignment_id: 1, user_id: 5, exempted_at: null }];
  data.cp_team = [{ id: 9, store_id: 11, name: "Mixed team", is_active: true, icon: "Sparkles", color: "#6366F1" }];
  data.cp_team_user = [{ store_id: 11, team_id: 9, user_id: 3 }, { store_id: 11, team_id: 9, user_id: 5 }];
  data.cp_task_submission = [
    { id: 1, assignment_id: 1, submitted_by: 5, notes: "Private", photos: ["private"], status: 2,
      reviewed_by: 1, review_notes: "Private feedback", created_at: "2026-01-01" },
    { id: 2, assignment_id: 1, submitted_by: 3, notes: "Ready", photos: ["evidence"], status: 0,
      reviewed_by: null, review_notes: null, created_at: "2026-01-02" },
  ];
  data.cp_task_checklist_requirement = [{ id: 8, store_id: 11, instance_id: 1, position: 1,
    name: "Dishes done?", instructions: "", requires_photo: false, response_type: "yes_no",
    expected_answer: true, photo_condition: "no", explanation_condition: "no" }];
  data.cp_task_checklist_progress = [{ store_id: 11, assignment_id: 1, requirement_id: 8,
    completed_by: 3, completed_at: "2026-01-02", photo: null, response_value: false, explanation: null, is_complete: false }];
  data.cp_task_submission_checklist = [{ submission_id: 2, requirement_id: 8, completed_by: 3,
    completed_at: "2026-01-02", photo: null, response_value: false, explanation: "Not finished" }];
  const lead = await getAssignedTaskWorkspace(await auth.getWorkspaceContext());
  assert.equal(lead.assignments.length, 1);
  assert.deepEqual(lead.assignments[0].participantIds, [3]);
  assert.deepEqual(lead.assignments[0].history.map((item) => item.id), [2]);
  assert.equal(lead.assignments[0].history[0].canReview, true);
  assert.equal(lead.assignments[0].inScope, false);
  assert.equal(lead.assignments[0].area, "Kitchen");
  assert.equal(lead.assignments[0].teamIcon, "Sparkles");
  assert.equal(lead.assignments[0].teamColor, "#6366F1");
  assert.equal(lead.assignments[0].checklist[0].response, false);
  assert.equal(lead.assignments[0].checklist[0].completedAt, null);
  assert.equal(lead.assignments[0].checklist[0].answeredAt, "2026-01-02");
  assert.equal(lead.assignments[0].history[0].checklist[0].explanation, "Not finished");
  assert.deepEqual(lead.directReports.map((person) => person.id), [3]);
  assert.deepEqual(lead.teams, []);
  data.cp_permission.push({ id: 56, key: "tasks.verify_all" });
  data.cp_role_permission.push({ role_id: 21, permission_id: 56 });
  data.cp_task_assignment.find((assignment) => assignment.id === 3).status = 5;
  data.cp_task_submission.push({ id: 3, assignment_id: 3, submitted_by: 5, notes: "Reviewed",
    photos: [], status: 1, reviewed_by: 1, review_notes: "", created_at: "2026-01-03" });
  session = { userId: 1 };
  const reviewer = await getAssignedTaskWorkspace(await auth.getWorkspaceContext());
  const reviewed = reviewer.assignments.find((assignment) => assignment.id === 3).history[0];
  assert.equal(reviewed.canReviewHistory, true);
  assert.equal(reviewed.canReview, false);
  session = { userId: 3 };
  const crew = await getAssignedTaskWorkspace(await auth.getWorkspaceContext());
  assert.equal(crew.assignments[0].isMine, true);
  assert.deepEqual(crew.assignments[0].participantIds, [3]);
  assert.deepEqual(crew.assignments[0].history.map((item) => item.id), [2]);
  data.cp_task_team_recipient.find((recipient) => recipient.user_id === 3).exempted_at = "2026-01-03";
  const exempt = await getAssignedTaskWorkspace(await auth.getWorkspaceContext());
  assert.equal(exempt.assignments[0].myStatus, 6);
  assert.equal(exempt.assignments[0].isMine, true);
  assert.equal(exempt.assignments[0].status, 3);
  data.cp_team_user = data.cp_team_user.filter((member) => member.user_id !== 3);
  assert.equal((await getAssignedTaskWorkspace(await auth.getWorkspaceContext())).assignments.length, 0);
  session = { userId: 2 };
  data.cp_user.find((user) => user.id === 3).status = 0;
  data.cp_task_team_recipient.find((recipient) => recipient.user_id === 3).exempted_at = null;
  const formerReport = await getAssignedTaskWorkspace(await auth.getWorkspaceContext());
  assert.equal(formerReport.assignments.length, 1);
  assert.deepEqual(formerReport.directReports, []);
});

test("assigned task actions derive actor and store from the authenticated workspace", async () => {
  reset();
  selectedStore = "12";
  assert.equal((await assignedTaskAction({ operation: "start", assignmentId: 7, actorId: 999, storeId: 999 })).success, "Task updated.");
  assert.deepEqual(rpcCalls[0], { name: "cp_assigned_task_start_checked", args: { p_actor: 1, p_store: 12, p_assignment: 7 } });
  assert.deepEqual(revalidations, [["/", "layout"]]);
  assert.match((await assignedTaskAction({ operation: "start", assignmentId: -1 })).error, /valid/);
  session = null;
  assert.match((await assignedTaskAction({ operation: "start", assignmentId: 7 })).error, /Sign in/);
});

test("shared store assignments are visible to active members of only the selected store", async () => {
  reset();
  data.cp_task_instance = [
    { id: 1, store_id: 11, category: 4, name: "Shared", description: "", subcategory: null, priority: 1, approval_mode: 3,
      requires_photo: false, applause_points: 0, crew_credits: 0, due_at: null, created_by: 1, created_at: "2026-01-01", available_at: "2026-01-01", generation_key: null, is_optional: false, config: {}, business_date: null },
    { id: 2, store_id: 12, category: 4, name: "Other", description: "", subcategory: null, priority: 1, approval_mode: 3,
      requires_photo: false, applause_points: 0, crew_credits: 0, due_at: null, created_by: 1, created_at: "2026-01-01", available_at: "2026-01-01", generation_key: null, is_optional: false, config: {}, business_date: null },
  ];
  data.cp_task_assignment = [1, 2].map((id) => ({ id, instance_id: id, store_id: id === 1 ? 11 : 12, assignee_type: 2,
    user_id: null, team_id: null, status: 1, assigned_by: 1, due_at: null, completed_by: null, submitted_at: null, completed_at: null }));
  data.cp_task_team_recipient = []; data.cp_team = []; data.cp_team_user = []; data.cp_task_submission = [];
  for (const userId of [2, 3]) {
    session = { userId };
    const workspace = await getAssignedTaskWorkspace(await auth.getWorkspaceContext());
    assert.deepEqual(workspace.assignments.map((task) => [task.id, task.isMine, task.isSharedStore]), [[1, true, true]]);
    assert.deepEqual(workspace.assignments[0].participantIds, []);
  }
  data.cp_task_role_exclusion = [{ store_id: 11, instance_id: 1, role_id: 24 }];
  session = { userId: 3 };
  assert.equal((await getAssignedTaskWorkspace(await auth.getWorkspaceContext())).assignments.length, 0);
  session = { userId: 2 };
  assert.equal((await getAssignedTaskWorkspace(await auth.getWorkspaceContext())).assignments.length, 1);
  data.cp_store_user.find((member) => member.store_id === 11 && member.user_id === 2).role_id = 24;
  assert.equal((await getAssignedTaskWorkspace(await auth.getWorkspaceContext())).assignments.length, 0);
  data.cp_store_user.find((member) => member.store_id === 11 && member.user_id === 2).role_id = 23;
  data.cp_task_instance.push({ ...data.cp_task_instance[0], id: 3, name: "Individual store task" });
  data.cp_task_role_exclusion.push({ store_id: 11, instance_id: 3, role_id: 24 });
  data.cp_task_assignment.push(...[2, 3].map((userId) => ({ id: userId + 2, instance_id: 3, store_id: 11,
    assignee_type: 0, user_id: userId, team_id: null, status: 1, assigned_by: 1, due_at: null,
    completed_by: null, submitted_at: null, completed_at: null })));
  data.cp_permission.push({ id: 60, key: "tasks.view_all" });
  data.cp_role_permission.push({ role_id: 21, permission_id: 60 });
  session = { userId: 1 };
  assert.deepEqual((await getAssignedTaskWorkspace(await auth.getWorkspaceContext())).assignments
    .filter((task) => task.instanceId === 3).map((task) => task.userId), [2]);
  data.cp_store_user.find((member) => member.store_id === 11 && member.user_id === 3).role_id = 23;
  assert.deepEqual((await getAssignedTaskWorkspace(await auth.getWorkspaceContext())).assignments
    .filter((task) => task.instanceId === 3).map((task) => task.userId), [2, 3]);
  session = { userId: 1 }; selectedStore = "12";
  assert.deepEqual((await getAssignedTaskWorkspace(await auth.getWorkspaceContext())).assignments.map((task) => task.id), [2]);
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

test("employee and transfer role choices match database grants, including unknown keys", async () => {
  reset();
  data.cp_permission.push(
    { id: 41, key: "employees.assign_role" },
    { id: 42, key: "stores.manage_memberships" },
    { id: 43, key: "legacy.shared" },
    { id: 44, key: "legacy.ungranted" },
  );
  for (const permission of data.cp_permission) {
    permission.name = permission.key;
    permission.description = null;
    permission.category = "test";
  }
  data.cp_role_permission.push(
    ...[41, 42, 43].map((permission_id) => ({ role_id: 21, permission_id })),
    { role_id: 24, permission_id: 43 },
    { role_id: 23, permission_id: 44 },
  );
  const workspace = await auth.getWorkspaceContext();
  assert.equal(workspace.current.permissions.includes("legacy.shared"), false);
  const directory = await getEmployeeDirectory(workspace);
  const transfer = await getTransferOptions(workspace);
  assert.deepEqual(directory.assignableRoles.map((role) => role.id), [22, 24]);
  assert.deepEqual(transfer.roles.map((role) => role.id), [22, 24]);
  data.cp_role_permission = data.cp_role_permission.filter((grant) => grant.role_id !== 21 || grant.permission_id !== 43);
  const changedWorkspace = await auth.getWorkspaceContext();
  assert.deepEqual((await getEmployeeDirectory(changedWorkspace)).assignableRoles.map((role) => role.id), [22]);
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

test("training reads expose only the actor's assignments or their managed scope", async () => {
  reset();
  data.cp_training = [{ id: 1, store_id: 11, name: "Safety", instructions: "Read this", created_by: 1 },
    { id: 2, store_id: 11, name: "Private", instructions: "Not for crew", created_by: 5 }];
  data.cp_training_attachment = [{ id: 1, store_id: 11, training_id: 1, label: "Guide", url: "https://example.com" },
    { id: 2, store_id: 11, training_id: 2, label: "Private", url: "https://example.com/private" }];
  data.cp_training_rollout = [{ id: 1, store_id: 11, training_id: 1, initiated_by: 1, deadline_days: 7, created_at: "2026-01-01" },
    { id: 2, store_id: 11, training_id: 2, initiated_by: 4, deadline_days: 7, created_at: "2026-01-01" }];
  const assignment = (id, rollout, user, trainer) => ({ id, store_id: 11, rollout_id: rollout, user_id: user,
    trainer_id: trainer, parent_assignment_id: null, status: "available", unlocked_at: "2026-01-01",
    deadline_at: "2026-01-08", conducted_at: null, confirmed_at: null });
  data.cp_training_assignment = [assignment(1, 1, 1, 1), assignment(2, 1, 2, 1),
    assignment(3, 1, 3, 2), assignment(4, 2, 4, 4)];
  session = { userId: 3 };
  let view = await getTrainingWorkspace(await auth.getWorkspaceContext());
  assert.deepEqual(view.assignments.map((item) => item.id), [3]);
  assert.deepEqual(view.definitions.map((item) => item.name), ["Safety"]);
  assert.equal(view.manager, false);
  assert.deepEqual(view.candidates, []);
  session = { userId: 1 };
  data.cp_permission.push({ id: 50, key: "training.manage" });
  data.cp_role_permission.push({ role_id: 21, permission_id: 50 });
  view = await getTrainingWorkspace(await auth.getWorkspaceContext());
  assert.deepEqual(view.assignments.map((item) => item.id), [1, 2, 3]);
  assert.deepEqual(view.candidates.map((item) => item.id), [3, 2]);
  assert.equal(view.rollouts.some((item) => item.id === 2), false);
  assert.deepEqual(view.directReports.map((item) => item.id), [2]);
  assert.equal(view.timezone, "America/Chicago");
  session = { userId: 2 };
  data.cp_training_assignment = data.cp_training_assignment.filter((item) => item.user_id !== 3);
  view = await getTrainingWorkspace(await auth.getWorkspaceContext());
  assert.deepEqual(view.directReports.map((item) => item.id), [3]);
  data.cp_user.find((user) => user.id === 3).status = 0;
  view = await getTrainingWorkspace(await auth.getWorkspaceContext());
  assert.deepEqual(view.directReports, []);
  session = { userId: 1 };
  data.cp_training_assignment.push(assignment(5, 1, 3, 1));
  view = await getTrainingWorkspace(await auth.getWorkspaceContext());
  assert.equal(view.assignments.find((item) => item.id === 5).userActive, false);
  assert.equal(view.candidates.some((person) => person.id === 3), false);
});

test("training notification counts use only actionable assignments in the selected store", async () => {
  reset();
  const row = (id, store_id, user_id, trainer_id, parent_assignment_id, status, deadline_at) =>
    ({ id, store_id, user_id, trainer_id, parent_assignment_id, status, deadline_at });
  data.cp_training_assignment = [
    row(1, 11, 1, 1, null, "available", "2020-01-01"),
    row(2, 11, 1, 2, 10, "awaiting_confirmation", "2099-01-01"),
    row(3, 11, 2, 1, 1, "disputed", "2099-01-01"),
    row(4, 11, 3, 1, 1, "awaiting_confirmation", "2020-01-01"),
    row(5, 11, 4, 1, 1, "locked", null),
    row(6, 12, 3, 1, 1, "available", "2020-01-01"),
  ];
  data.cp_store_user.push({ user_id: 3, store_id: 12, role_id: 24, leader_id: null, is_primary: false, is_active: true, applause_points: 0 });
  const result = await getTrainingNotifications(await auth.getWorkspaceContext());
  assert.equal(result.learning, 2);
  assert.equal(result.crew, 1);
  assert.equal(result.total, 3);
  assert.equal(result.overdue, true);
  assert.equal(result.crewOverdue, false);
  data.cp_user.find((user) => user.id === 2).status = 0;
  const inactiveAccount = await getTrainingNotifications(await auth.getWorkspaceContext());
  assert.equal(inactiveAccount.crew, 0);
  data.cp_user.find((user) => user.id === 2).status = 1;
  data.cp_store_user.find((member) => member.user_id === 2 && member.store_id === 11).is_active = false;
  const inactiveMembership = await getTrainingNotifications(await auth.getWorkspaceContext());
  assert.equal(inactiveMembership.crew, 0);
  selectedStore = "12";
  const switched = await getTrainingNotifications(await auth.getWorkspaceContext());
  assert.equal(switched.total, 1);
  assert.equal(switched.storeId, 12);
});

test("crew status prioritizes trainer actions and distinguishes waiting, locked, and complete", () => {
  const now = Date.parse("2026-01-02T00:00:00Z");
  const item = (status, deadlineAt = null) => ({ id: 1, userId: 2, trainerId: 1, parentId: 1, status, deadlineAt });
  assert.deepEqual(crewTrainingStatus([], now), { kind: "complete" });
  assert.deepEqual(crewTrainingStatus([item("completed"), item("cancelled")], now), { kind: "complete" });
  assert.deepEqual(crewTrainingStatus([item("locked")], now), { kind: "locked" });
  assert.deepEqual(crewTrainingStatus([item("locked"), item("awaiting_confirmation", "2020-01-01")], now), { kind: "awaiting" });
  assert.deepEqual(crewTrainingStatus([item("awaiting_confirmation"), item("disputed", "2020-01-01")], now),
    { kind: "action", count: 1, overdue: true });
  assert.deepEqual(crewTrainingStatus([item("available", "2099-01-01"), item("disputed")], now),
    { kind: "action", count: 2, overdue: false });
});

test("training actions derive actor and store from the authenticated workspace", async () => {
  reset();
  selectedStore = "12";
  const result = await trainingAction({ operation: "conduct", ids: [42], actor: 999, store: 999 });
  assert.equal(result.success, "Training change saved.");
  assert.equal(rpcCalls[0].name, "cp_training_change_checked");
  assert.equal(rpcCalls[0].args.p_actor, 1);
  assert.equal(rpcCalls[0].args.p_store, 12);
  assert.deepEqual(rpcCalls[0].args.p_ids, [42]);
  assert.deepEqual(revalidations, [["/training", "page"], ["/dashboard", "page"]]);
  assert.ok((await trainingAction({ operation: "conduct", ids: [42, 42] })).error);
  assert.equal(rpcCalls.length, 1);
});

test("profile training scopes group progress and exact-version trainer choices", async () => {
  reset();
  data.cp_permission.push({ id: 50, key: "training.manage" });
  data.cp_role_permission.push({ role_id: 21, permission_id: 50 });
  data.cp_training = [{ id: 1, store_id: 11, name: "Current", instructions: "New", created_by: 1, version: 2, is_active: true }];
  data.cp_training_attachment = [];
  data.cp_training_version = [
    { id: 101, store_id: 11, training_id: 1, version: 1, name: "Original", instructions: "Old", materials: [] },
    { id: 102, store_id: 11, training_id: 1, version: 2, name: "Current", instructions: "New", materials: [] },
  ];
  data.cp_training_rollout = [
    { id: 10, store_id: 11, training_id: 1, training_version_id: 101, kind: "cascade", initiated_by: 1, deadline_days: 7, created_at: "2026-01-01" },
    { id: 11, store_id: 11, training_id: 1, training_version_id: 102, kind: "individual", initiated_by: 1, deadline_days: 7, created_at: "2026-01-02" },
  ];
  const assignment = (id, rollout_id, user_id, trainer_id, parent_assignment_id, status) => ({
    id, rollout_id, user_id, trainer_id, parent_assignment_id, status, store_id: 11, unlocked_at: "2026-01-01",
    deadline_at: "2026-01-08", conducted_at: null, confirmed_at: null,
  });
  data.cp_training_assignment = [assignment(201, 10, 1, 1, null, "completed"),
    assignment(202, 10, 2, 1, 201, "completed"), assignment(203, 11, 2, 1, 201, "available")];
  data.cp_training_group = [{ id: 5, store_id: 11, name: "Basics", description: "", icon: "users", color: "#6366F1", is_active: true }];
  data.cp_training_group_item = [{ store_id: 11, group_id: 5, training_id: 1, position: 0 }];
  data.cp_training_group_assignment = [{ id: 6, store_id: 11, group_id: 5, user_id: 2, name: "Original group", icon: "users", color: "#6366F1" }];
  data.cp_training_group_assignment_item = [{ group_assignment_id: 6, training_assignment_id: 202, position: 0 }];
  const workspace = await auth.getWorkspaceContext();
  const directory = await getEmployeeDirectory(workspace);
  const employee = directory.employees.find((person) => person.id === 2);
  let profile = await getProfileTraining(workspace, employee, directory);
  assert.deepEqual(profile.groups.map((group) => [group.name, group.completed, group.total]), [["Original group", 1, 1]]);
  assert.deepEqual(profile.assignments.map((item) => item.name), ["Original", "Current"]);
  assert.deepEqual(profile.choices[0].trainers, []);
  data.cp_training_assignment.push(assignment(204, 11, 1, 1, null, "completed"));
  profile = await getProfileTraining(workspace, employee, directory);
  assert.deepEqual(profile.choices[0].trainers.map((person) => person.id), [1]);
  const leader = directory.employees.find((person) => person.id === 1);
  leader.status = null;
  profile = await getProfileTraining(workspace, employee, directory);
  assert.deepEqual(profile.choices[0].trainers, []);
  leader.status = 1;
  data.cp_training_group_assignment.push({ id: 7, store_id: 11, group_id: 5, user_id: 4, name: "Other group", icon: "users", color: "#6366F1" });
  data.cp_training_group_assignment_item.push({ group_assignment_id: 6, training_assignment_id: 201, position: 1 });
  const training = await getTrainingWorkspace(workspace);
  assert.equal(training.assignments.find((item) => item.id === 202).trainingName, "Original");
  assert.deepEqual(training.assignedGroups.map((group) => [group.name, group.assignmentIds]), [["Original group", [202]]]);
  assert.deepEqual(training.rollouts.map((item) => item.id), [10]);
  session = { userId: 2 };
  const learner = await getTrainingWorkspace(await auth.getWorkspaceContext());
  assert.deepEqual(learner.assignedGroups.map((group) => [group.name, group.assignmentIds]), [["Original group", [202]]]);
  session = { userId: 3 };
  const otherWorkspace = await auth.getWorkspaceContext();
  const otherDirectory = await getEmployeeDirectory(otherWorkspace);
  assert.equal(await getProfileTraining(otherWorkspace, otherDirectory.employees.find((person) => person.id === 2), otherDirectory), null);
});

test("library completion counts distinct active employees for the current version and authorized scope", async () => {
  reset();
  data.cp_permission.push({ id: 50, key: "training.manage" }, { id: 51, key: "employees.view_all" });
  data.cp_role_permission.push({ role_id: 21, permission_id: 50 }, { role_id: 21, permission_id: 51 });
  data.cp_user.find((user) => user.id === 5).status = 0;
  data.cp_training = [{ id: 1, store_id: 11, name: "Safety", instructions: "", created_by: 1, version: 2, is_active: true }];
  data.cp_training_attachment = [];
  data.cp_training_version = [
    { id: 101, store_id: 11, training_id: 1, version: 1, name: "Old safety", instructions: "", materials: [] },
    { id: 102, store_id: 11, training_id: 1, version: 2, name: "Safety", instructions: "", materials: [] },
  ];
  data.cp_training_group = [];
  data.cp_training_group_item = [];
  data.cp_training_group_assignment = [];
  data.cp_training_rollout = [
    { id: 10, store_id: 11, training_id: 1, training_version_id: 101, kind: "cascade", initiated_by: 1, deadline_days: 7, created_at: "2026-01-01" },
    { id: 11, store_id: 11, training_id: 1, training_version_id: 102, kind: "cascade", initiated_by: 1, deadline_days: 7, created_at: "2026-01-02" },
    { id: 12, store_id: 11, training_id: 1, training_version_id: 102, kind: "individual", initiated_by: 1, deadline_days: 7, created_at: "2026-01-03" },
  ];
  const assignment = (id, rolloutId, userId) => ({
    id, store_id: 11, rollout_id: rolloutId, user_id: userId, trainer_id: 1, parent_assignment_id: null,
    status: "completed", unlocked_at: "2026-01-01", deadline_at: "2026-01-08", conducted_at: null, confirmed_at: null,
  });
  data.cp_training_assignment = [assignment(1, 11, 1), assignment(2, 11, 2), assignment(3, 12, 2),
    assignment(4, 10, 3), assignment(5, 11, 4), assignment(6, 11, 5)];
  let view = await getTrainingWorkspace(await auth.getWorkspaceContext());
  assert.deepEqual(view.definitions[0].completion, { completed: 3, total: 4, scope: "store" });
  data.cp_store_user.find((member) => member.user_id === 4 && member.store_id === 11).is_active = false;
  view = await getTrainingWorkspace(await auth.getWorkspaceContext());
  assert.deepEqual(view.definitions[0].completion, { completed: 2, total: 3, scope: "store" });
  data.cp_store_user.find((member) => member.user_id === 4 && member.store_id === 11).is_active = true;
  data.cp_role_permission = data.cp_role_permission.filter((grant) => grant.permission_id !== 51);
  view = await getTrainingWorkspace(await auth.getWorkspaceContext());
  assert.deepEqual(view.definitions[0].completion, { completed: 2, total: 3, scope: "scope" });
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
  await manageEmployee({ operation: "deactivate_membership", targetId: 3 });
  assert.deepEqual(revalidations.at(-1), ["/", "layout"]);
  data.cp_user[0].status = 0;
  assert.match((await manageEmployee({ operation: "pin", targetId: 3, pin: "1111" })).error, /active store/);
  assert.equal(rpcCalls.length, 4);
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
