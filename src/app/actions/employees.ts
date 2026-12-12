"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getWorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient } from "@/lib/cp-db";
import { canUseFeature } from "@/lib/feature-access";

const id = z.number().int().safe().positive();
const name = z.string().trim().min(1).max(100);
const username = z.string().trim().min(1).max(200);
const pin = z.string().min(1).max(200);
const hireDate = z.union([z.iso.date(), z.literal("")]);
const target = { targetId: id };
const inputSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("create"), firstName: name, lastName: name, username, pin, hireDate, roleId: id, leaderId: id.nullable() }),
  z.object({ operation: z.literal("edit"), ...target, firstName: name, lastName: name, hireDate }),
  z.object({ operation: z.literal("username"), ...target, username }),
  z.object({ operation: z.literal("pin"), ...target, pin }),
  z.object({ operation: z.literal("role"), ...target, roleId: id }),
  z.object({ operation: z.literal("bulk_role"), targetIds: z.array(id).min(1).max(100).refine((ids) => new Set(ids).size === ids.length), roleId: id }),
  z.object({ operation: z.literal("leader"), ...target, leaderId: id.nullable() }),
  z.object({ operation: z.literal("bulk_leader"), targetIds: z.array(id).min(1).max(100).refine((ids) => new Set(ids).size === ids.length), leaderId: id.nullable() }),
  ...(["deactivate_membership", "reactivate_membership", "deactivate_account", "reactivate_account"] as const)
    .map((operation) => z.object({ operation: z.literal(operation), ...target })),
]);

export async function manageEmployee(input: unknown): Promise<{ error?: string; success?: string; employeeId?: number }> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { error: "Enter valid employee details and selections." };
  const context = await getWorkspaceContext();
  if (!context?.current) return { error: "You must have an active store membership." };
  if (!await canUseFeature(context, "employees")) return { error: "Employees are unavailable." };
  const change = parsed.data;
  const isRoleChange = change.operation === "role" || change.operation === "bulk_role";
  const data = {
    ...("firstName" in change ? { first_name: change.firstName, last_name: change.lastName, hire_date: change.hireDate } : {}),
    ...("username" in change ? { username: change.username } : {}),
    ...("pin" in change ? { pin: change.pin } : {}),
    ...("roleId" in change ? { role_id: change.roleId } : {}),
    ...("leaderId" in change ? { leader_id: change.leaderId } : {}),
    ...("targetIds" in change ? { target_ids: change.targetIds } : {}),
  };
  const { data: result, error } = await createCrewPulseClient().rpc(isRoleChange ? "cp_manage_employee_role_checked" : "cp_manage_employee_checked", {
    p_actor_id: context.user.id,
    p_store_id: context.current.store.id,
    p_operation: change.operation,
    p_target_id: "targetId" in change ? change.targetId : null,
    p_data: data,
  });
  if (error) {
    console.error("Unable to manage employee:", error.message);
    if (error.code === "PGRST202") {
      return { error: isRoleChange
        ? "Employee role changes are not installed. Apply the employee role assignment and role RPC migrations."
        : "Employee management is not installed. Apply the employee management migration." };
    }
    const expected = [
      "not authorized", "management scope", "primary store", "Cannot assign", "not in use",
      "already in use", "active member", "report within your scope", "Circular reporting",
      "report to themselves", "Reassign active", "Only active accounts", "Only inactive accounts",
      "last permission administrator", "Assign an active leader", "Role change would invalidate an existing reporting relationship",
      "Reassign or deactivate active teams before deactivating their leader",
    ];
    return { error: expected.some((message) => error.message.includes(message)) ? error.message : "The employee change could not be saved." };
  }
  const changesAvailability = ["deactivate_membership", "reactivate_membership", "deactivate_account", "reactivate_account"].includes(change.operation);
  revalidatePath(isRoleChange || changesAvailability ? "/" : "/employees", "layout");
  return { success: "Employee change saved.", employeeId: typeof result === "number" ? result : undefined };
}
