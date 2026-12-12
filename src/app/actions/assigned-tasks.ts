"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getWorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient } from "@/lib/cp-db";
import { checklistStepSchema } from "@/lib/checklist-response";
import { canUseFeature } from "@/lib/feature-access";

const id = z.number().int().safe().positive();
const ids = z.array(id).max(500).refine((values) => new Set(values).size === values.length);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const schedule = z.object({
  businessDate: z.iso.date(), dueDate: z.iso.date(),
  startMode: z.enum(["immediate", "business", "specific"]), openTime: time.nullable(),
  endMode: z.enum(["business", "specific"]), endTime: time.nullable(),
}).refine((value) => value.dueDate >= value.businessDate &&
  (value.startMode === "specific") === (value.openTime !== null) &&
  (value.endMode === "specific") === (value.endTime !== null));
const checklist = z.array(checklistStepSchema).max(50);
const recurrence = z.object({
  unit: z.enum(["hour", "day", "week", "month"]), interval: z.number().int().min(1).max(365),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7).refine((values) => new Set(values).size === values.length),
  until: z.iso.date().nullable(), allowance: z.number().int().min(1).max(21900).nullable(),
}).refine((value) => (value.unit === "week" ? value.weekdays.length > 0 : value.weekdays.length === 0) &&
  (value.unit === "hour" ? value.allowance !== null && value.allowance <= value.interval * 60 : value.allowance === null));
const input = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("create"), name: z.string().trim().min(1).max(100),
    description: z.string().max(10000), priority: z.number().int().min(0).max(3),
    businessDate: z.iso.date(), dueDate: z.iso.date(), startMode: z.enum(["immediate", "business", "specific"]),
    openTime: time.nullable(), endMode: z.enum(["business", "specific"]), endTime: time.nullable(),
    people: ids, teams: ids, storeWide: z.boolean().default(false), sharedStore: z.boolean().default(false),
    teamMode: z.union([z.literal(0), z.literal(1)]), approvalRequired: z.boolean(), requiresPhoto: z.boolean(),
    applause: z.number().int().min(0).max(100000), credits: z.number().int().min(0).max(100000),
    steps: checklist, excludedRoles: ids.default([]), recurrence: recurrence.nullable().default(null) }),
  z.object({ operation: z.literal("start"), assignmentId: id }),
  z.object({ operation: z.literal("cancel_task"), instanceId: id }),
  z.object({ operation: z.literal("edit"), instanceId: id, name: z.string().trim().min(1).max(100),
    description: z.string().max(10000), priority: z.number().int().min(0).max(3) }),
  z.object({ operation: z.literal("review"), submissionId: id, approve: z.boolean(), feedback: z.string().max(10000),
    returnedStepIds: ids.optional() }),
  z.object({ operation: z.literal("exempt_member"), assignmentId: id, targetId: id }),
  z.object({ operation: z.literal("edit_schedule"), scheduleId: id,
    businessDate: z.iso.date(), dueDate: z.iso.date(), startMode: z.enum(["business", "specific"]),
    openTime: time.nullable(), endMode: z.enum(["business", "specific"]), endTime: time.nullable(), recurrence }),
  z.object({ operation: z.enum(["pause_schedule", "resume_schedule", "end_schedule"]), scheduleId: id }),
  z.object({ operation: z.literal("reopen_missed"), assignmentId: id,
    dueLocal: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/) }),
  z.object({ operation: z.literal("missed_action"), assignmentId: id, action: z.enum(["reissue", "exempt", "cancel"]),
    reason: z.string().trim().min(1).max(2000),
    dueLocal: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).nullable() })
    .refine((value) => (value.action === "reissue") === (value.dueLocal !== null)),
  z.object({ operation: z.enum(["cancel", "exempt", "reassign", "deadline"]), assignmentId: id,
    targetId: id.nullable(), dueAt: z.string().datetime({ offset: true }).nullable() }),
]);

async function legacyWindow(
  db: ReturnType<typeof createCrewPulseClient>, storeId: number, value: z.infer<typeof schedule>,
) {
  if (value.businessDate !== value.dueDate || value.endMode !== "business") return null;
  if (value.startMode === "immediate") return { p_open: null, p_immediate: true };
  const result = await db.from("cp_store").select("business_day_start").eq("id", storeId).maybeSingle();
  if (result.error) throw new Error(`Unable to load store business hours: ${result.error.message}`);
  const store = z.object({ business_day_start: z.string().nullable() }).parse(result.data);
  if (!store.business_day_start) return null;
  const opening = value.startMode === "business" ? store.business_day_start : value.openTime;
  if (!opening || opening.slice(0, 5) < store.business_day_start.slice(0, 5)) return null;
  return { p_open: opening, p_immediate: false };
}

export async function assignedTaskWindow(value: unknown): Promise<{
  error?: string; availableAt?: string; dueAt?: string;
}> {
  const parsed = schedule.safeParse(value);
  if (!parsed.success) return { error: "Choose a business date and valid availability." };
  const workspace = await getWorkspaceContext();
  if (!workspace?.current) return { error: "Sign in with an active store membership." };
  if (!await canUseFeature(workspace, "tasks")) return { error: "Tasks are unavailable." };
  const db = createCrewPulseClient();
  let result = await db.rpc("cp_assigned_task_custom_window_checked", {
    p_actor: workspace.user.id, p_store: workspace.current.store.id,
    p_start_date: parsed.data.businessDate, p_due_date: parsed.data.dueDate,
    p_start_mode: parsed.data.startMode, p_open: parsed.data.openTime,
    p_end_mode: parsed.data.endMode, p_end: parsed.data.endTime,
  });
  if (result.error?.code === "PGRST202") {
    const legacy = await legacyWindow(db, workspace.current.store.id, parsed.data);
    if (legacy) result = await db.rpc("cp_assigned_task_window_checked", {
      p_actor: workspace.user.id, p_store: workspace.current.store.id, p_date: parsed.data.businessDate, ...legacy,
    });
  }
  if (result.error) {
    console.error("Unable to calculate task schedule:", result.error.code);
    if (result.error.code === "PGRST202") return { error: "Custom task windows are unavailable. Apply the custom task windows migration and refresh the schema cache." };
    const expected = ["not authorized", "business date", "business hours", "time zone", "availability", "deadline"];
    return { error: expected.some((part) => result.error.message.toLowerCase().includes(part))
      ? result.error.message : "Unable to calculate the task schedule." };
  }
  const window = z.array(z.object({ available_at: z.iso.datetime({ offset: true }), due_at: z.iso.datetime({ offset: true }) }))
    .length(1).safeParse(result.data);
  if (!window.success) {
    console.error("Invalid task schedule returned by database.");
    return { error: "Unable to calculate the task schedule." };
  }
  return { availableAt: window.data[0].available_at, dueAt: window.data[0].due_at };
}

export async function assignedScheduleWindow(value: unknown): Promise<{ error?: string; availableAt?: string; dueAt?: string }> {
  const parsed = schedule.safeExtend({ scheduleId: id }).safeParse(value);
  if (!parsed.success || parsed.data.startMode === "immediate") return { error: "Choose valid scheduled dates and times." };
  const workspace = await getWorkspaceContext();
  if (!workspace?.current) return { error: "Sign in with an active store membership." };
  if (!await canUseFeature(workspace, "tasks")) return { error: "Tasks are unavailable." };
  const result = await createCrewPulseClient().rpc("cp_assigned_task_schedule_window_checked", {
    p_actor: workspace.user.id, p_store: workspace.current.store.id, p_schedule: parsed.data.scheduleId,
    p_start_date: parsed.data.businessDate, p_due_date: parsed.data.dueDate, p_start_mode: parsed.data.startMode,
    p_open: parsed.data.openTime, p_end_mode: parsed.data.endMode, p_end: parsed.data.endTime,
  });
  if (result.error) {
    console.error("Unable to preview recurring task schedule:", result.error.code);
    const expected = ["not authorized", "future", "availability", "deadline", "time zone", "dates"];
    return { error: expected.some((part) => result.error.message.toLowerCase().includes(part))
      ? result.error.message : "Unable to preview the recurring schedule." };
  }
  const window = z.array(z.object({ available_at: z.iso.datetime({ offset: true }), due_at: z.iso.datetime({ offset: true }) }))
    .length(1).safeParse(result.data);
  if (!window.success) {
    console.error("Invalid recurring task window returned by database.");
    return { error: "Unable to preview the recurring schedule." };
  }
  return { availableAt: window.data[0].available_at, dueAt: window.data[0].due_at };
}

export async function assignedTaskAction(value: unknown): Promise<{ error?: string; success?: string }> {
  const parsed = input.safeParse(value);
  if (!parsed.success) return { error: "Enter valid task details and selections." };
  const workspace = await getWorkspaceContext();
  if (!workspace?.current) return { error: "Sign in with an active store membership." };
  const change = parsed.data;
  if (!await canUseFeature(workspace, change.operation === "review" ? "approvals" : "tasks"))
    return { error: "This feature is unavailable." };
  if (change.operation === "create" && !schedule.safeParse(change).success)
    return { error: "Choose a business date and valid availability." };
  if (change.operation === "create" && ((change.storeWide && change.sharedStore) ||
    ((change.storeWide || change.sharedStore) && (change.people.length || change.teams.length))))
    return { error: "Choose either the entire store or specific assignees." };
  if (change.operation === "create" && change.excludedRoles.length && !change.storeWide && !change.sharedStore)
    return { error: "Role exclusions require a store-wide audience." };
  if (change.operation === "create" && change.recurrence &&
    (change.startMode === "immediate" || (change.recurrence.until && change.recurrence.until < change.businessDate) ||
      (change.recurrence.unit === "hour" && change.businessDate !== change.dueDate) ||
      (change.recurrence.unit === "week" && !change.recurrence.weekdays.includes(new Date(`${change.businessDate}T12:00:00Z`).getUTCDay()))))
    return { error: "Choose a scheduled start and a recurrence that includes the first business date." };
  if (change.operation === "edit_schedule" && (!schedule.safeParse(change).success ||
    (change.recurrence.until && change.recurrence.until < change.businessDate) ||
    (change.recurrence.unit === "hour" && change.businessDate !== change.dueDate) ||
    (change.recurrence.unit === "week" && !change.recurrence.weekdays.includes(new Date(`${change.businessDate}T12:00:00Z`).getUTCDay()))))
    return { error: "Choose valid dates and a recurrence that includes the first business date." };
  const common = { p_actor: workspace.user.id, p_store: workspace.current.store.id };
  const db = createCrewPulseClient();
  const inspectionSteps = change.operation === "create" && change.steps.some((step) =>
    step.responseType !== "checkbox" || step.explanationCondition !== "never" ||
    !["never", "always"].includes(step.photoCondition));
  if (inspectionSteps) {
    const probe = await db.from("cp_task_checklist_requirement").select("response_type").eq("store_id", common.p_store).range(0, 0);
    if (probe.error) {
      console.error("Unable to check inspection checklist support:", probe.error.code);
      return { error: ["42703", "PGRST204"].includes(probe.error.code)
        ? "Inspection checklists require the inspection database migration."
        : "Unable to verify inspection checklist support. Try again." };
    }
  }
  let result = change.operation === "create"
    ? await db.rpc(change.recurrence ? "cp_assigned_task_create_recurring_checked"
      : change.excludedRoles.length ? "cp_assigned_task_create_filtered_checked" : "cp_assigned_task_create_custom_window_checked", { ...common, p_name: change.name, p_description: change.description,
      p_priority: change.priority, p_start_date: change.businessDate, p_due_date: change.dueDate,
      p_start_mode: change.startMode, p_open: change.openTime, p_end_mode: change.endMode, p_end: change.endTime,
      p_people: change.people, p_teams: change.teams, p_team_mode: change.teamMode,
      p_store_wide: change.storeWide, p_shared_store: change.sharedStore,
      p_approval_required: change.approvalRequired, p_requires_photo: change.requiresPhoto,
      p_applause: change.applause, p_credits: change.credits, p_steps: change.steps,
      ...(change.excludedRoles.length || change.recurrence ? { p_excluded_roles: change.excludedRoles } : {}),
      ...(change.recurrence ? { p_unit: change.recurrence.unit, p_interval: change.recurrence.interval,
        p_weekdays: change.recurrence.weekdays, p_until: change.recurrence.until, p_allowance: change.recurrence.allowance } : {}) })
    : change.operation === "start"
      ? await db.rpc("cp_assigned_task_start_checked", { ...common, p_assignment: change.assignmentId })
      : change.operation === "cancel_task"
        ? await db.rpc("cp_assigned_task_cancel_checked", { ...common, p_instance: change.instanceId })
      : change.operation === "edit"
        ? await db.rpc("cp_assigned_task_edit_checked", { ...common, p_instance: change.instanceId,
          p_name: change.name, p_description: change.description, p_priority: change.priority })
      : change.operation === "review"
        ? await db.rpc(change.returnedStepIds ? "cp_assigned_task_review_checklist_checked" : "cp_assigned_task_review_checked", {
          ...common, p_submission: change.submissionId, p_approve: change.approve, p_feedback: change.feedback,
          ...(change.returnedStepIds ? { p_returned: change.returnedStepIds } : {}) })
        : change.operation === "exempt_member"
          ? await db.rpc("cp_assigned_task_exempt_recipient_checked", { ...common, p_assignment: change.assignmentId, p_target: change.targetId })
        : change.operation === "edit_schedule"
          ? await db.rpc("cp_assigned_task_schedule_edit_checked", { ...common, p_schedule: change.scheduleId,
            p_start_date: change.businessDate, p_due_date: change.dueDate, p_start_mode: change.startMode,
            p_open: change.openTime, p_end_mode: change.endMode, p_end: change.endTime,
            p_unit: change.recurrence.unit, p_interval: change.recurrence.interval,
            p_weekdays: change.recurrence.weekdays, p_until: change.recurrence.until, p_allowance: change.recurrence.allowance })
        : "scheduleId" in change
          ? await db.rpc("cp_assigned_task_schedule_manage_checked", { ...common, p_schedule: change.scheduleId,
            p_operation: change.operation.replace("_schedule", "") })
        : change.operation === "reopen_missed"
          ? await db.rpc("cp_assigned_task_reopen_missed_checked", { ...common, p_assignment: change.assignmentId, p_due_local: change.dueLocal })
        : change.operation === "missed_action"
          ? await db.rpc("cp_assigned_task_missed_action_checked", { ...common, p_assignment: change.assignmentId,
            p_operation: change.action, p_reason: change.reason, p_due_local: change.dueLocal })
        : await db.rpc("cp_assigned_task_manage_checked", { ...common, p_assignment: change.assignmentId,
          p_operation: change.operation, p_target: change.targetId, p_due_at: change.dueAt });
  if (result.error?.code === "PGRST202" && change.operation === "create" && !inspectionSteps && !change.excludedRoles.length && !change.recurrence) {
    const legacy = await legacyWindow(db, workspace.current.store.id, change);
    if (legacy) result = await db.rpc(change.sharedStore ? "cp_assigned_task_create_store_shared_checked"
      : change.storeWide ? "cp_assigned_task_create_store_individual_checked"
      : change.steps.length ? "cp_assigned_task_create_checklist_checked" : "cp_assigned_task_create_business_checked", {
      ...common, p_name: change.name, p_description: change.description, p_priority: change.priority,
      p_business_date: change.businessDate, ...legacy,
      ...(!change.storeWide && !change.sharedStore ? { p_people: change.people, p_teams: change.teams, p_team_mode: change.teamMode } : {}),
      p_approval_required: change.approvalRequired, p_requires_photo: change.requiresPhoto,
      p_applause: change.applause, p_credits: change.credits,
      ...(change.steps.length || change.storeWide || change.sharedStore ? { p_steps: change.steps } : {}),
    });
  }
  if (result.error) {
    console.error("Unable to change assigned task:", result.error.code);
    if (result.error.code === "PGRST202") {
      if (change.operation !== "create") return { error: "The task operation is unavailable in the database API. Check the task migrations and schema cache." };
      if (change.recurrence) return { error: "Recurring tasks are unavailable. Apply the recurring task migration and configure the scheduler." };
      if (change.excludedRoles.length) return { error: "Task role exclusions are unavailable. Apply the task role exclusions migration." };
      return { error: "Custom task windows are unavailable. Apply the custom task windows migration and refresh the schema cache." };
    }
    const expected = ["not authorized", "valid task details", "assignment scope", "selected store",
      "active employee", "outside your assignment scope", "same employee", "task status changed",
      "not assigned", "correction message", "submission status changed", "eligible employee",
      "later future deadline", "active store member", "eligible team member", "unavailable reward balance",
      "submission history", "management scope", "no longer active", "active team whose members", "replacement assignee",
      "business date", "business hours", "time zone", "availability", "deadline", "schedule dates", "checklist", "role exclusions", "eligible", "store-wide assignment", "recurrence", "scheduler", "schedule is", "schedule has", "not missed", "reason", "cleaning pool"];
    return { error: expected.some((part) => result.error.message.toLowerCase().includes(part.toLowerCase()))
      ? result.error.message : "The task change could not be saved." };
  }
  revalidatePath("/", "layout");
  return { success: "Task updated." };
}
