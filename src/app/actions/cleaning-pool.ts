"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getWorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient } from "@/lib/cp-db";
import { checklistStepSchema } from "@/lib/checklist-response";
import { canUseFeature } from "@/lib/feature-access";

const id = z.number().int().safe().positive();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable();
const input = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("save"), taskId: id.nullable(), name: z.string().trim().min(1).max(100),
    instructions: z.string().max(10000), area: z.string().trim().min(1).max(100), minutes: z.number().int().min(1).max(1440),
    requiresPhoto: z.boolean(), applause: z.number().int().min(0).max(100000), credits: z.number().int().min(0).max(100000),
    approval: z.boolean(), cooldown: z.number().int().min(0).max(3650), active: z.boolean(), steps: z.array(checklistStepSchema).max(50) }),
  z.object({ operation: z.literal("settings"), enabled: z.boolean(), tasksPerTeam: z.number().int().min(0).max(100),
    availableTime: time, deadlineTime: time, defaultApplause: z.number().int().min(0).max(100000),
    defaultCooldown: z.number().int().min(0).max(3650) }),
  z.object({ operation: z.literal("generate") }),
  z.object({ operation: z.literal("assign"), teamId: id, taskId: id }),
  z.object({ operation: z.literal("replace"), assignmentId: id, taskId: id }),
]);

export async function cleaningPoolAction(value: unknown): Promise<{ error?: string; success?: string }> {
  const parsed = input.safeParse(value);
  if (!parsed.success) return { error: "Enter valid cleaning task details." };
  const workspace = await getWorkspaceContext();
  if (!workspace?.current) return { error: "Sign in with an active store membership." };
  if (!await canUseFeature(workspace, "tasks")) return { error: "Tasks are unavailable." };
  const change = parsed.data;
  const common = { p_actor: workspace.user.id, p_store: workspace.current.store.id };
  const db = createCrewPulseClient();
  if (change.operation === "save" && change.steps.some((step) => step.responseType !== "checkbox" ||
    step.explanationCondition !== "never" || !["never", "always"].includes(step.photoCondition))) {
    const probe = await db.from("cp_task_checklist_requirement").select("response_type").eq("store_id", common.p_store).range(0, 0);
    if (probe.error) {
      console.error("Unable to check inspection checklist support:", probe.error.code);
      return { error: ["42703", "PGRST204"].includes(probe.error.code)
        ? "Inspection checklists require the inspection database migration."
        : "Unable to verify inspection checklist support. Try again." };
    }
  }
  const result = change.operation === "save" ? await db.rpc("cp_cleaning_pool_save_checked", {
    ...common, p_task: change.taskId, p_name: change.name, p_instructions: change.instructions, p_area: change.area,
    p_estimated_minutes: change.minutes, p_requires_photo: change.requiresPhoto, p_applause: change.applause,
    p_credits: change.credits, p_approval_required: change.approval, p_cooldown: change.cooldown,
    p_active: change.active, p_steps: change.steps,
  }) : change.operation === "settings" ? await db.rpc("cp_cleaning_configure_checked", {
    ...common, p_enabled: change.enabled, p_tasks_per_team: change.tasksPerTeam, p_available_time: change.availableTime,
    p_deadline_time: change.deadlineTime, p_default_applause: change.defaultApplause, p_default_cooldown: change.defaultCooldown,
  }) : change.operation === "generate" ? await db.rpc("cp_cleaning_generate_checked", common)
    : change.operation === "assign" ? await db.rpc("cp_cleaning_assign_checked",
      { ...common, p_team: change.teamId, p_task: change.taskId })
    : await db.rpc("cp_cleaning_replace_checked",
      { ...common, p_assignment: change.assignmentId, p_task: change.taskId });
  if (result.error) {
    console.error("Unable to change cleaning pool:", result.error.code);
    if (result.error.code === "PGRST202") return { error: "The cleaning pool database migrations are not installed." };
    const expected = ["not authorized", "not currently eligible", "valid", "active team", "window", "not found", "unstarted", "configure", "scheduler"];
    return { error: expected.some((part) => result.error.message.toLowerCase().includes(part))
      ? result.error.message : "The cleaning pool change could not be saved." };
  }
  revalidatePath("/", "layout");
  return { success: change.operation === "generate" ? `${z.number().int().nonnegative().parse(result.data)} cleaning assignments generated.` : "Cleaning pool updated." };
}
