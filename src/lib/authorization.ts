import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { AccountStatus } from "@/lib/account-status";
import { createCrewPulseClient, readPages } from "@/lib/cp-db";
import { isPermissionKey, type PermissionKey } from "@/lib/permission-keys";
import { hasPermission, meetsRequirement, subordinateIds, type PermissionRequirement } from "@/lib/permissions";
import { getSession, selectedStoreCookie } from "@/lib/session";
import { getV1Settings } from "@/lib/v1-settings";

const id = z.number().int().safe().positive();
const accountSchema = z.object({
  id, username: z.string().nullable(), first_name: z.string().nullable(),
  last_name: z.string().nullable(), profile_picture: z.number().nullable(),
  status: z.number().nullable(), is_global_admin: z.boolean(),
});
const membershipSchema = z.object({
  user_id: id, store_id: id, role_id: id.nullable(), leader_id: id.nullable(),
  is_primary: z.boolean().nullable(), is_active: z.boolean().nullable(),
});
const storeSchema = z.object({ id, name: z.string().nullable(), number: z.string().nullable() });
const roleSchema = z.object({ id, name: z.string().nullable(), rank: z.number().int().nullable() });
const rolePermissionSchema = z.object({ role_id: id, permission_id: id });
const permissionSchema = z.object({ id, key: z.string() });
const leaderSchema = z.object({ id, first_name: z.string().nullable(), last_name: z.string().nullable() });

export type WorkspaceMembership = {
  store: z.infer<typeof storeSchema>;
  role: z.infer<typeof roleSchema> | null;
  leader: z.infer<typeof leaderSchema> | null;
  isPrimary: boolean;
  permissions: PermissionKey[];
};

export type WorkspaceContext = {
  user: z.infer<typeof accountSchema>;
  memberships: WorkspaceMembership[];
  current: WorkspaceMembership | null;
};

function checked<T>(schema: z.ZodType<T>, data: unknown, error: { message: string } | null, label: string): T {
  if (error) throw new Error(`Unable to load ${label}: ${error.message}`);
  return schema.parse(data);
}

export async function getWorkspaceContext(): Promise<WorkspaceContext | null> {
  const session = await getSession();
  if (!session) return null;
  const db = createCrewPulseClient();
  const userResult = await db.from("cp_user").select("id,username,first_name,last_name,profile_picture,status,is_global_admin").eq("id", session.userId).maybeSingle();
  const user = checked(accountSchema.nullable(), userResult.data, userResult.error, "account");
  if (!user || user.status !== AccountStatus.Active) return null;

  const memberships = await readPages(z.array(membershipSchema), (start, end) => db.from("cp_store_user")
    .select("user_id,store_id,role_id,leader_id,is_primary,is_active").eq("user_id", user.id)
    .eq("is_active", true).order("store_id").range(start, end), "store memberships");
  if (!memberships.length) return { user, memberships: [], current: null };
  const storeIds = memberships.map((member) => member.store_id);
  const roleIds = [...new Set(memberships.flatMap((member) => member.role_id ? [member.role_id] : []))];
  const leaderIds = [...new Set(memberships.flatMap((member) => member.leader_id ? [member.leader_id] : []))];
  const [stores, roles, mappings, permissions, leaders] = await Promise.all([
    readPages(z.array(storeSchema), (start, end) => db.from("cp_store").select("id,name,number").in("id", storeIds).order("id").range(start, end), "stores"),
    roleIds.length ? readPages(z.array(roleSchema), (start, end) => db.from("cp_role").select("id,name,rank").in("id", roleIds).order("id").range(start, end), "roles") : [],
    roleIds.length ? readPages(z.array(rolePermissionSchema), (start, end) => db.from("cp_role_permission").select("role_id,permission_id").in("role_id", roleIds).order("role_id").order("permission_id").range(start, end), "role permissions") : [],
    readPages(z.array(permissionSchema), (start, end) => db.from("cp_permission").select("id,key").order("id").range(start, end), "permissions"),
    leaderIds.length ? readPages(z.array(leaderSchema), (start, end) => db.from("cp_user").select("id,first_name,last_name").in("id", leaderIds).order("id").range(start, end), "leaders") : [],
  ]);
  const keyById = new Map(permissions.map((permission) => [permission.id, permission.key]));
  const available = memberships.map((member): WorkspaceMembership => {
    const store = stores.find((value) => value.id === member.store_id);
    if (!store) throw new Error(`Store ${member.store_id} for an active membership was not found.`);
    const role = roles.find((value) => value.id === member.role_id) ?? null;
    if (member.role_id !== null && !role) throw new Error(`Role ${member.role_id} for an active membership was not found.`);
    const keys = mappings.filter((mapping) => mapping.role_id === member.role_id)
      .map((mapping) => keyById.get(mapping.permission_id))
      .filter((key): key is PermissionKey => typeof key === "string" && isPermissionKey(key));
    return { store, role, leader: leaders.find((value) => value.id === member.leader_id) ?? null, isPrimary: member.is_primary === true, permissions: keys };
  });
  const requestedStore = (await cookies()).get(selectedStoreCookie)?.value;
  const selected = available.find((member) => String(member.store.id) === requestedStore);
  const fallback = available.find((member) => member.isPrimary) ?? available[0];
  const preferred = selected ? null : (await getV1Settings(user.id, fallback.store.id)).preferences.defaultStoreId;
  const current = selected ?? available.find((member) => member.store.id === preferred) ?? fallback;
  return { user, memberships: available, current };
}

export async function requireWorkspace(): Promise<WorkspaceContext> {
  const context = await getWorkspaceContext();
  if (!context) redirect("/login");
  return context;
}

export async function requirePermission(requirement: PermissionRequirement): Promise<WorkspaceContext> {
  const context = await requireWorkspace();
  if (!context.current || !meetsRequirement(context.current.permissions, requirement)) redirect("/access-denied");
  return context;
}

export async function canAccessStore(userId: number, storeId: number): Promise<boolean> {
  const context = await getWorkspaceContext();
  return context?.user.id === userId && context.memberships.some((member) => member.store.id === storeId) || false;
}

export async function getUserPermissions(userId: number, storeId: number): Promise<PermissionKey[]> {
  const context = await getWorkspaceContext();
  if (!context || context.user.id !== userId) return [];
  return context.memberships.find((member) => member.store.id === storeId)?.permissions ?? [];
}

async function getSubordinates(userId: number, storeId: number, directOnly: boolean): Promise<number[]> {
  if (!await canAccessStore(userId, storeId)) return [];
  const db = createCrewPulseClient();
  const rows = await readPages(z.array(membershipSchema), (start, end) => db.from("cp_store_user")
    .select("user_id,store_id,role_id,leader_id,is_primary,is_active").eq("store_id", storeId)
    .eq("is_active", true).order("user_id").range(start, end), "reporting relationships");
  return subordinateIds(rows.map((row) => ({ userId: row.user_id, leaderId: row.leader_id })), userId, directOnly);
}

export function getDirectSubordinates(userId: number, storeId: number) {
  return getSubordinates(userId, storeId, true);
}

export function getAllSubordinates(userId: number, storeId: number) {
  return getSubordinates(userId, storeId, false);
}

export type EmployeeManagementPermission =
  | "employees.edit" | "employees.change_username" | "employees.reset_pin"
  | "employees.deactivate" | "employees.reactivate" | "employees.assign_role"
  | "employees.assign_leader";

export async function canManageEmployee(
  actorId: number, targetId: number, storeId: number, permission: EmployeeManagementPermission,
): Promise<boolean> {
  const context = await getWorkspaceContext();
  if (!context || context.user.id !== actorId || context.current?.store.id !== storeId || actorId === targetId ||
    !hasPermission(context.current.permissions, permission)) return false;
  const db = createCrewPulseClient();
  const targetResult = await db.from("cp_store_user").select("user_id,store_id,role_id,leader_id,is_primary,is_active").eq("store_id", storeId).eq("user_id", targetId).eq("is_active", true).maybeSingle();
  const target = checked(membershipSchema.nullable(), targetResult.data, targetResult.error, "target membership");
  if (!target?.role_id || context.current.role?.rank == null) return false;
  const [roleResult, userResult] = await Promise.all([
    db.from("cp_role").select("id,name,rank").eq("id", target.role_id).maybeSingle(),
    db.from("cp_user").select("status").eq("id", targetId).maybeSingle(),
  ]);
  const targetRole = checked(roleSchema.nullable(), roleResult.data, roleResult.error, "target role");
  const targetUser = checked(z.object({ status: z.number().nullable() }).nullable(), userResult.data, userResult.error, "target account");
  if (!targetRole || targetRole.rank == null || targetRole.rank >= context.current.role.rank || !targetUser) return false;
  return context.current.permissions.includes("employees.manage_all") || (await getAllSubordinates(actorId, storeId)).includes(targetId);
}
