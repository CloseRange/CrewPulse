"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getWorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient } from "@/lib/cp-db";
import { canUseFeature } from "@/lib/feature-access";

const id = z.number().int().safe().positive();
const input = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("save"), requestId: id.nullable(), startDate: z.iso.date(), endDate: z.iso.date() })
    .refine((value) => value.endDate >= value.startDate),
  z.object({ operation: z.literal("delete"), requestId: id }),
  z.object({ operation: z.literal("policy"), noticeDays: z.number().int().min(0).max(365) }),
]);

export async function timeOffAction(value: unknown): Promise<{ error?: string; success?: string }> {
  const parsed = input.safeParse(value);
  if (!parsed.success) return { error: "Enter valid dates or notice days." };
  const workspace = await getWorkspaceContext();
  if (!workspace?.current) return { error: "Sign in with an active store membership." };
  if (!await canUseFeature(workspace, "time_off")) return { error: "Time off is unavailable." };
  const db = createCrewPulseClient();
  const common = { p_actor: workspace.user.id, p_store: workspace.current.store.id };
  const change = parsed.data;
  const result = change.operation === "save"
    ? await db.rpc("cp_time_off_save_checked", { ...common, p_request: change.requestId, p_start: change.startDate, p_end: change.endDate })
    : change.operation === "delete"
      ? await db.rpc("cp_time_off_delete_checked", { ...common, p_request: change.requestId })
      : await db.rpc("cp_time_off_policy_checked", { ...common, p_notice: change.noticeDays });
  if (result.error) {
    console.error("Unable to update time off:", result.error.code);
    return { error: result.error.code === "PGRST202" ? "Time off is not installed. Apply the time-off migration."
      : "Unable to save the change. Check your access and try again." };
  }
  revalidatePath("/time-off");
  revalidatePath("/calendar");
  revalidatePath("/dashboard");
  return { success: "Time off updated." };
}
