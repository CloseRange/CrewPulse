"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getWorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient } from "@/lib/cp-db";
import { hasPermission } from "@/lib/permissions";
import { isPermissionKey } from "@/lib/permission-keys";

const selectionSchema = z.object({
  roleId: z.number().int().safe().positive(),
  permissionIds: z.array(z.number().int().safe().positive()).max(1000),
});
const roleChangeSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("create"), name: z.string().trim().min(1).max(80), rank: z.number().int().min(0).max(2147483647) }),
  z.object({ operation: z.literal("edit"), roleId: z.number().int().safe().positive(), name: z.string().trim().min(1).max(80), rank: z.number().int().min(0).max(2147483647) }),
  z.object({ operation: z.literal("delete"), roleId: z.number().int().safe().positive() }),
]);

export async function saveRolePermissions(input: unknown): Promise<{ error?: string; success?: string }> {
  const selection = selectionSchema.safeParse(input);
  if (!selection.success || new Set(selection.data.permissionIds).size !== selection.data.permissionIds.length) {
    return { error: "Invalid permission selection." };
  }

  const context = await getWorkspaceContext();
  if (!context?.current || !context.user.is_global_admin || !hasPermission(context.current.permissions, "roles.manage_permissions")) {
    return { error: "You are not authorized to manage global role permissions." };
  }
  const db = createCrewPulseClient();
  if (selection.data.permissionIds.length) {
    const result = await db.from("cp_permission").select("id,key").in("id", selection.data.permissionIds);
    if (result.error) {
      console.error("Unable to validate permissions:", result.error.message);
      return { error: "Permissions could not be validated." };
    }
    const permissions = z.array(z.object({ id: z.number().int().safe().positive(), key: z.string() })).safeParse(result.data);
    if (!permissions.success || permissions.data.length !== selection.data.permissionIds.length ||
      permissions.data.some((permission) => !isPermissionKey(permission.key))) {
      return { error: "The selection contains unknown permissions. Update the permission registry first." };
    }
  }
  const { error } = await db.rpc("cp_replace_role_permissions_checked", {
    p_actor_id: context.user.id,
    p_store_id: context.current.store.id,
    p_role_id: selection.data.roleId,
    p_permission_ids: selection.data.permissionIds,
  });
  if (error) {
    console.error("Unable to update role permissions:", error.message);
    return { error: `Permissions could not be saved: ${error.message}` };
  }
  revalidatePath("/", "layout");
  return { success: "Role permissions saved for all stores." };
}

export async function manageRole(input: unknown): Promise<{ error?: string; success?: string }> {
  const parsed = roleChangeSchema.safeParse(input);
  if (!parsed.success) return { error: "Enter a valid role name and rank." };
  const context = await getWorkspaceContext();
  const permission = `roles.${parsed.data.operation}`;
  if (!context?.current || !context.user.is_global_admin || !hasPermission(context.current.permissions, permission)) {
    return { error: "You are not authorized to manage global roles." };
  }
  const change = parsed.data;
  const { error } = await createCrewPulseClient().rpc("cp_manage_role_checked", {
    p_actor_id: context.user.id,
    p_store_id: context.current.store.id,
    p_operation: change.operation,
    p_role_id: "roleId" in change ? change.roleId : null,
    p_name: "name" in change ? change.name : null,
    p_rank: "rank" in change ? change.rank : null,
  });
  if (error) {
    console.error("Unable to manage role:", error.message);
    return { error: `Role could not be ${change.operation === "delete" ? "deleted" : "saved"}: ${error.message}` };
  }
  revalidatePath("/", "layout");
  return { success: change.operation === "delete" ? "Role deleted." : "Role saved." };
}
