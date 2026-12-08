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
  if (request === "@/app/actions/workspace") return { selectStore() {} };
  if (request === "@/app/actions/roles") return { manageRole() {}, saveRolePermissions() {} };
  if (request === "@/app/actions/employees") return { manageEmployee() {} };
  if (request === "@/app/actions/teams") return { manageTeam() {} };
  if (request.endsWith(".css")) return {};
  if (request === "@/components/theme-toggle") return { ThemeToggle: () => null };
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

const workspace = {
  user: { id: 1, first_name: "Test", last_name: "Manager", username: "manager", is_global_admin: true },
  current: { store: { id: 11, name: "Test store" }, role: { id: 21, name: "Manager", rank: 30 }, permissions: ["employees.view", "roles.create"] },
  memberships: [],
};
workspace.memberships = [workspace.current];
const catalog = { permissions: [], roles: [{ id: 23, name: "Crew", rank: 0, permissionIds: [], employeeCount: 0 }] };

function render(displayPermissions, previewRoleId = null) {
  const context = {
    workspace, displayPermissions, previewRoleId, debugCatalog: previewRoleId === null ? null : catalog,
    setPreviewRoleId() {}, switchStore() {}, loading: false, error: null,
  };
  return renderToStaticMarkup(React.createElement(PermissionContext.Provider, { value: context },
    React.createElement(AppShell, null,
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
    leaderId: 1, leaderName: "Manager", membershipActive: true, canViewManagement: true, canManage: true, status: 1, primary: true };
  const directory = { employees: [employee, { ...employee, id: 3, name: "Pat Crew", roleId: 3, roleName: "Team Member", roleRank: 0,
    membershipActive: false, status: 1 }], assignableRoles: [{ id: 3, name: "Team Member" }] };
  const context = { workspace: employeeWorkspace, displayPermissions: permissions };
  const html = renderToStaticMarkup(React.createElement(PermissionContext.Provider, { value: context },
    React.createElement(EmployeeDirectoryView, { directory, workspace: employeeWorkspace })));
  assert.match(html, /Total employees<\/span><strong>2<\/strong>/);
  assert.match(html, /Management<\/span><strong>1<\/strong>/);
  assert.match(html, /Crew members<\/span><strong>1<\/strong>/);
  assert.match(html, /Inactive at store/);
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
  assert.doesNotMatch(renderTeams(teamWorkspace, ["teams.view"]), /Create team<\/button>/);
  assert.doesNotMatch(renderTeams({ ...teamWorkspace, current: { ...teamWorkspace.current, permissions: ["teams.view"] } }, permissions),
    /Create team<\/button>/);
});

test("team icon catalog includes every supplied SVG", () => {
  const icons = fs.readdirSync(path.join(root, "..", "icons")).filter((name) => name.endsWith(".svg"));
  for (const icon of icons) assert.ok(Object.hasOwn(teamIcons, icon.slice(0, -4)), `${icon} is missing`);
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
