"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getWorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient } from "@/lib/cp-db";
import { canUseFeature } from "@/lib/feature-access";

const id = z.number().int().safe().positive();
const ids = z.array(id).min(1).max(100).refine((items) => new Set(items).size === items.length);
const exclusions = z.array(id).max(10000).refine((items) => new Set(items).size === items.length);
const previewSchema = z.array(z.object({ user_id: id, leader_id: id.nullable(), depth: z.number().int().nonnegative(),
  name: z.string(), role_name: z.string(), excluded: z.boolean(), conflict: z.string().nullable() }));
const input = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("cascade_preview"), exclusions }),
  z.object({ operation: z.literal("create"), name: z.string().trim().min(1).max(100),
    instructions: z.string().trim().max(10000), label: z.string().trim().max(100), url: z.string().trim().max(2000) }),
  z.object({ operation: z.literal("update"), trainingId: id, name: z.string().trim().min(1).max(100),
    instructions: z.string().trim().max(10000), active: z.boolean(),
    materials: z.array(z.object({ label: z.string().trim().min(1).max(100), url: z.string().trim().max(2000) })).max(50) }),
  z.object({ operation: z.literal("group_save"), groupId: id.nullable(), name: z.string().trim().min(1).max(100),
    description: z.string().trim().max(2000), icon: z.string().min(1).max(80), color: z.string().regex(/^#[0-9a-f]{6}$/i),
    trainingIds: z.array(id).max(500).refine((items) => new Set(items).size === items.length), active: z.boolean() }),
  z.object({ operation: z.literal("group_assign"), groupId: id, userId: id, trainerId: id,
    days: z.number().int().min(1).max(365), retrain: z.boolean() }),
  z.object({ operation: z.literal("cascade_launch"), trainingId: id, days: z.number().int().min(1).max(365), exclusions,
    preview: z.array(z.number().int().safe().nonnegative()).max(40000) }),
  z.object({ operation: z.enum(["ready", "conduct", "confirm", "dispute", "reopen", "exempt", "cancel"]), ids }),
  z.object({ operation: z.literal("reassign"), ids: ids.length(1), trainerId: id }),
  z.object({ operation: z.literal("trainer_reopen"), ids: ids.length(1) }),
]);

export async function trainingAction(value: unknown): Promise<{
  error?: string; success?: string; preview?: z.infer<typeof previewSchema>;
}> {
  const parsed = input.safeParse(value);
  if (!parsed.success) return { error: "Enter valid training details and selections." };
  const context = await getWorkspaceContext();
  if (!context?.current) return { error: "Sign in with an active store membership." };
  if (!await canUseFeature(context, "training")) return { error: "Training is unavailable." };
  const change = parsed.data;
  const db = createCrewPulseClient();
  const common = { p_actor: context.user.id, p_store: context.current.store.id };
  const result = change.operation === "cascade_preview"
    ? await db.rpc("cp_training_cascade_plan", { ...common, p_exclusions: change.exclusions })
    : change.operation === "create"
      ? await db.rpc("cp_training_create_checked", { ...common, p_name: change.name, p_instructions: change.instructions, p_label: change.label, p_url: change.url })
      : change.operation === "update"
        ? await db.rpc("cp_training_update_checked", { ...common, p_training: change.trainingId, p_name: change.name,
          p_instructions: change.instructions, p_materials: change.materials, p_active: change.active })
      : change.operation === "group_save"
        ? await db.rpc("cp_training_group_save_checked", { ...common, p_group: change.groupId, p_name: change.name,
          p_description: change.description, p_icon: change.icon, p_color: change.color, p_items: change.trainingIds, p_active: change.active })
      : change.operation === "group_assign"
        ? await db.rpc("cp_training_group_assign_checked", { ...common, p_group: change.groupId, p_user: change.userId,
          p_trainer: change.trainerId, p_days: change.days, p_retrain: change.retrain })
      : change.operation === "cascade_launch"
        ? await db.rpc("cp_training_cascade_launch_checked", { ...common, p_training: change.trainingId, p_days: change.days, p_exclusions: change.exclusions, p_preview: change.preview })
        : change.operation === "trainer_reopen"
          ? await db.rpc("cp_training_trainer_reopen_checked", { ...common, p_assignment: change.ids[0] })
        : await db.rpc("cp_training_change_checked", { ...common, p_operation: change.operation, p_ids: change.ids,
          p_trainer: change.operation === "reassign" ? change.trainerId : null });
  if (result.error) {
    console.error("Unable to change training:", result.error.code);
    if (result.error.code === "PGRST202") return { error: change.operation === "trainer_reopen"
      ? "Trainer dispute reopening is not installed. Apply the training dispute migration."
      : change.operation === "cascade_preview" || change.operation === "cascade_launch"
        ? "Automatic cascades are not installed. Apply the cascade migration."
        : change.operation === "update" || change.operation === "group_save" || change.operation === "group_assign"
          ? "Training Groups are not installed. Apply the Training Groups migration."
        : "Training is not installed. Apply the training migration." };
    const expected = ["not authorized", "active store membership", "reporting scope", "distinct reporting targets",
      "preview the rollout again", "valid training", "material link", "status changed",
      "management scope or rank", "replacement trainer", "not found in the selected store", "valid distinct assignments", "not assigned to you",
      "reporting path conflicts", "Include at least one", "distinct exclusions", "active training group",
      "qualified manager", "completed every required", "group is empty", "inactive training",
      "valid group details", "valid training details", "not found in the selected store"];
    return { error: expected.some((part) => result.error.message.includes(part)) ? result.error.message : "The training change could not be saved." };
  }
  if (change.operation === "cascade_preview") return { preview: previewSchema.parse(result.data) };
  revalidatePath("/training", "page");
  revalidatePath("/dashboard", "page");
  if (change.operation === "group_assign") revalidatePath(`/employees/${change.userId}`, "page");
  return { success: "Training change saved." };
}
