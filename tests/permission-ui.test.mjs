import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
const Module = require("node:module");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
for (const extension of [".ts", ".tsx"]) {
  require.extensions[extension] = (module, filename) => {
    const { outputText } = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    });
    module._compile(outputText, filename);
  };
}
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "next/link") return function MockLink({ children, ...props }) { return React.createElement("a", props, children); };
  if (request === "next/navigation") return { usePathname: () => "/settings", useRouter: () => ({ refresh() {} }) };
  if (request === "@/app/actions/auth") return { signOut() {} };
  if (request === "@/app/actions/settings") return { settingsAction() {} };
  if (request === "@/app/actions/stores") return { manageStore() {} };
  if (request === "@/app/actions/training-logins") return { saveTrainingLogin() {} };
  if (request === "@/app/actions/support") return { supportAction() {} };
  if (request === "next/image") return function MockImage(props) { return React.createElement("img", props); };
  if (request === "@/app/actions/workspace") return { selectStore() {} };
  if (request === "@/app/actions/roles") return { manageRole() {}, saveRolePermissions() {} };
  if (request === "@/app/actions/employees") return { manageEmployee() {} };
  if (request === "@/app/actions/teams") return { manageTeam() {} };
  if (request === "@/app/actions/training") return { trainingAction() {} };
  if (request === "@/app/actions/assigned-tasks") return { assignedTaskAction() {} };
  if (request === "@/app/actions/cleaning-pool") return { cleaningPoolAction() {} };
  if (request === "@/app/(app)/time-off/actions") return { timeOffAction() {} };
  if (request === "@/app/(app)/calendar/actions") return { calendarAction() {} };
  if (request.endsWith(".css")) return {};
  if (request === "@/components/theme-toggle") return { ThemeToggle: () => null, ThemeSync: () => null, useThemeMode: () => "system", setThemeMode() {} };
  if (request.startsWith("@/")) {
    const base = path.join(root, request.slice(2));
    const filename = [".ts", ".tsx"].map((extension) => base + extension).find((candidate) => fs.existsSync(candidate));
    if (filename) return originalLoad.call(this, filename, parent, isMain);
  }
  return originalLoad.call(this, request, parent, isMain);
};

const { PermissionContext, PermissionGuard } = require("../src/components/permission-context.tsx");
const { AppShell } = require("../src/components/app-shell.tsx");
const { RolePermissionsEditor } = require("../src/components/role-permissions-editor.tsx");
const { ConfirmationDialog } = require("../src/components/confirmation-dialog.tsx");
const { EmployeeDirectoryView } = require("../src/components/employee-directory.tsx");
const { EmployeeManagement } = require("../src/components/employee-management.tsx");
const { TeamDirectoryView } = require("../src/components/team-directory.tsx");
const { TeamProfile } = require("../src/components/team-profile.tsx");
const { TeamAppearancePicker } = require("../src/components/team-appearance-picker.tsx");
const { TeamMemberPicker } = require("../src/components/team-member-picker.tsx");
const { teamIcons } = require("../src/lib/team-icons.ts");
const { TrainingWorkspaceView, TrainingCompletion } = require("../src/components/training-workspace.tsx");
const { TrainingGroupsView } = require("../src/components/training-groups.tsx");
const { MyLearning, TrainingGroupRows, TrainingRow, groupTrainingAssignments } = require("../src/components/training-learning.tsx");
const { AssignedTaskWorkspaceView } = require("../src/components/assigned-task-workspace.tsx");
const { AssignedTaskDetail, taskHasInspectionIssue } = require("../src/components/assigned-task-detail.tsx");
const { ChecklistResponseField } = require("../src/components/checklist-response-field.tsx");
const { TimeOffWorkspace } = require("../src/components/time-off-workspace.tsx");
const { CalendarWorkspace } = require("../src/components/calendar-workspace.tsx");
const { DashboardGuard } = require("../src/components/dashboard-guard.tsx");
const { SettingsWorkspace } = require("../src/components/settings-workspace.tsx");
const { TrainingLogins } = require("../src/components/training-logins.tsx");
const { SupportWorkspace } = require("../src/components/support-workspace.tsx");
const { RewardDisplay } = require("../src/components/reward-display.tsx");
const { CleaningPoolSection } = require("../src/components/cleaning-pool.tsx");
const { AssignedTaskEditor } = require("../src/components/assigned-task-editor.tsx");
const { AssignedTaskApprovals } = require("../src/components/assigned-task-approvals.tsx");
const { formatTaskCountdown } = require("../src/lib/task-countdown.ts");
const { crewTaskStatistics } = require("../src/lib/assigned-task-notifications.ts");
const { dashboardBusinessDate, dashboardSharedOperations, dashboardHasInspectionIssue } = require("../src/lib/dashboard-summary.ts");
const { featureKeys, visibleFeatures, featureAccess } = require("../src/lib/features.ts");
const enabledFeatures = Object.fromEntries(featureKeys.map((key) => [key, "enabled"]));
const visibility = visibleFeatures(enabledFeatures, false, false);

const workspace = {
  user: { id: 1, first_name: "Test", last_name: "Manager", username: "manager", is_global_admin: true },
  current: { store: { id: 11, name: "Test store" }, role: { id: 21, name: "Manager", rank: 30 }, permissions: ["employees.view", "roles.create"] },
  memberships: [],
};
workspace.memberships = [workspace.current];
const catalog = { permissions: [], roles: [{ id: 23, name: "Crew", rank: 0, permissionIds: [], employeeCount: 0 }] };

test("training login notes are visible in the selected store without role permissions", () => {
  const people = [{ id: 2, name: "Crew Member", username: "crew", password: "example training note" }];
  const render = (context) => renderToStaticMarkup(React.createElement(PermissionContext.Provider, { value: context },
    React.createElement(TrainingLogins, { actorId: 1, storeId: 11, storeName: "Store", logins: people })));
  const context = { workspace, displayPermissions: [], loading: false };
  const html = render(context);
  assert.match(html, /Crew Member/);
  assert.match(html, /crew/);
  assert.match(html, /example training note/);
  assert.match(html, /Edit password/);
  const switched = render({ ...context, workspace: { ...workspace, current: { ...workspace.current, store: { id: 12 } } } });
  assert.doesNotMatch(switched, /Crew Member|example training note/);
  assert.doesNotMatch(render({ ...context, loading: true }), /example training note/);
});

test("support interface gates management and personal creation by displayed permissions", () => {
  const permissions = ["support.view_own", "support.create", "support.manage", "support.respond"];
  const actual = { ...workspace, current: { ...workspace.current, permissions } };
  const item = { id: 1, title: "Test bug", type: "bug", status: "new", createdAt: "2026-12-01T00:00:00Z",
    unread: true, employee: "Employee", store: "Store", storeId: 11 };
  const render = (admin, display) => renderToStaticMarkup(React.createElement(PermissionContext.Provider,
    { value: { workspace: actual, displayPermissions: display, loading: false } },
    React.createElement(SupportWorkspace, { data: [item], admin, canCreate: true, canRespond: true,
      actorId: 1, storeId: 11, from: "/settings" })));
  assert.match(render(false, permissions), /Report a Bug/);
  assert.doesNotMatch(render(false, ["support.view_own"]), /Report a Bug/);
  assert.match(render(true, permissions), /Support Management/);
  assert.doesNotMatch(render(true, ["support.view_own"]), /Test bug/);
});

test("feature availability hides unfinished navigation and restricts administrator previews", () => {
  const config = { ...enabledFeatures, communication: "hidden", recognition: "coming_soon", reports: "admin_preview" };
  assert.equal(featureAccess("admin_preview", false, true), false);
  assert.equal(featureAccess("admin_preview", true, false), false);
  assert.equal(featureAccess("admin_preview", true, true), true);
  const features = visibleFeatures(config, false, false);
  const context = { workspace, displayPermissions: ["communication.view", "recognition.view", "reports.view"],
    loading: false, switchStore() {}, error: null };
  const markup = renderToStaticMarkup(React.createElement(PermissionContext.Provider, { value: context },
    React.createElement(AppShell, { features, previewOnly: [], theme: null }, null)));
  assert.doesNotMatch(markup, /href="\/communication"|href="\/recognition"|href="\/reports"/);
  assert.match(markup, /Recognition/);
  assert.match(markup, /Coming soon/);
});

test("settings personal options are visible while store links require actual and displayed permissions", () => {
  const permissions = ["roles.view", "time_off.manage_policy", "tasks.view", "tasks.create", "tasks.assign", "tasks.assign_store"];
  const actual = { ...workspace, current: { ...workspace.current, permissions } };
  const renderSettings = (displayPermissions, state = actual, context = state) => renderToStaticMarkup(
    React.createElement(PermissionContext.Provider, { value: { workspace: context, displayPermissions, loading: false } },
      React.createElement(SettingsWorkspace, { workspace: state, visibility, features: null, store: null,
        preferences: { theme: "system", defaultStoreId: null },
        application: { name: "CrewPulse", version: "0.1.0", releaseChannel: "Development", releaseNotes: "" } })));
  const manager = renderSettings(permissions);
  assert.match(manager, /My Account/);
  assert.match(manager, /Appearance/);
  assert.match(manager, /href="\/time-off\?settings=1"/);
  assert.match(manager, /href="\/tasks\?view=cleaning"/);
  assert.match(manager, /href="\/settings\/roles"/);
  assert.doesNotMatch(renderSettings([]), /Time-off policy|Cleaning pool|Roles and Permissions/);
  assert.doesNotMatch(renderSettings(permissions, { ...actual, current: { ...actual.current, permissions: [] } }),
    /Time-off policy|Cleaning pool|Roles and Permissions/);
  assert.doesNotMatch(renderSettings(permissions, actual, { ...actual, current: { ...actual.current, store: { id: 12 } } }), /My Account/);
});

test("dashboard hides stale store data and role-preview data", () => {
  const renderGuard = (currentWorkspace, loading, previewRoleId) => renderToStaticMarkup(React.createElement(PermissionContext.Provider,
    { value: { workspace: currentWorkspace, loading, previewRoleId } },
    React.createElement(DashboardGuard, { actorId: 1, storeId: 11 }, "Private dashboard data")));
  assert.match(renderGuard(workspace, false, null), /Private dashboard data/);
  assert.doesNotMatch(renderGuard(workspace, true, null), /Private dashboard data/);
  assert.doesNotMatch(renderGuard(workspace, false, 23), /Private dashboard data/);
  assert.doesNotMatch(renderGuard({ ...workspace, current: { store: { id: 12 } } }, false, null), /Private dashboard data/);
});

test("dashboard summaries use the store business day and count only scoped shared mandatory tasks", () => {
  const now = Date.parse("2026-12-10T09:30:00Z");
  assert.equal(dashboardBusinessDate(now, "America/Chicago", "04:00:00"), "2026-12-09");
  assert.equal(dashboardBusinessDate(now, "America/Chicago", "03:00:00"), "2026-12-10");
  assert.equal(dashboardBusinessDate(now, "America/Chicago", null), null);
  const base = { id: 1, isSharedStore: true, isOptional: false, businessDate: "2026-12-09",
    status: 1, availableAt: "2026-12-10T08:00:00Z", dueAt: "2026-12-10T10:00:00Z" };
  assert.deepEqual(dashboardSharedOperations([base, base, { ...base, id: 2, status: 5 },
    { ...base, id: 3, isOptional: true }, { ...base, id: 4, isSharedStore: false },
    { ...base, id: 5, businessDate: "2026-12-10" }, { ...base, id: 6, status: 7 },
    { ...base, id: 7, availableAt: "2026-12-10T10:00:00Z" },
    { ...base, id: 8, status: 3 }], "2026-12-09", now),
  { total: 5, completed: 1, missed: 1, upcoming: 1, actionable: 1, awaiting: 1 });
  const inspection = { checklist: [{ id: 1, responseType: "yes_no", expectedAnswer: false, response: false }],
    history: [{ checklist: [{ requirementId: 1, response: true }] }] };
  assert.equal(dashboardHasInspectionIssue(inspection), true);
  assert.equal(dashboardHasInspectionIssue({ ...inspection,
    checklist: [{ ...inspection.checklist[0], expectedAnswer: null }] }), false);
});

test("time off is available to members and manager controls follow displayed and actual permission", () => {
  const data = { today: "2026-12-10", noticeDays: 14, canViewStore: true, canManagePolicy: true,
    requests: [{ id: 1, userId: 1, name: "Test", startDate: "2026-12-20", endDate: "2026-12-21",
      submittedAt: "2026-12-10T12:00:00Z", submittedDate: "2026-12-10", shortNotice: true, isMine: true },
    { id: 2, userId: 2, name: "Other", startDate: "2026-12-22", endDate: "2026-12-22",
      submittedAt: "2026-12-10T12:00:00Z", submittedDate: "2026-12-10", shortNotice: true, isMine: false }] };
  const renderTimeOff = (displayPermissions, state = data) => renderToStaticMarkup(React.createElement(PermissionContext.Provider,
    { value: { workspace, displayPermissions, loading: false } }, React.createElement(TimeOffWorkspace, { data: state })));
  const manager = renderTimeOff(["time_off.view_store", "time_off.manage_policy"]);
  assert.match(manager, /Store requests/);
  assert.match(manager, /Settings/);
  assert.match(manager, /Less than 14 days/);
  assert.doesNotMatch(manager, /Other/);
  const employee = renderTimeOff([]);
  assert.match(employee, /Request time off/);
  assert.doesNotMatch(employee, /Store requests|Settings|Other/);
  assert.doesNotMatch(renderTimeOff(["time_off.view_store"], { ...data, canViewStore: false }), /Store requests/);
});

test("calendar shows shared events and gates manager data and controls on actual and displayed permissions", () => {
  const data = { month: "2026-12-01", today: "2026-12-10", canViewStore: true, canManageEvents: true,
    events: [{ id: 1, date: "2026-12-10", title: "Store meeting", description: "", icon: "star", color: "#6366F1" }],
    requests: [{ id: 1, startDate: "2026-12-09", endDate: "2026-12-11", isMine: false, name: "Other employee" },
      { id: 2, startDate: "2026-12-10", endDate: "2026-12-10", isMine: false, name: "Another employee" }] };
  const renderCalendar = (permissions, state = data) => renderToStaticMarkup(React.createElement(PermissionContext.Provider,
    { value: { workspace, displayPermissions: permissions, loading: false } }, React.createElement(CalendarWorkspace, { data: state })));
  const manager = renderCalendar(["calendar.manage_events", "time_off.view_store"]);
  assert.match(manager, /Other employee/);
  assert.doesNotMatch(manager, /Add event/);
  assert.match(manager, /Another employee/);
  assert.match(manager, /calendar-event-heading/);
  assert.match(manager, /background-color:#6366F1/);
  assert.match(renderCalendar(["calendar.manage_events"], { ...data, events: [] }), /Add event/);
  assert.match(manager, /Store meeting/);
  assert.match(manager, /month=2026-11/);
  const employee = renderCalendar([]);
  assert.match(employee, /Store meeting/);
  assert.match(employee, /Request day off/);
  assert.doesNotMatch(employee, /Other employee|Another employee|Add event/);
  assert.doesNotMatch(renderCalendar(["calendar.manage_events", "time_off.view_store"],
    { ...data, canManageEvents: false, canViewStore: false }), /Other employee|Add event/);
});

function render(displayPermissions, previewRoleId = null) {
  const context = {
    workspace, displayPermissions, previewRoleId, debugCatalog: previewRoleId === null ? null : catalog,
    setPreviewRoleId() {}, switchStore() {}, loading: false, error: null,
  };
  return renderToStaticMarkup(React.createElement(PermissionContext.Provider, { value: context },
    React.createElement(AppShell, { features: visibility, previewOnly: [], theme: null },
      React.createElement(PermissionGuard, { requirement: { permission: "employees.view" } },
        React.createElement("button", null, "Employee button")),
      React.createElement(RolePermissionsEditor, { catalog, workspace }),
    ),
  ));
}

test("navigation and permission-guarded buttons follow the displayed role permissions", () => {
  const granted = render(["employees.view", "roles.create"]);
  assert.match(granted, /href="\/employees"/);
  assert.match(granted, />Employee button<\/button>/);
  assert.match(granted, />Create role<\/button>/);
  const denied = render([]);
  assert.doesNotMatch(denied, /href="\/employees"/);
  assert.doesNotMatch(denied, />Employee button<\/button>/);
  assert.doesNotMatch(denied, />Create role<\/button>/);
});

test("assigned task tabs respect permissions and hide completed work by default", () => {
  const permissions = ["tasks.view", "tasks.submit", "tasks.view_subordinates", "tasks.create", "tasks.assign"];
  const task = { id: 1, instanceId: 1, name: "Open task", description: "", priority: 1, dueAt: "2099-01-01T00:00:00Z",
    status: 1, assignedBy: "Manager", assignedById: 1, requiresPhoto: false, approvalRequired: false,
    applausePoints: 0, crewCredits: 0, teamId: null, assigneeName: "Alex", userId: 2, participantIds: [2],
    teamRecipients: [], isMine: true, myStatus: 1, inScope: true, availableAt: "2026-01-01T00:00:00Z", createdAt: "2026-01-01T00:00:00Z", completedBy: null, history: [], checklist: [], deadlineHistory: [] };
  const data = { actorId: 1, storeId: 11, timezone: "America/Chicago", generatedAt: new Date("2026-12-01T00:00:00Z").getTime(), permissions,
    assignments: [task, { ...task, id: 2, instanceId: 2, name: "Finished task", status: 5, myStatus: 5 },
      { ...task, id: 3, instanceId: 3, name: "Exempt team task", teamId: 9, status: 1, myStatus: 6 }],
    people: [], teams: [], directReports: [], reports: [], recurrences: [] };
  const renderTasks = (displayPermissions, props = {}, currentWorkspace = workspace) => renderToStaticMarkup(React.createElement(PermissionContext.Provider,
    { value: { workspace: currentWorkspace, displayPermissions, loading: false } }, React.createElement(AssignedTaskWorkspaceView, { data, ...props })));
  const authorized = renderTasks(permissions);
  assert.match(authorized, /My Tasks/);
  assert.match(authorized, /To Do/);
  assert.match(authorized, /Upcoming/);
  assert.match(authorized, /Submitted/);
  assert.match(authorized, /History/);
  assert.match(authorized, /My Crew/);
  assert.match(authorized, /Task Management/);
  assert.match(authorized, /Create task/);
  assert.match(authorized, /Open task/);
  assert.doesNotMatch(authorized, /Finished task|Exempt team task/);
  const preview = renderTasks(["tasks.view", "tasks.submit"]);
  assert.doesNotMatch(preview, /My Crew|Task Management|Create task/);
  assert.match(renderTasks(permissions, { initialView: "crew" }), /aria-selected="true">My Crew/);
  assert.doesNotMatch(renderTasks(["tasks.view"], { initialView: "crew" }), /aria-selected="true">My Crew/);
  assert.match(renderTasks(permissions, { initialCreate: true }), /DAILY RHYTHM/);
  assert.match(renderTasks(permissions, { initialAssignment: 1 }), /assigned-detail/);
  assert.doesNotMatch(renderTasks(permissions, { initialAssignment: 999 }), /assigned-detail/);
  assert.doesNotMatch(renderTasks(permissions, { initialAssignment: 1 },
    { ...workspace, current: { ...workspace.current, store: { id: 12 } } }), /Open task/);
});

test("crew notifications count only actionable individual assignments for direct reports", () => {
  const now = Date.parse("2026-12-09T12:00:00Z");
  const base = { id: 1, userId: 2, teamId: null, isSharedStore: false, status: 1,
    availableAt: "2026-12-09T10:00:00Z", dueAt: "2026-12-09T11:00:00Z", isRecurring: false };
  const assignments = [
    base, { ...base },
    { ...base, id: 2, userId: 3, dueAt: "2026-12-10T11:00:00Z" },
    { ...base, id: 3, userId: 4 },
    { ...base, id: 4, teamId: 8 },
    { ...base, id: 5, isSharedStore: true },
    { ...base, id: 6, availableAt: "2026-12-10T10:00:00Z" },
    { ...base, id: 7, status: 3 },
    { ...base, id: 8, status: 5 },
    { ...base, id: 9, isRecurring: true },
  ];
  const stats = crewTaskStatistics(assignments, [2, 3], now);
  assert.equal(stats.outstanding, 1);
  assert.equal(stats.overdue, 0);
  assert.equal(stats.byEmployee.has(2), false);
  assert.deepEqual(stats.byEmployee.get(3), { outstanding: 1, overdue: 0 });
  const updated = crewTaskStatistics([
    { ...base, status: 2, dueAt: "2026-12-10T11:00:00Z" },
    { ...base, id: 2, status: 4, dueAt: null },
  ], [2], now);
  assert.equal(updated.outstanding, 2);
  assert.equal(updated.overdue, 0);
});

test("task tabs exclude expired and optional work from personal and crew counts", () => {
  const permissions = ["tasks.view", "tasks.submit", "tasks.view_subordinates"];
  const base = { id: 1, instanceId: 1, name: "Assigned task", description: "", priority: 1,
    dueAt: "2026-12-09T11:00:00Z", availableAt: "2026-12-09T10:00:00Z", isRecurring: false,
    status: 1, assignedBy: "Manager", assignedById: 1, requiresPhoto: false, approvalRequired: false,
    applausePoints: 0, crewCredits: 0, teamId: null, isSharedStore: false, assigneeName: "Alex",
    userId: 2, participantIds: [2], teamRecipients: [], isMine: false, myStatus: 1, inScope: true,
    createdAt: "2026-12-09T10:00:00Z", completedBy: null, history: [], checklist: [] };
  const data = { actorId: 1, storeId: 11, timezone: "America/Chicago", generatedAt: Date.parse("2026-12-09T12:00:00Z"), permissions,
    assignments: [base, { ...base, id: 2, instanceId: 2, userId: 1, participantIds: [1], isMine: true },
      { ...base, id: 3, instanceId: 3, teamId: 8 }, { ...base, id: 4, instanceId: 4, isSharedStore: true },
      { ...base, id: 5, instanceId: 5, userId: 1, participantIds: [1], isMine: true,
        dueAt: "2026-12-10T11:00:00Z", isOptional: true, name: "Optional cleaning", teamId: 8,
        teamIcon: "Sparkles", teamColor: "#6366F1", assigneeName: "Blue Team", area: "Kitchen",
        applausePoints: 15, crewCredits: 3, estimatedMinutes: 20,
        checklist: [{ completedAt: "2026-12-09" }, { completedAt: null }] }],
    people: [], teams: [], directReports: [{ id: 2, name: "Alex", role: "Crew" }], reports: [], recurrences: [] };
  const markup = renderToStaticMarkup(React.createElement(PermissionContext.Provider,
    { value: { workspace, displayPermissions: permissions, loading: false } }, React.createElement(AssignedTaskWorkspaceView, { data })));
  assert.doesNotMatch(markup, /personal task actions|outstanding direct-report tasks/);
  assert.match(markup, /Bonus Opportunities/);
  assert.match(markup, /Optional cleaning/);
  assert.match(markup, /Blue Team/);
  assert.match(markup, /Kitchen/);
  assert.match(markup, /15<\/strong> Applause Points/);
  assert.match(markup, /3<\/strong> Crew Credits/);
  assert.match(markup, /Checklist: 1 of 2 completed/);
  const notOverdue = renderToStaticMarkup(React.createElement(PermissionContext.Provider,
    { value: { workspace, displayPermissions: permissions, loading: false } },
    React.createElement(AssignedTaskWorkspaceView, { data: { ...data,
      assignments: [{ ...base, dueAt: "2026-12-10T11:00:00Z" }] } })));
  assert.match(notOverdue, /class="assigned-badge" aria-label="1 outstanding direct-report tasks"/);
  assert.doesNotMatch(notOverdue, /personal task actions/);
});

test("reward displays hide zero currencies and cleaning library identifies today's team", () => {
  const renderReward = (applause, credits) => renderToStaticMarkup(React.createElement(RewardDisplay, { applause, credits }));
  assert.equal(renderReward(0, 0), "");
  assert.match(renderReward(0, 2), /Crew Credits/);
  assert.doesNotMatch(renderReward(0, 2), /Applause Points/);
  const pool = { installed: true, businessDate: "2026-12-09", schedulerReady: true, settings: null,
    tasks: [{ id: 1, name: "Clean lobby", area: "Lobby", applause: 10, credits: 2, active: true,
      availability: "Assigned today", missedCount: 0, cooldownRemaining: 0, eligible: false }],
    assignments: [{ id: 1, taskId: 1, teamId: 4, teamName: "Blue Team", businessDate: "2026-12-09", status: 1 }],
    teams: [{ id: 4, name: "Blue Team", icon: "Sparkles", color: "#6366F1", active: true }] };
  const markup = renderToStaticMarkup(React.createElement(CleaningPoolSection, { pool, teams: [], timezone: "UTC",
    canEdit: true, canApplause: true, canCredits: true, visibleTasks: [], openTask() {} }));
  assert.match(markup, /Clean lobby/);
  assert.match(markup, /Blue Team/);
  assert.match(markup, /Assigned/);
  assert.match(markup, /title="Applause Points"/);
  assert.match(markup, /title="Crew Credits"/);
});

test("inspection details highlight unexpected answers and retain submitted explanations", () => {
  const step = { id: 8, name: "Dishes done?", instructions: "", requiresPhoto: false,
    responseType: "yes_no", expectedAnswer: true, photoCondition: "no", explanationCondition: "no",
    response: false, explanation: "Still dirty", completedBy: "Alex", completedAt: "2026-12-09T12:00:00Z", hasPhoto: false };
  const task = { id: 1, name: "Morning Manager Walk", description: "", priority: 1, status: 5, isMine: false,
    isOptional: false, assignedBy: "Manager", dueAt: null, approvalRequired: false, requiresPhoto: false,
    applausePoints: 0, crewCredits: 0, teamId: null, checklist: [step], deadlineHistory: [],
    history: [{ id: 3, submitterName: "Alex", createdAt: "2026-12-09T12:00:00Z", status: 1, notes: "", feedback: "",
      photoCount: 0, checklist: [{ requirementId: 8, response: false, explanation: "Still dirty", completedBy: "Alex",
        completedAt: "2026-12-09T12:00:00Z", hasPhoto: false }] }] };
  const html = renderToStaticMarkup(React.createElement(AssignedTaskDetail, { task, timezone: "UTC", canSubmit: false,
    pending: false, action: async () => true, completed() {} }));
  assert.match(html, /Inspection issue/);
  assert.match(html, /Still dirty/);
  assert.match(html, /0% inspection score/);
  assert.equal(taskHasInspectionIssue(task), true);
  assert.equal(taskHasInspectionIssue({ ...task, checklist: [{ ...step, expectedAnswer: false }], history: [] }), false);
});

test("yes/no response controls do not preselect an answer or show conditional evidence", () => {
  const step = { name: "Dishes done?", responseType: "yes_no", expectedAnswer: true, response: null,
    explanation: null, photoCondition: "no", explanationCondition: "no", hasPhoto: false };
  const html = renderToStaticMarkup(React.createElement(ChecklistResponseField, { step, disabled: false, save() {} }));
  assert.equal((html.match(/aria-pressed="false"/g) ?? []).length, 2);
  assert.doesNotMatch(html, /aria-pressed="true"|Required photo|Required explanation/);
  const partial = renderToStaticMarkup(React.createElement(ChecklistResponseField, {
    step: { ...step, response: false, completedAt: null }, disabled: false, save() {},
  }));
  assert.match(partial, /Required photo/);
  assert.match(partial, /Required explanation/);
  assert.match(partial, /aria-pressed="true"/);
});

test("employee task detail gates submission on completed evidence and labels its action", () => {
  const step = { id: 8, name: "Check dishes", instructions: "", responseType: "checkbox", expectedAnswer: null,
    response: true, explanation: null, photoCondition: "always", explanationCondition: "never",
    hasPhoto: false, answeredAt: "2026-12-09T12:00:00Z", completedAt: null, completedBy: "Alex" };
  const task = { id: 1, name: "Clean", description: "", priority: 1, status: 1, isMine: true, isOptional: false,
    assignedBy: "Manager", availableAt: "2020-01-01T00:00:00Z", dueAt: "2099-01-01T00:00:00Z",
    approvalRequired: false, requiresPhoto: false, applausePoints: 0, crewCredits: 0, teamId: null,
    isSharedStore: false, checklist: [step], deadlineHistory: [], history: [] };
  const render = (value) => renderToStaticMarkup(React.createElement(AssignedTaskDetail, {
    task: value, timezone: "UTC", canSubmit: true, pending: false, completed() {},
  }));
  const incomplete = render(task);
  assert.match(incomplete, /1 step remaining/);
  assert.match(incomplete, /Required photo/);
  assert.match(incomplete, /disabled="">Complete Task/);
  assert.doesNotMatch(incomplete, /No instructions provided|Start task|Submission history/);
  const ready = render({ ...task, checklist: [], approvalRequired: true });
  assert.match(ready, />Submit for Approval/);
  assert.match(render({ ...task, checklist: [], status: 4 }), />Resubmit Task/);
  assert.doesNotMatch(render({ ...task, status: 7 }), /Complete Task|Submit for Approval/);
});

test("task creation begins with the audience step while editing retains the existing details", () => {
  const data = { people: [], teams: [], permissions: [], timezone: "America/Chicago" };
  const renderEditor = (task) => renderToStaticMarkup(React.createElement(PermissionContext.Provider,
    { value: { workspace, displayPermissions: [], loading: false } },
    React.createElement(AssignedTaskEditor, { data, task, pending: false, submit() {}, close() {} })));
  const create = renderEditor(null);
  assert.match(create, /Specific employees/);
  assert.match(create, /Specific teams/);
  assert.match(create, /Continue/);
  assert.doesNotMatch(create, /Due date and time|Approval required/);
  const edit = renderEditor({ name: "Existing task", description: "Existing instructions", priority: 2 });
  assert.match(edit, /Existing task/);
  assert.match(edit, /Existing instructions/);
  assert.match(edit, /Save changes/);
  assert.doesNotMatch(edit, /Specific employees|Continue/);
});

test("task countdown uses the largest whole unit and handles opening and overdue times", () => {
  const now = 1_000_000_000;
  assert.equal(formatTaskCountdown(now + 3 * 86400_000 + 1000, now), "3 days left");
  assert.equal(formatTaskCountdown(now + 3600_000, now), "1 hour left");
  assert.equal(formatTaskCountdown(now + 5 * 60_000, now), "5 minutes left");
  assert.equal(formatTaskCountdown(now + 10_000, now), "10 seconds left");
  assert.equal(formatTaskCountdown(now + 999, now), "Due now");
  assert.equal(formatTaskCountdown(now - 2 * 3600_000, now), "2 hours overdue");
  assert.equal(formatTaskCountdown(now + 3 * 3600_000, now, true), "Opens in 3 hours");
});

test("approval queue does not display a role-preview submission without verification permission", () => {
  const data = { actorId: 1, storeId: 11, timezone: "America/Chicago", generatedAt: new Date("2026-12-01T00:00:00Z").getTime(), permissions: ["tasks.verify"],
    assignments: [{ id: 1, name: "Review task", dueAt: null, assigneeName: "Alex", checklist: [],
      history: [{ id: 8, submitterName: "Alex", createdAt: "2026-01-01T00:00:00Z", canReview: true, notes: "", photoCount: 0, checklist: [] }] }] };
  const renderQueue = (displayPermissions) => renderToStaticMarkup(React.createElement(PermissionContext.Provider,
    { value: { workspace, displayPermissions, loading: false } }, React.createElement(AssignedTaskApprovals, { data })));
  assert.match(renderQueue(["tasks.verify"]), /Review task/);
  assert.doesNotMatch(renderQueue([]), /Review task/);
});

test("task and approval navigation badges only show current-store action counts", () => {
  const permissions = ["tasks.view", "tasks.verify"];
  const context = { workspace, displayPermissions: permissions, loading: false, switchStore() {}, error: null };
  const renderShell = (taskNotifications) => renderToStaticMarkup(React.createElement(PermissionContext.Provider,
    { value: context }, React.createElement(AppShell, { taskNotifications, features: visibility, previewOnly: [], theme: null }, null)));
  const counts = { actorId: 1, storeId: 11, myCount: 2, overdueCount: 1, approvalCount: 3 };
  assert.match(renderShell(counts), /aria-label="2 task actions, including overdue"/);
  assert.match(renderShell(counts), /aria-label="3 approvals"/);
  assert.doesNotMatch(renderShell({ ...counts, storeId: 12 }), /task actions|3 approvals/);
  assert.doesNotMatch(renderShell({ ...counts, myCount: 0, overdueCount: 0, approvalCount: 0 }), /task actions|aria-label="0 approvals"/);
});

test("role preview changes client visibility without changing the authenticated workspace", () => {
  const preview = render(["employees.view"], 23);
  assert.match(preview, /Role preview: Crew/);
  assert.match(preview, /href="\/employees"/);
  assert.doesNotMatch(preview, />Create role<\/button>/);
  assert.deepEqual(workspace.current.permissions, ["employees.view", "roles.create"]);
});

test("confirmation dialog associates its title and description with the dialog", () => {
  const html = renderToStaticMarkup(React.createElement(ConfirmationDialog, {
    options: { title: "Delete role?", description: "This affects every store.", confirmLabel: "Delete role", variant: "danger" },
    dialogRef: React.createRef(), onCancel() {}, onConfirm() {},
  }));
  const titleId = html.match(/aria-labelledby="([^"]+)"/)?.[1];
  const descriptionId = html.match(/aria-describedby="([^"]+)"/)?.[1];
  assert.ok(titleId);
  assert.ok(descriptionId);
  assert.ok(html.includes(`id="${titleId}">Delete role?</h2>`));
  assert.ok(html.includes(`id="${descriptionId}">This affects every store.</p>`));
  assert.match(html, /confirmation-danger[^"]*"[^>]*>Delete role<\/button>/);
  assert.match(html, />Cancel<\/button>/);
});

test("employee directory displays scoped counts, statuses, and permitted controls", () => {
  const permissions = ["employees.view", "employees.create", "employees.assign_role", "employees.assign_leader"];
  const employeeWorkspace = { ...workspace, current: { ...workspace.current, permissions } };
  const employee = { id: 2, name: "Alex Long", username: "a-very-long-username", roleId: 2, roleName: "Team Lead", roleRank: 10,
    leaderId: 1, leaderName: "Manager", membershipActive: true, isActive: true, canViewManagement: true, canManage: true, status: 1, primary: true };
  const directory = { employees: [employee, { ...employee, id: 3, name: "Pat Crew", roleId: 3, roleName: "Team Member", roleRank: 0,
    membershipActive: false, isActive: false, status: 1 }], assignableRoles: [{ id: 3, name: "Team Member" }] };
  const context = { workspace: employeeWorkspace, displayPermissions: permissions };
  const html = renderToStaticMarkup(React.createElement(PermissionContext.Provider, { value: context },
    React.createElement(EmployeeDirectoryView, { directory, workspace: employeeWorkspace })));
  assert.match(html, /Total employees<\/span><strong>1<\/strong>/);
  assert.match(html, /Management<\/span><strong>1<\/strong>/);
  assert.match(html, /Crew members<\/span><strong>0<\/strong>/);
  assert.doesNotMatch(html, /Pat Crew|Inactive at store/);
  assert.match(html, /title="a-very-long-username"/);
  assert.match(html, /Add employee<\/button>/);
  const denied = renderToStaticMarkup(React.createElement(PermissionContext.Provider, { value: { ...context, displayPermissions: ["employees.view"] } },
    React.createElement(EmployeeDirectoryView, { directory, workspace: employeeWorkspace })));
  assert.doesNotMatch(denied, /Add employee<\/button>/);
  assert.doesNotMatch(denied, /Select all manageable employees/);
});

test("employee profile exposes only authorized account and store editing", () => {
  const employee = { id: 2, name: "Alex Long", username: "alex", firstName: "Alex", lastName: "Long", roleName: "Team Member",
    membershipActive: true, canViewManagement: true, canManage: true, primary: false, status: 1, leaderId: 1, applausePoints: 8, crewCredits: 12 };
  const employeeWorkspace = { ...workspace, user: { ...workspace.user, is_global_admin: false },
    current: { ...workspace.current, permissions: ["employees.edit", "employees.assign_role"] } };
  const directory = { employees: [employee], assignableRoles: [{ id: 3, name: "Team Member" }] };
  const renderProfile = (actual, preview, person = employee) => renderToStaticMarkup(React.createElement(PermissionContext.Provider,
    { value: { workspace: actual, displayPermissions: preview, loading: false } },
    React.createElement(EmployeeManagement, { employee: person, directory, workspace: actual, memberships: [], teams: null })));
  const html = renderProfile(employeeWorkspace, employeeWorkspace.current.permissions);
  assert.match(html, /Change role/);
  assert.match(html, /Monthly Applause Points/);
  assert.match(html, /Permanent Crew Credits/);
  assert.doesNotMatch(html, /name="firstName"/);
  assert.doesNotMatch(html, /Reset PIN/);
  assert.doesNotMatch(html, /alex/);
  const previewDenied = renderProfile(employeeWorkspace, []);
  assert.doesNotMatch(previewDenied, /Change role<\/button>/);
  const publicProfile = renderProfile(employeeWorkspace, employeeWorkspace.current.permissions,
    { ...employee, canViewManagement: false, canManage: false, username: null, applausePoints: null, crewCredits: null });
  assert.doesNotMatch(publicProfile, />Account<\/button>/);
  assert.doesNotMatch(publicProfile, />Edit profile<\/button>/);
});

test("team directory respects real and preview permissions and shows active teams and unassigned employees", () => {
  const permissions = ["teams.view", "teams.create"];
  const teamWorkspace = { ...workspace, current: { ...workspace.current, permissions } };
  const person = { id: 2, name: "Alex", roleName: "Crew", roleId: 3, roleRank: 0, leaderId: 1, leaderName: "Manager", applausePoints: 5, teamNames: [], active: true, canManage: true };
  const team = { id: 5, name: "Front line", description: "Service", color: "invalid", icon: "unknown", isActive: true,
    createdAt: "2026-01-01", leaderId: 2, leaderName: "Alex", leaderActive: true, canManage: true, members: [person] };
  const directory = { employees: [person], teams: [team, { ...team, id: 6, name: "Old team", isActive: false }], unassigned: [person] };
  const renderTeams = (actual, preview) => renderToStaticMarkup(React.createElement(PermissionContext.Provider,
    { value: { workspace: actual, displayPermissions: preview } },
    React.createElement(TeamDirectoryView, { directory, workspace: actual })));
  const allowed = renderTeams(teamWorkspace, permissions);
  assert.match(allowed, /href="\/teams\/5"/);
  assert.doesNotMatch(allowed, /Old team/);
  assert.match(allowed, /Unassigned \(1\)/);
  assert.match(allowed, /Create team<\/button>/);
  const picker = renderToStaticMarkup(React.createElement(TeamAppearancePicker, { icon: "users", color: "#6366F1", onIconChange() {}, onColorChange() {} }));
  assert.match(picker, /aria-label="trophy"/);
  assert.match(picker, /aria-label="Color #6366F1"/);
  assert.match(picker, />Team appearance</);
  const groupPicker = renderToStaticMarkup(React.createElement(TeamAppearancePicker, {
    icon: "shield", color: "#0D9488", label: "Group appearance", onIconChange() {}, onColorChange() {},
  }));
  assert.match(groupPicker, />Group appearance</);
  assert.match(groupPicker, /Selected icon: shield/);
  assert.match(groupPicker, /aria-label="Color #0D9488"[^>]*checked/);
  assert.doesNotMatch(renderTeams(teamWorkspace, ["teams.view"]), /Create team<\/button>/);
  assert.doesNotMatch(renderTeams({ ...teamWorkspace, current: { ...teamWorkspace.current, permissions: ["teams.view"] } }, permissions),
    /Create team<\/button>/);
});

test("team icon catalog includes every supplied SVG", () => {
  const icons = fs.readdirSync(path.join(root, "..", "icons")).filter((name) => name.endsWith(".svg"));
  for (const icon of icons) assert.ok(Object.hasOwn(teamIcons, icon.slice(0, -4)), `${icon} is missing`);
});

test("training personal access does not expose management without actual and displayed permission", () => {
  const permissions = ["training.manage"];
  const actual = { ...workspace, current: { ...workspace.current, permissions } };
  const data = { actorId: 1, storeId: 11, timezone: "America/Chicago", manager: true, asOf: Date.parse("2026-01-02T00:00:00Z"),
    definitions: [], rollouts: [], candidates: [], directReports: [], assignedGroups: [],
    assignments: [{ id: 1, userId: 1, trainerId: 2, parentId: 2, status: "locked",
      deadlineAt: null, trainingName: "Safety", trainerName: "Alex", instructions: "Review guide", materials: [] }] };
  const renderTraining = (display) => renderToStaticMarkup(React.createElement(PermissionContext.Provider,
    { value: { workspace: actual, displayPermissions: display, loading: false } },
    React.createElement(TrainingWorkspaceView, { data })));
  const allowed = renderTraining(permissions);
  assert.match(allowed, /My Learning/);
  assert.match(allowed, /My Crew/);
  assert.match(allowed, /Training Management/);
  assert.doesNotMatch(allowed, /Deadline starts when unlocked/);
  assert.doesNotMatch(allowed, /Confirm training received/);
  assert.doesNotMatch(renderTraining([]), /Training Management/);
});

test("training completion never rounds an incomplete result up to 100 percent", () => {
  const render = (completed, total) => renderToStaticMarkup(React.createElement(TrainingCompletion,
    { name: "Safety", completion: { completed, total, scope: "store" } }));
  assert.match(render(199, 200), /99% complete/);
  assert.doesNotMatch(render(199, 200), /training-library-completion complete/);
  assert.match(render(200, 200), /100% complete/);
  assert.match(render(200, 200), /training-library-completion complete/);
  assert.match(render(0, 0), /No active employees/);
});

test("learning groups show actionable training first without repeating shared assignments or trainers", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  const items = Array.from({ length: 11 }, (_, index) => ({
    id: index + 1, userId: 1, trainerId: 2, parentId: 50, trainerName: "Alex Trainer", trainerRole: "Lead",
    trainingName: `CrewPulse Basics - Lesson ${index + 1}`, status: index === 0 ? "completed"
      : index === 1 ? "locked" : index === 10 ? "awaiting_confirmation" : "available",
    deadlineAt: index === 1 ? null : "2026-12-09T12:00:00Z", instructions: "Private instructions", materials: [],
  }));
  const groups = [{ id: 1, userId: 1, name: "CrewPulse Basics", icon: "users", color: "#6366F1",
    assignmentIds: items.map((item) => item.id) },
  { id: 2, userId: 1, name: "Another group", icon: "users", color: "#6366F1", assignmentIds: [3] }];
  const grouped = groupTrainingAssignments(items, groups, 1);
  assert.equal(grouped.grouped.length, 1);
  assert.equal(grouped.grouped[0].assignments.length, 11);
  assert.equal(grouped.standalone.length, 0);
  const html = renderToStaticMarkup(React.createElement(MyLearning, {
    assignments: items, groups, actorId: 1, timezone: "America/Chicago", now, pending: false, action() {},
  }));
  assert.match(html, /11 trainings.*1 completed.*10 outstanding/);
  assert.equal((html.match(/Alex Trainer/g) ?? []).length, 1);
  assert.ok(html.indexOf("Lesson 11") < html.indexOf("Lesson 3"));
  assert.doesNotMatch(html, />Lesson 1</);
  assert.doesNotMatch(html, />Lesson 2</);
  assert.doesNotMatch(html, /Private instructions|Confirm Training Received/);
  assert.match(html, /1 day overdue/);
  const locked = renderToStaticMarkup(React.createElement(TrainingGroupRows, {
    items, groups, userId: 1, include: (item) => item.status === "locked",
    renderRow: (item) => React.createElement("span", null, item.trainingName),
  }));
  assert.match(locked, /Lesson 2/);
  assert.doesNotMatch(locked, /Lesson 3/);
  const trainerRow = renderToStaticMarkup(React.createElement(TrainingRow,
    { item: items[10], now, trainerView: true, open() {} }));
  assert.match(trainerRow, /Awaiting confirmation/);
  assert.doesNotMatch(trainerRow, /needs-confirmation|Ready to confirm/);
});

test("team member picker recommends only eligible direct reports", () => {
  const person = { id: 2, name: "Alex", roleName: "Crew", roleId: 3, roleRank: 0, leaderId: 7,
    leaderName: "Ava", teamNames: ["Morning"], active: true, canManage: true };
  const html = renderToStaticMarkup(React.createElement(TeamMemberPicker, {
    people: [person, { ...person, id: 3, name: "Other", leaderId: 1 },
      { ...person, id: 4, name: "Hidden", canManage: false }, { ...person, id: 5, name: "Inactive", active: false }],
    leaderId: 7, leaderName: "Ava", pending: false, error: null, onSubmit() {}, onCancel() {},
  }));
  assert.match(html, /Recommended members/);
  assert.match(html, /These employees report directly to Ava/);
  assert.match(html, /Teams: Morning/);
  assert.ok(html.indexOf("Alex") < html.indexOf("Other"));
  assert.doesNotMatch(html, /Hidden|Inactive/);
});

test("team profile shows management controls only in authorized scope and preview", () => {
  const permissions = ["teams.view", "teams.edit", "teams.assign_leader", "teams.manage_members", "teams.deactivate"];
  const teamWorkspace = { ...workspace, current: { ...workspace.current, permissions } };
  const person = { id: 2, name: "Alex", roleName: "Crew", roleId: 3, roleRank: 0, leaderId: 1, leaderName: "Manager", applausePoints: 5, teamNames: [], active: true, canManage: true };
  const team = { id: 5, name: "Front line", description: null, color: "#6366F1", icon: "users", isActive: true,
    createdAt: "2026-01-01", leaderId: 2, leaderName: "Alex", leaderActive: true, canManage: true, members: [person] };
  const renderProfile = (item, preview) => renderToStaticMarkup(React.createElement(PermissionContext.Provider,
    { value: { workspace: teamWorkspace, displayPermissions: preview, loading: false } },
    React.createElement(TeamProfile, { team: item, employees: [person], actorId: 1, storeId: 11,
      storeName: "Test store", permissions })));
  const allowed = renderProfile(team, permissions);
  assert.match(allowed, /Edit team/);
  assert.match(allowed, /Add members/);
  assert.match(allowed, /Team leader/);
  assert.match(allowed, /Deactivate team/);
  assert.doesNotMatch(renderProfile(team, ["teams.view"]), /Add members/);
  assert.doesNotMatch(renderProfile({ ...team, canManage: false }, permissions), />Edit team<\/button>/);
  assert.doesNotMatch(renderProfile({ ...team, isActive: false }, permissions), /Deactivate team<\/button>/);
});

test("cross-module employee links and training assignment respect availability", () => {
  const permissions = ["teams.view", "employees.view"];
  const teamWorkspace = { ...workspace, current: { ...workspace.current, permissions } };
  const person = { id: 2, name: "Alex", roleName: "Crew", active: true };
  const team = { id: 5, name: "Front line", description: null, color: "#6366F1", icon: "users", isActive: true,
    createdAt: "2026-01-01", leaderId: 2, leaderName: "Alex", leaderActive: true, canManage: false, members: [person] };
  const renderProfile = (available, preview) => renderToStaticMarkup(React.createElement(PermissionContext.Provider,
    { value: { workspace: teamWorkspace, displayPermissions: preview, loading: false } },
    React.createElement(TeamProfile, { team, employees: [person], actorId: 1, storeId: 11,
      storeName: "Test store", permissions, employeesAvailable: available })));
  assert.match(renderProfile(true, permissions), /href="\/employees\/2"/);
  assert.doesNotMatch(renderProfile(false, permissions), /href="\/employees\/2"/);
  assert.doesNotMatch(renderProfile(true, ["teams.view"]), /href="\/employees\/2"/);
  const data = { groupsInstalled: true, definitions: [], candidates: [], trainingGroups: [
    { id: 1, name: "Basics", description: "", icon: "users", color: "#6366F1", trainingIds: [], employeeCount: 0, active: true },
  ] };
  const renderGroups = (available) => renderToStaticMarkup(React.createElement(TrainingGroupsView, { data, employeesAvailable: available }));
  assert.match(renderGroups(true), /Assign to employee/);
  assert.doesNotMatch(renderGroups(false), /Assign to employee/);
  assert.match(renderGroups(false), /requires access to Employees/);
});
