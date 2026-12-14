import "server-only";

import { z } from "zod";
import { createCrewPulseClient, readPages } from "@/lib/cp-db";

const id = z.number().int().safe().positive();
const rolesSchema = z.array(z.object({ id, name: z.string().nullable(), rank: z.number().int().nullable() }));
const permissionsSchema = z.array(z.object({ id, key: z.string(), name: z.string(), description: z.string().nullable(), category: z.string() }));
const mappingsSchema = z.array(z.object({ role_id: id, permission_id: id }));
const membershipsSchema = z.array(z.object({ role_id: id.nullable(), user_id: id }));

export async function getPermissionCatalog() {
  const db = createCrewPulseClient();
  const [roles, permissions, mappings] = await Promise.all([
    readPages(rolesSchema, (start, end) => db.from("cp_role").select("id,name,rank").order("rank").order("id").range(start, end), "roles"),
    readPages(permissionsSchema, (start, end) => db.from("cp_permission").select("id,key,name,description,category").order("category").order("name").order("id").range(start, end), "permissions"),
    readPages(mappingsSchema, (start, end) => db.from("cp_role_permission").select("role_id,permission_id").order("role_id").order("permission_id").range(start, end), "role permissions"),
  ]);
  return {
    permissions,
    roles: roles.map((role) => ({
      ...role,
      permissionIds: mappings.filter((mapping) => mapping.role_id === role.id).map((mapping) => mapping.permission_id),
    })),
  };
}

export async function getRoleCatalog() {
  const db = createCrewPulseClient();
  const [catalog, memberships] = await Promise.all([
    getPermissionCatalog(),
    readPages(membershipsSchema, (start, end) => db.from("cp_store_user").select("role_id,user_id").order("user_id").order("store_id").range(start, end), "role membership counts"),
  ]);
  return {
    ...catalog,
    roles: catalog.roles.map((role) => ({
      ...role,
      employeeCount: new Set(memberships.filter((member) => member.role_id === role.id).map((member) => member.user_id)).size,
    })),
  };
}

export type PermissionCatalog = Awaited<ReturnType<typeof getPermissionCatalog>>;
export type RoleCatalog = Awaited<ReturnType<typeof getRoleCatalog>>;

export function getAssignableRoles(catalog: PermissionCatalog, actorRoleId: number) {
  const actor = catalog.roles.find((role) => role.id === actorRoleId);
  if (!actor) throw new Error("The current store role was not found in the role catalog.");
  if (actor.rank === null) return [];
  const actorRank = actor.rank;
  const grants = new Set(actor.permissionIds);
  return catalog.roles.filter((role) => role.rank !== null && role.rank < actorRank &&
    role.permissionIds.every((permissionId) => grants.has(permissionId)))
    .map((role) => ({ id: role.id, name: role.name ?? "Unnamed role" }));
}
