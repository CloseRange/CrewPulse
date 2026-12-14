"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getWorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient } from "@/lib/cp-db";
import { canUseFeature } from "@/lib/feature-access";

const id = z.number().int().safe().positive();
const inputSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("create"), name: z.string().trim().min(1).max(100),
    number: z.string().trim().max(40), address: z.string().trim().max(500) }),
  z.object({ operation: z.literal("transfer"), sourceId: id, targetId: id, destinationId: id, roleId: id }),
]);

export async function manageStore(input: unknown): Promise<{ error?: string; success?: string }> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { error: "Enter valid store details and selections." };
  const workspace = await getWorkspaceContext();
  if (!workspace?.current) return { error: "An active store membership is required." };
  const change = parsed.data;
  if (change.operation === "transfer" && change.sourceId !== workspace.current.store.id)
    return { error: "Your selected store changed. Reload the employee profile before transferring." };
  if (change.operation === "create" && !workspace.user.is_global_admin) return { error: "Store creation is not authorized." };
  if (change.operation === "transfer" && (!workspace.current.permissions.includes("stores.manage_memberships") ||
    !await canUseFeature(workspace, "employees"))) return { error: "Employee transfer is not authorized." };
  const db = createCrewPulseClient();
  const result = change.operation === "create"
    ? await db.rpc("cp_create_store_checked", { p_actor: workspace.user.id, p_store: workspace.current.store.id,
      p_name: change.name, p_number: change.number, p_address: change.address })
    : await db.rpc("cp_transfer_employee_checked", { p_actor: workspace.user.id, p_source: workspace.current.store.id,
      p_target: change.targetId, p_destination: change.destinationId, p_role: change.roleId });
  if (result.error) {
    console.error("Store operation failed:", result.error.message);
    if (result.error.code === "PGRST202") return { error: "Apply the store creation and transfer migration." };
    const expected = ["not authorized", "management scope", "already in use", "destination store",
      "Only active employees", "Cannot assign this role", "Reassign", "Resolve existing", "last permission administrator"];
    return { error: expected.some((text) => result.error.message.includes(text)) ? result.error.message : "The store change could not be saved." };
  }
  revalidatePath("/", "layout");
  return { success: change.operation === "create" ? "Store created. You can now select it in the store switcher." : "Employee transferred." };
}
