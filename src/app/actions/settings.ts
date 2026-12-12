"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getWorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient } from "@/lib/cp-db";
import { featureKeys, featureStates } from "@/lib/features";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const input = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("theme"), theme: z.enum(["system", "light", "dark"]) }),
  z.object({ operation: z.literal("default_store"), storeId: z.number().int().safe().positive().nullable() }),
  z.object({ operation: z.literal("feature"), key: z.enum(featureKeys), state: z.enum(featureStates) }),
  z.object({ operation: z.literal("application"), name: z.string().trim().min(1).max(100),
    version: z.string().trim().min(1).max(50), channel: z.enum(["Development", "Beta", "Stable"]), notes: z.string().max(10000) }),
  z.object({ operation: z.literal("store"), name: z.string().trim().min(1).max(100), number: z.string().max(40),
    address: z.string().max(500), timezone: z.string().min(1).max(100), start: time, end: time }),
]);

export async function settingsAction(value: unknown): Promise<{ error?: string; success?: string }> {
  const parsed = input.safeParse(value);
  if (!parsed.success) return { error: "Enter valid settings." };
  const workspace = await getWorkspaceContext();
  if (!workspace?.current) return { error: "Sign in with an active store membership." };
  const common = { p_actor: workspace.user.id, p_store: workspace.current.store.id };
  const change = parsed.data;
  const db = createCrewPulseClient();
  const result = change.operation === "theme" || change.operation === "default_store"
    ? await db.rpc("cp_v1_preference_checked", { ...common, p_theme: change.operation === "theme" ? change.theme : null,
      p_default: change.operation === "default_store" ? change.storeId : null, p_set_default: change.operation === "default_store" })
    : change.operation === "feature"
      ? await db.rpc("cp_v1_feature_change_checked", { ...common, p_key: change.key, p_state: change.state })
      : change.operation === "application"
        ? await db.rpc("cp_v1_application_change_checked", { ...common, p_name: change.name, p_version: change.version,
          p_channel: change.channel, p_notes: change.notes })
        : await db.rpc("cp_v1_store_change_checked", { ...common, p_name: change.name, p_number: change.number,
          p_address: change.address, p_timezone: change.timezone, p_start: change.start, p_end: change.end });
  if (result.error) {
    console.error("Unable to save settings:", result.error.code);
    return { error: result.error.code === "PGRST202" ? "Apply the V1 settings migration."
      : result.error.message.toLowerCase().includes("invalid") ? "Invalid settings. Check the values and try again."
        : "Unable to save settings. Check your access and try again." };
  }
  revalidatePath("/", "layout");
  return { success: "Settings saved." };
}
