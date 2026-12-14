"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getWorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient } from "@/lib/cp-db";

const change = z.object({
  id: z.number().int().safe().positive(),
  action: z.enum(["seen", "status", "public", "private", "priority", "version", "related", "duplicate"]),
  value: z.string().max(5000), extra: z.string().max(5000),
});

export async function supportAction(input: unknown) {
  const parsed = change.safeParse(input);
  if (!parsed.success) return { error: "Enter valid support details." };
  const workspace = await getWorkspaceContext();
  if (!workspace?.current) return { error: "Sign in with an active store membership." };
  const { error } = await createCrewPulseClient().rpc("cp_support_change_checked", {
    p_actor: workspace.user.id, p_store: workspace.current.store.id, p_id: parsed.data.id,
    p_action: parsed.data.action, p_value: parsed.data.value, p_extra: parsed.data.extra,
  });
  if (error) {
    console.error("Unable to update support submission:", error.code);
    return { error: "Unable to update the submission. Check your access and the entered details." };
  }
  revalidatePath("/support");
  revalidatePath("/settings/support");
  return { success: true };
}
