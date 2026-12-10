import "server-only";

import { z } from "zod";
import type { WorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient, readPages } from "@/lib/cp-db";
import { getPermissionCatalog } from "@/lib/role-management";
import { hasPermission, subordinateIds } from "@/lib/permissions";

const id = z.number().int().safe().positive();
const membershipSchema = z.object({
  user_id: id, store_id: id, role_id: id.nullable(), leader_id: id.nullable(),
  is_active: z.boolean().nullable(), is_primary: z.boolean().nullable(), applause_points: z.number().nullable(),
});
const userSchema = z.object({
  id, username: z.string().nullable(), first_name: z.string().nullable(), last_name: z.string().nullable(),
  status: z.number().nullable(), hire_date: z.string().nullable(), crew_credits: z.number().nullable(),
});
const roleSchema = z.object({ id, name: z.string().nullable(), rank: z.number().int().nullable() });

export async function getEmployeeDirectory(workspace: WorkspaceContext) {
  const current = workspace.current;
  if (!current) throw new Error("An active store is required.");
  const db = createCrewPulseClient();
  const memberships = await readPages(z.array(membershipSchema), (start, end) => db.from("cp_store_user")
    .select("user_id,store_id,role_id,leader_id,is_active,is_primary,applause_points")
    .eq("store_id", current.store.id).order("user_id").range(start, end), "store employees");
  const users: z.infer<typeof userSchema>[] = [];
  for (let offset = 0; offset < memberships.length; offset += 500) {
    const ids = memberships.slice(offset, offset + 500).map((member) => member.user_id);
    users.push(...await readPages(z.array(userSchema), (start, end) => db.from("cp_user")
      .select("id,username,first_name,last_name,status,hire_date,crew_credits").in("id", ids)
      .order("id").range(start, end), "employee accounts"));
  }
  const roleIds = [...new Set(memberships.flatMap((member) => member.role_id ? [member.role_id] : []))];
  const roles = roleIds.length ? await readPages(z.array(roleSchema), (start, end) => db.from("cp_role")
    .select("id,name,rank").in("id", roleIds).order("id").range(start, end), "employee roles") : [];
  const activeRelationships = memberships.filter((member) => member.is_active === true &&
    users.some((user) => user.id === member.user_id && user.status === 1))
    .map((member) => ({ userId: member.user_id, leaderId: member.leader_id }));
  const reports = new Set(subordinateIds(activeRelationships, workspace.user.id));
  const hasViewAll = hasPermission(current.permissions, "employees.view_all");
  const hasManageAll = hasPermission(current.permissions, "employees.manage_all");
  const employees = memberships.flatMap((member) => {
    const user = users.find((item) => item.id === member.user_id);
    if (!user) throw new Error(`Employee ${member.user_id} for a store membership was not found.`);
    const role = roles.find((item) => item.id === member.role_id) ?? null;
    if (member.role_id !== null && !role) throw new Error(`Role ${member.role_id} for an employee was not found.`);
    const inTree = reports.has(member.user_id) || ((member.is_active !== true || user.status !== 1) &&
      member.leader_id !== null && (member.leader_id === workspace.user.id || reports.has(member.leader_id)));
    const canViewManagement = member.user_id === workspace.user.id || inTree || hasViewAll;
    if (!canViewManagement && (member.is_active !== true || user.status !== 1)) return [];
    const canManage = member.user_id !== workspace.user.id && current.role?.rank != null &&
      role?.rank != null && role.rank < current.role.rank && (inTree || hasManageAll);
    const leader = users.find((item) => item.id === member.leader_id);
    return [{
      id: user.id,
      name: [user.first_name, user.last_name].filter(Boolean).join(" ") || "Crew member",
      firstName: canViewManagement ? user.first_name : null,
      lastName: canViewManagement ? user.last_name : null,
      username: canViewManagement ? user.username : null,
      status: canViewManagement ? user.status : null,
      hireDate: canViewManagement ? user.hire_date : null,
      crewCredits: canViewManagement ? user.crew_credits : null,
      applausePoints: canViewManagement ? member.applause_points : null,
      roleId: role?.id ?? null, roleName: role?.name ?? "No role",
      roleRank: role?.rank ?? null,
      leaderId: member.leader_id,
      leaderName: leader ? [leader.first_name, leader.last_name].filter(Boolean).join(" ") || "Crew member" : null,
      membershipActive: member.is_active === true,
      isActive: member.is_active === true && user.status === 1,
      primary: canViewManagement || canManage ? member.is_primary === true : false,
      canViewManagement, canManage,
    }];
  }).sort((a, b) => a.name.localeCompare(b.name));

  const mayAssign = hasPermission(current.permissions, "employees.assign_role");
  const catalog = mayAssign ? await getPermissionCatalog() : null;
  const assignableRoles = catalog?.roles.filter((role) => role.rank != null && current.role?.rank != null &&
    role.rank < current.role.rank && role.permissionIds.every((permissionId) => {
      const permission = catalog.permissions.find((item) => item.id === permissionId);
      return permission && hasPermission(current.permissions, permission.key);
    })).map((role) => ({ id: role.id, name: role.name ?? "Unnamed role" })) ?? [];
  return { employees, assignableRoles };
}

export type EmployeeDirectory = Awaited<ReturnType<typeof getEmployeeDirectory>>;
export type Employee = EmployeeDirectory["employees"][number];

export async function getEmployeeMemberships(workspace: WorkspaceContext, employee: Employee, currentDirectory?: EmployeeDirectory) {
  const authorizedStores = workspace.memberships.filter((membership) =>
    hasPermission(membership.permissions, "employees.view") || employee.id === workspace.user.id);
  if (!authorizedStores.length) return [];
  const db = createCrewPulseClient();
  const memberships = await readPages(z.array(z.object({
    user_id: id, store_id: id, is_active: z.boolean().nullable(),
  })), (start, end) => db.from("cp_store_user").select("user_id,store_id,is_active")
    .eq("user_id", employee.id).in("store_id", authorizedStores.map((membership) => membership.store.id))
    .order("store_id").range(start, end), "employee store memberships");
  const visible = await Promise.all(memberships.map(async (member) => {
    const store = authorizedStores.find((item) => item.store.id === member.store_id);
    if (!store) throw new Error(`Store ${member.store_id} for an authorized membership was not found.`);
    const directory = member.store_id === workspace.current?.store.id && currentDirectory
      ? currentDirectory : await getEmployeeDirectory({ ...workspace, current: store });
    const person = directory.employees.find((item) => item.id === employee.id);
    if (!person) return null;
    return {
      id: store.store.id, name: store.store.name ?? "Store", number: store.store.number,
      active: member.is_active === true, primary: person.canViewManagement ? person.primary : null,
      roleName: person.roleName, leaderName: person.leaderName,
      applausePoints: person.canViewManagement ? person.applausePoints : null,
    };
  }));
  return visible.filter((member): member is NonNullable<typeof member> => member !== null);
}

export type EmployeeMembership = Awaited<ReturnType<typeof getEmployeeMemberships>>[number];
