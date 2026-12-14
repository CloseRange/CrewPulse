"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getWorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient } from "@/lib/cp-db";

const id = z.number().int().safe().positive();
const input = z.object({ storeId: id, userId: id, password: z.string().max(200) });

export async function saveTrainingLogin(value: unknown): Promise<{ error?: string; success?: string }> {
  const parsed = input.safeParse(value);
  if (!parsed.success) return { error: "Enter a training password of at most 200 characters." };
  const workspace = await getWorkspaceContext();
  if (!workspace?.current || workspace.current.store.id !== parsed.data.storeId)
    return { error: "Your selected store changed. Reload this page and try again." };
  const result = await createCrewPulseClient().rpc("cp_training_login_save_checked", {
    p_actor: workspace.user.id, p_store: workspace.current.store.id,
    p_user: parsed.data.userId, p_password: parsed.data.password,
  });
  if (result.error) {
    console.error("Unable to save training login:", result.error.code);
    return { error: result.error.code === "PGRST202" ? "Apply the training logins migration."
      : result.error.message.includes("active shared store membership") ? "Both employees must be active in the selected store."
        : "Unable to save the training login." };
  }
  revalidatePath("/settings/training-logins");
  return { success: "Training password saved." };
}
