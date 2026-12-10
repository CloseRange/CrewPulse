import "server-only";

import { z } from "zod";
import type { WorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient, readPages } from "@/lib/cp-db";
import type { PermissionKey } from "@/lib/permission-keys";
import { hasPermission } from "@/lib/permissions";
import { checklistStepSchema } from "@/lib/checklist-response";

const id = z.number().int().safe().positive();
const poolSchema = z.object({
  businessDate: z.iso.date(),
  schedulerReady: z.boolean(),
  settings: z.object({ enabled: z.boolean(), tasksPerTeam: z.number().int(), availableTime: z.string().nullable(),
    deadlineTime: z.string().nullable(), defaultApplause: z.number().int(), defaultCooldown: z.number().int(),
    lastError: z.string().nullable() }).nullable(),
  tasks: z.array(z.object({ id, name: z.string(), instructions: z.string(), area: z.string(),
    minutes: z.number().int().positive(), requiresPhoto: z.boolean(), applause: z.number().int(),
    credits: z.number().int(), approval: z.boolean(), cooldown: z.number().int(), active: z.boolean(),
    eligible: z.boolean(), availability: z.string(), missedCount: z.number().int(), pending: z.boolean(), steps: z.array(checklistStepSchema) })),
  assignments: z.array(z.object({ id, instanceId: id, taskId: id, name: z.string(), teamId: id,
    teamName: z.string(), businessDate: z.iso.date(), dueAt: z.string().nullable(), completedAt: z.string().nullable(),
    status: z.number().int(), completedSteps: z.number().int(), totalSteps: z.number().int(), applause: z.number().int() })),
});

export async function getCleaningPool(workspace: WorkspaceContext) {
  const permissions: PermissionKey[] = ["tasks.create", "tasks.assign", "tasks.assign_store"];
  if (!workspace.current || !permissions.every((permission) => hasPermission(workspace.current!.permissions, permission))) return null;
  const db = createCrewPulseClient();
  const storeId = workspace.current.store.id;
  const result = await db.rpc("cp_cleaning_pool_view_checked", {
    p_actor: workspace.user.id, p_store: workspace.current.store.id,
  });
  if (result.error?.code === "PGRST202") return { installed: false as const };
  if (result.error) throw new Error(`Unable to load the cleaning pool: ${result.error.message}`);
  const pool = poolSchema.parse(result.data);
  const [teams, storeResult] = await Promise.all([
    readPages(z.array(z.object({ id, name: z.string(), icon: z.string().nullable(), color: z.string().nullable(), is_active: z.boolean() })),
      (start, end) => db.from("cp_team").select("id,name,icon,color,is_active").eq("store_id", storeId).order("id").range(start, end), "cleaning teams"),
    db.from("cp_store").select("timezone,business_day_start").eq("id", storeId).single(),
  ]);
  if (storeResult.error) throw new Error(`Unable to load cleaning business hours: ${storeResult.error.message}`);
  const store = z.object({ timezone: z.string().min(1), business_day_start: z.string().nullable() }).parse(storeResult.data);
  const instances: { id: number; crew_credits: number; config: { cleaningCooldown?: number } }[] = [];
  const ids = [...new Set(pool.assignments.map((item) => item.instanceId))];
  for (let offset = 0; offset < ids.length; offset += 500) {
    instances.push(...await readPages(z.array(z.object({ id, crew_credits: z.number().int(),
      config: z.object({ cleaningCooldown: z.number().int().nonnegative().optional() }).passthrough() })),
    (start, end) => db.from("cp_task_instance").select("id,crew_credits,config").eq("store_id", storeId)
      .in("id", ids.slice(offset, offset + 500)).order("id").range(start, end), "cleaning assignment rewards"));
  }
  const byInstance = new Map(instances.map((instance) => [instance.id, instance]));
  const assignments = pool.assignments.map((item) => {
    const instance = byInstance.get(item.instanceId);
    if (!instance) throw new Error("A cleaning assignment references a missing task instance.");
    return { ...item, credits: instance.crew_credits, cooldown: instance.config.cleaningCooldown ?? 0 };
  });
  const businessDateAt = (value: string) => {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: store.timezone, year: "numeric", month: "2-digit",
      day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(value));
    const part = (name: string) => parts.find((item) => item.type === name)?.value;
    const date = new Date(`${part("year")}-${part("month")}-${part("day")}T00:00:00Z`);
    if (store.business_day_start && `${part("hour")}:${part("minute")}:${part("second")}` < store.business_day_start.slice(0, 8)) date.setUTCDate(date.getUTCDate() - 1);
    return date;
  };
  const currentDate = new Date(`${pool.businessDate}T00:00:00Z`);
  const tasks = pool.tasks.map((task) => {
    const remaining = assignments.filter((item) => item.taskId === task.id && item.status === 5 && item.completedAt)
      .map((item) => {
        const completed = businessDateAt(item.completedAt!);
        completed.setUTCDate(completed.getUTCDate() + item.cooldown);
        return Math.ceil((completed.getTime() - currentDate.getTime()) / 86400000);
      });
    return { ...task, cooldownRemaining: Math.max(0, ...remaining) };
  });
  return { installed: true as const, ...pool, tasks, assignments,
    teams: teams.map((team) => ({ id: team.id, name: team.name, icon: team.icon, color: team.color, active: team.is_active })) };
}

export type CleaningPool = Awaited<ReturnType<typeof getCleaningPool>>;

export async function getTeamCleaningStats(workspace: WorkspaceContext, teamId: number) {
  const pool = await getCleaningPool(workspace);
  if (!pool?.installed || !workspace.current) return null;
  const assignments = pool.assignments.filter((item) => item.teamId === teamId);
  const completed = assignments.filter((item) => item.status === 5 && item.completedAt !== null);
  const storeResult = await createCrewPulseClient().from("cp_store").select("timezone").eq("id", workspace.current.store.id).single();
  if (storeResult.error) throw new Error(`Unable to load the store time zone: ${storeResult.error.message}`);
  const timezone = z.object({ timezone: z.string().min(1) }).parse(storeResult.data).timezone;
  const month = (value: string | number) => new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit",
  }).format(new Date(value));
  const currentMonth = month(Date.now());
  const thisMonth = completed.filter((item) => month(item.completedAt!) === currentMonth);
  const grants: { assignment_id: number; applause_points: number; granted_at: string }[] = [];
  const ids = completed.map((item) => item.id);
  const db = createCrewPulseClient();
  for (let offset = 0; offset < ids.length; offset += 500) {
    grants.push(...await readPages(z.array(z.object({ assignment_id: id, applause_points: z.number().int(),
      granted_at: z.string() })), (start, end) => db.from("cp_task_reward_grant")
      .select("assignment_id,applause_points,granted_at").eq("store_id", workspace.current!.store.id)
      .in("assignment_id", ids.slice(offset, offset + 500)).order("assignment_id").range(start, end), "team cleaning rewards"));
  }
  const now = Date.now();
  return {
    completed: thisMonth.length,
    applause: grants.filter((grant) => month(grant.granted_at) === currentMonth).reduce((sum, grant) => sum + grant.applause_points, 0),
    today: assignments.filter((item) => item.businessDate === pool.businessDate && [1, 2, 4].includes(item.status) &&
      (item.dueAt === null || new Date(item.dueAt).getTime() > now)).map((item) => item.name),
    recent: completed.sort((a, b) => Date.parse(b.completedAt!) - Date.parse(a.completedAt!)).slice(0, 5)
      .map((item) => ({ id: item.id, name: item.name, completedAt: item.completedAt! })),
    timezone,
  };
}
