import "server-only";

import { z } from "zod";
import type { WorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient, readPages } from "@/lib/cp-db";
import { getEmployeeDirectory } from "@/lib/employees";
import { hasPermission, subordinateIds } from "@/lib/permissions";
import { trainingNotifications } from "@/lib/training-notifications";

const id = z.number().int().safe().positive();
const status = z.enum(["locked", "available", "awaiting_confirmation", "completed", "disputed", "exempt", "cancelled"]);
const trainingSchema = z.object({ id, name: z.string(), instructions: z.string(), created_by: id });
const attachmentSchema = z.object({ id, training_id: id, label: z.string(), url: z.string() });
const rolloutSchema = z.object({ id, training_id: id, initiated_by: id, deadline_days: z.number().int(), created_at: z.string() });
const assignmentSchema = z.object({
  id, rollout_id: id, user_id: id, trainer_id: id, parent_assignment_id: id.nullable(), status,
  unlocked_at: z.string().nullable(), deadline_at: z.string().nullable(), conducted_at: z.string().nullable(),
  confirmed_at: z.string().nullable(),
});
const groupSchema = z.object({ id, name: z.string(), description: z.string(), icon: z.string(), color: z.string(), is_active: z.boolean() });
const groupItemSchema = z.object({ group_id: id, training_id: id, position: z.number().int().nonnegative() });
const groupAssignmentSchema = z.object({ group_id: id, user_id: id });
const versionSchema = z.object({ id, training_id: id, version: z.number().int().positive(), name: z.string(), instructions: z.string(), materials: z.array(z.object({ label: z.string(), url: z.string() })) });

async function getGroupData(storeId: number, manager: boolean, allowedUsers: Set<number>) {
  const db = createCrewPulseClient();
  const probe = await db.from("cp_training_group").select("id").eq("store_id", storeId).range(0, 0);
  if (probe.error) {
    if (probe.error.code === "42P01" || probe.error.code === "PGRST205") return { installed: false as const };
    throw new Error(`Unable to load training groups: ${probe.error.message}`);
  }
  const [versions, rolloutVersions, states, groups, items, assignments] = await Promise.all([
    readPages(z.array(versionSchema), (start, end) => db.from("cp_training_version").select("id,training_id,version,name,instructions,materials")
      .eq("store_id", storeId).order("id").range(start, end), "training versions"),
    readPages(z.array(z.object({ id, training_version_id: id, kind: z.enum(["cascade", "individual"]) })), (start, end) =>
      db.from("cp_training_rollout").select("id,training_version_id,kind").eq("store_id", storeId).order("id").range(start, end), "training rollout versions"),
    readPages(z.array(z.object({ id, is_active: z.boolean(), version: z.number().int().positive() })), (start, end) =>
      db.from("cp_training").select("id,is_active,version").eq("store_id", storeId).order("id").range(start, end), "training states"),
    manager ? readPages(z.array(groupSchema), (start, end) => db.from("cp_training_group")
      .select("id,name,description,icon,color,is_active").eq("store_id", storeId).order("id").range(start, end), "training groups") : [],
    manager ? readPages(z.array(groupItemSchema), (start, end) => db.from("cp_training_group_item")
      .select("group_id,training_id,position").eq("store_id", storeId).order("position").range(start, end), "training group items") : [],
    manager ? readPages(z.array(groupAssignmentSchema), (start, end) => db.from("cp_training_group_assignment")
      .select("group_id,user_id").eq("store_id", storeId).order("id").range(start, end), "training group assignments") : [],
  ]);
  return { installed: true as const, versions, rolloutVersions, states, groups: groups.map((group) => ({
    id: group.id, name: group.name, description: group.description, icon: group.icon, color: group.color,
    active: group.is_active, trainingIds: items.filter((item) => item.group_id === group.id)
      .sort((a, b) => a.position - b.position).map((item) => item.training_id),
    employeeCount: new Set(assignments.filter((item) => item.group_id === group.id && allowedUsers.has(item.user_id)).map((item) => item.user_id)).size,
  })) };
}

export async function getTrainingNotifications(workspace: WorkspaceContext) {
  const current = workspace.current;
  if (!current) return null;
  const actor = workspace.user.id;
  const db = createCrewPulseClient();
  const rows = await readPages(z.array(assignmentSchema.pick({
    id: true, user_id: true, trainer_id: true, parent_assignment_id: true, status: true, deadline_at: true,
  })), (start, end) => db.from("cp_training_assignment")
    .select("id,user_id,trainer_id,parent_assignment_id,status,deadline_at")
    .eq("store_id", current.store.id).or(`user_id.eq.${actor},trainer_id.eq.${actor}`).order("id").range(start, end), "training notifications");
  const userIds = [...new Set(rows.map((row) => row.user_id))];
  const [memberships, users] = userIds.length ? await Promise.all([
    readPages(z.array(z.object({ user_id: id })), (start, end) => db.from("cp_store_user")
      .select("user_id").eq("store_id", current.store.id).eq("is_active", true).in("user_id", userIds)
      .order("user_id").range(start, end), "active training memberships"),
    readPages(z.array(z.object({ id })), (start, end) => db.from("cp_user")
      .select("id").eq("status", 1).in("id", userIds).order("id").range(start, end), "active training employees"),
  ]) : [[], []];
  const activeUsers = new Set(memberships.filter((member) => users.some((user) => user.id === member.user_id)).map((member) => member.user_id));
  return {
    actorId: actor, storeId: current.store.id,
    ...trainingNotifications(rows.filter((row) => activeUsers.has(row.user_id)).map((row) => ({
      id: row.id, userId: row.user_id, trainerId: row.trainer_id, parentId: row.parent_assignment_id,
      status: row.status, deadlineAt: row.deadline_at,
    })), actor, Date.now()),
  };
}

export async function getTrainingWorkspace(workspace: WorkspaceContext, sharedDirectory?: ReturnType<typeof getEmployeeDirectory>) {
  const current = workspace.current;
  if (!current) throw new Error("An active store is required.");
  const actor = workspace.user.id;
  const manager = hasPermission(current.permissions, "training.manage");
  const db = createCrewPulseClient();
  const [directory, rows, rollouts, definitions, attachments, storeResult] = await Promise.all([
    sharedDirectory ?? getEmployeeDirectory(workspace),
    readPages(z.array(assignmentSchema), (start, end) => {
      const query = db.from("cp_training_assignment")
        .select("id,rollout_id,user_id,trainer_id,parent_assignment_id,status,unlocked_at,deadline_at,conducted_at,confirmed_at")
        .eq("store_id", current.store.id);
      return (manager ? query : query.or(`user_id.eq.${actor},trainer_id.eq.${actor}`)).order("id").range(start, end);
    }, "training assignments"),
    readPages(z.array(rolloutSchema), (start, end) => db.from("cp_training_rollout")
      .select("id,training_id,initiated_by,deadline_days,created_at").eq("store_id", current.store.id).order("id").range(start, end), "training rollouts"),
    readPages(z.array(trainingSchema), (start, end) => db.from("cp_training")
      .select("id,name,instructions,created_by").eq("store_id", current.store.id).order("id").range(start, end), "training definitions"),
    readPages(z.array(attachmentSchema), (start, end) => db.from("cp_training_attachment")
      .select("id,training_id,label,url").eq("store_id", current.store.id).order("id").range(start, end), "training materials"),
    db.from("cp_store").select("timezone").eq("id", current.store.id).maybeSingle(),
  ]);
  if (storeResult.error) throw new Error(`Unable to load store time zone: ${storeResult.error.message}`);
  const store = z.object({ timezone: z.string().nullable() }).parse(storeResult.data);
  if (!store.timezone) throw new Error("The selected store has no configured time zone.");
  try { new Intl.DateTimeFormat("en-US", { timeZone: store.timezone }); }
  catch { throw new Error("The selected store has an invalid time zone."); }
  const people = new Map(directory.employees.map((person) => [person.id, person]));
  const groupData = await getGroupData(current.store.id, manager,
    new Set(directory.employees.filter((person) => person.id === actor || person.canManage).map((person) => person.id)));
  const manages = (userId: number) => userId === actor || Boolean(people.get(userId)?.canManage);
  const managedRollouts = new Set(manager ? rollouts.filter((rollout) => manages(rollout.initiated_by)).map((rollout) => rollout.id) : []);
  const visible = rows.filter((row) => row.user_id === actor || row.trainer_id === actor ||
    (managedRollouts.has(row.rollout_id) && manages(row.user_id)));
  const assignedGroups: { id: number; userId: number; name: string; icon: string; color: string; assignmentIds: number[] }[] = [];
  if (groupData.installed) {
    const userIds = [...new Set(visible.map((row) => row.user_id))];
    const snapshots: { id: number; user_id: number; name: string; icon: string; color: string }[] = [];
    for (let offset = 0; offset < userIds.length; offset += 500) {
      snapshots.push(...await readPages(z.array(z.object({ id, user_id: id, name: z.string(), icon: z.string(), color: z.string() })),
        (start, end) => db.from("cp_training_group_assignment").select("id,user_id,name,icon,color")
          .eq("store_id", current.store.id).in("user_id", userIds.slice(offset, offset + 500)).order("id").range(start, end),
        "assigned training groups"));
    }
    const links: { group_assignment_id: number; training_assignment_id: number; position: number }[] = [];
    for (let offset = 0; offset < snapshots.length; offset += 500) {
      links.push(...await readPages(z.array(z.object({ group_assignment_id: id, training_assignment_id: id, position: z.number().int() })),
        (start, end) => db.from("cp_training_group_assignment_item").select("group_assignment_id,training_assignment_id,position")
          .in("group_assignment_id", snapshots.slice(offset, offset + 500).map((group) => group.id))
          .order("position").range(start, end), "assigned training group items"));
    }
    const visibleOwners = new Map(visible.map((row) => [row.id, row.user_id]));
    for (const group of snapshots) {
      const assignmentIds = links.filter((link) => link.group_assignment_id === group.id &&
        visibleOwners.get(link.training_assignment_id) === group.user_id)
        .sort((a, b) => a.position - b.position).map((link) => link.training_assignment_id);
      if (assignmentIds.length) assignedGroups.push({ id: group.id, userId: group.user_id, name: group.name,
        icon: group.icon, color: group.color, assignmentIds });
    }
  }
  const visibleRollouts = new Set(visible.map((row) => row.rollout_id));
  const availableRollouts = rollouts.filter((rollout) => managedRollouts.has(rollout.id) || visibleRollouts.has(rollout.id));
  const visibleTrainings = new Set(availableRollouts.map((rollout) => rollout.training_id));
  const visibleDefinitions = definitions.filter((definition) => manager || visibleTrainings.has(definition.id));
  const byRollout = new Map(rollouts.map((rollout) => [rollout.id, rollout]));
  const byTraining = new Map(definitions.map((definition) => [definition.id, definition]));
  const completionScope = hasPermission(current.permissions, "employees.view_all") ? "store" : "scope";
  const eligibleUsers = new Set(manager ? directory.employees.filter((person) => person.isActive &&
    (completionScope === "store" || person.id === actor || person.canManage)).map((person) => person.id) : []);
  const rolloutVersionIds = new Map(groupData.installed
    ? groupData.rolloutVersions.map((rollout) => [rollout.id, rollout.training_version_id]) : []);
  const completedByVersion = new Map<number, Set<number>>();
  if (manager) for (const row of rows) {
    if (row.status !== "completed" || !eligibleUsers.has(row.user_id)) continue;
    const rollout = byRollout.get(row.rollout_id);
    if (!rollout) throw new Error("A completed training assignment references a missing rollout.");
    const versionId = groupData.installed
      ? rolloutVersionIds.get(rollout.id)
      : rollout.training_id;
    if (!versionId) throw new Error("A completed training assignment references a missing training version.");
    const completed = completedByVersion.get(versionId) ?? new Set<number>();
    completed.add(row.user_id);
    completedByVersion.set(versionId, completed);
  }
  const activeState = (trainingId: number) => {
    if (!groupData.installed) return true;
    const state = groupData.states.find((item) => item.id === trainingId);
    if (!state) throw new Error("A training definition has no active status.");
    return state.is_active;
  };
  const name = (userId: number) => people.get(userId)?.name ?? (userId === actor
    ? [workspace.user.first_name, workspace.user.last_name].filter(Boolean).join(" ") || "You" : "Unavailable employee");
  const assignments = visible.map((row) => {
    const rollout = byRollout.get(row.rollout_id);
    const training = rollout && byTraining.get(rollout.training_id);
    if (!rollout || !training) throw new Error("A training assignment references missing training data.");
    const person = people.get(row.user_id);
    const snapshotId = groupData.installed ? groupData.rolloutVersions.find((item) => item.id === rollout.id)?.training_version_id : null;
    const snapshot = groupData.installed ? groupData.versions.find((item) => item.id === snapshotId) : null;
    if (groupData.installed && !snapshot) throw new Error("A training assignment references a missing training version.");
    return {
      id: row.id, rolloutId: row.rollout_id, userId: row.user_id, trainerId: row.trainer_id,
      parentId: row.parent_assignment_id, status: row.status, unlockedAt: row.unlocked_at,
      deadlineAt: row.deadline_at, conductedAt: row.conducted_at, confirmedAt: row.confirmed_at,
      userName: name(row.user_id), roleName: person?.roleName ?? "Unavailable",
      userActive: person?.isActive ?? false,
      trainerName: name(row.trainer_id), trainerRole: people.get(row.trainer_id)?.roleName ?? null, trainingId: training.id, trainingName: snapshot?.name ?? training.name,
      instructions: snapshot?.instructions ?? training.instructions, materials: snapshot
        ? snapshot.materials.map((item, index) => ({ id: index, label: item.label, url: item.url }))
        : attachments.filter((item) => item.training_id === training.id).map((item) => ({ id: item.id, label: item.label, url: item.url })),
      canManage: manager && managedRollouts.has(row.rollout_id) &&
        (row.user_id === actor && row.parent_assignment_id === null || Boolean(person?.canManage)),
    };
  });
  const relationships = directory.employees.filter((person) => person.membershipActive)
    .map((person) => ({ userId: person.id, leaderId: person.leaderId }));
  const reports = new Set(subordinateIds(relationships, actor));
  return {
    actorId: actor, storeId: current.store.id, timezone: store.timezone, manager, asOf: Date.now(),
    groupsInstalled: groupData.installed, trainingGroups: groupData.installed ? groupData.groups : [], assignedGroups,
    directReports: directory.employees.filter((person) => person.leaderId === actor && person.membershipActive &&
      person.status === 1)
      .map((person) => ({ id: person.id, name: person.name, role: person.roleName })),
    definitions: visibleDefinitions.map((definition) => {
      const state = groupData.installed ? groupData.states.find((item) => item.id === definition.id) : null;
      const version = groupData.installed && state
        ? groupData.versions.find((item) => item.training_id === definition.id && item.version === state.version) : null;
      if (groupData.installed && !version) throw new Error("A training definition references a missing current version.");
      return {
        id: definition.id, name: definition.name, instructions: definition.instructions,
        active: activeState(definition.id),
        completion: manager ? { completed: completedByVersion.get(version?.id ?? definition.id)?.size ?? 0,
          total: eligibleUsers.size, scope: completionScope } : null,
        materials: attachments.filter((item) => item.training_id === definition.id)
          .map((item) => ({ id: item.id, label: item.label, url: item.url })),
      };
    }),
    rollouts: availableRollouts.filter((rollout) => !groupData.installed ||
      groupData.rolloutVersions.find((item) => item.id === rollout.id)?.kind === "cascade").map((rollout) => ({
      id: rollout.id, trainingId: rollout.training_id, initiatedBy: rollout.initiated_by,
      deadlineDays: rollout.deadline_days, createdAt: rollout.created_at, canManage: managedRollouts.has(rollout.id),
    })),
    assignments,
    candidates: manager ? directory.employees.filter((person) => reports.has(person.id) && person.canManage && person.isActive)
      .map((person) => ({ id: person.id, name: person.name, roleName: person.roleName })) : [],
  };
}

export type TrainingWorkspace = Awaited<ReturnType<typeof getTrainingWorkspace>>;
