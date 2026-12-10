import "server-only";

import { z } from "zod";
import type { WorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient, readPages } from "@/lib/cp-db";
import type { Employee, EmployeeDirectory } from "@/lib/employees";
import { hasPermission } from "@/lib/permissions";

const id = z.number().int().safe().positive();
const assignmentSchema = z.object({ id, rollout_id: id, status: z.string(), deadline_at: z.string().nullable() });

export async function getProfileTraining(workspace: WorkspaceContext, employee: Employee, directory: EmployeeDirectory) {
  const current = workspace.current;
  const canManage = Boolean(current && employee.canManage && hasPermission(current.permissions, "training.manage"));
  if (!current || (employee.id !== workspace.user.id && !canManage)) return null;
  const db = createCrewPulseClient();
  const storeId = current.store.id;
  const trainingProbe = await db.from("cp_training_assignment").select("id").eq("store_id", storeId).range(0, 0);
  if (trainingProbe.error) {
    if (trainingProbe.error.code === "42P01" || trainingProbe.error.code === "PGRST205") {
      return { baseInstalled: false as const, installed: false as const, canManage, assignments: [], groups: [], choices: [] };
    }
    throw new Error(`Unable to load employee training: ${trainingProbe.error.message}`);
  }
  const probe = await db.from("cp_training_group").select("id").eq("store_id", storeId).range(0, 0);
  if (probe.error && probe.error.code !== "42P01" && probe.error.code !== "PGRST205") {
    throw new Error(`Unable to load training groups: ${probe.error.message}`);
  }
  const installed = !probe.error;
  const assignments = await readPages(z.array(assignmentSchema), (start, end) => db.from("cp_training_assignment")
    .select("id,rollout_id,status,deadline_at").eq("store_id", storeId).eq("user_id", employee.id).order("id").range(start, end), "employee training");
  const rolloutIds = [...new Set(assignments.map((item) => item.rollout_id))];
  const rolloutSchema = z.object({ id, training_id: id, training_version_id: id.optional() });
  const rollouts = rolloutIds.length ? await readPages(z.array(rolloutSchema), (start, end) => db.from("cp_training_rollout")
    .select(installed ? "id,training_id,training_version_id" : "id,training_id").eq("store_id", storeId).in("id", rolloutIds)
    .order("id").range(start, end), "employee training rollouts") : [];
  const definitions = await readPages(z.array(z.object({ id, name: z.string() })), (start, end) => db.from("cp_training")
    .select("id,name").eq("store_id", storeId).order("id").range(start, end), "training definitions");
  const versionIds = [...new Set(rollouts.flatMap((item) => item.training_version_id ? [item.training_version_id] : []))];
  const versions = versionIds.length ? await readPages(z.array(z.object({ id, name: z.string() })), (start, end) =>
    db.from("cp_training_version").select("id,name").eq("store_id", storeId).in("id", versionIds).order("id").range(start, end), "training versions") : [];
  const visible = assignments.map((item) => {
    const rollout = rollouts.find((row) => row.id === item.rollout_id);
    if (!rollout) throw new Error("An employee training assignment references a missing rollout.");
    const name = installed ? versions.find((version) => version.id === rollout.training_version_id)?.name
      : definitions.find((definition) => definition.id === rollout.training_id)?.name;
    if (!name) throw new Error("An employee training assignment references missing training.");
    return { id: item.id, name, status: item.status, deadlineAt: item.deadline_at };
  });
  if (!installed) return { baseInstalled: true as const, installed: false as const, canManage, assignments: visible, groups: [], choices: [] };
  const groupAssignments = await readPages(z.array(z.object({ id, name: z.string() })), (start, end) =>
    db.from("cp_training_group_assignment").select("id,name").eq("store_id", storeId).eq("user_id", employee.id)
      .order("id").range(start, end), "employee training groups");
  const groupIds = groupAssignments.map((group) => group.id);
  const linked = groupIds.length ? await readPages(z.array(z.object({ group_assignment_id: id, training_assignment_id: id })), (start, end) =>
    db.from("cp_training_group_assignment_item").select("group_assignment_id,training_assignment_id").in("group_assignment_id", groupIds)
      .order("position").range(start, end), "employee training group requirements") : [];
  const groups = groupAssignments.map((group) => {
    const requirements = linked.filter((item) => item.group_assignment_id === group.id).map((item) => {
      const assignment = visible.find((row) => row.id === item.training_assignment_id);
      if (!assignment) throw new Error("A training group references a missing employee assignment.");
      return assignment;
    });
    return { id: group.id, name: group.name, total: requirements.length, completed: requirements.filter((item) => item.status === "completed").length };
  });
  if (!canManage) return { baseInstalled: true as const, installed: true as const, canManage, assignments: visible, groups, choices: [] };
  const [availableGroups, items, trainingVersions, permissionRows, grants] = await Promise.all([
    readPages(z.array(z.object({ id, name: z.string() })), (start, end) => db.from("cp_training_group").select("id,name")
      .eq("store_id", storeId).eq("is_active", true).order("id").range(start, end), "active training groups"),
    readPages(z.array(z.object({ group_id: id, training_id: id, position: z.number() })), (start, end) =>
      db.from("cp_training_group_item").select("group_id,training_id,position").eq("store_id", storeId).order("position").range(start, end), "training group items"),
    readPages(z.array(z.object({ id, name: z.string(), version: z.number(), is_active: z.boolean() })), (start, end) =>
      db.from("cp_training").select("id,name,version,is_active").eq("store_id", storeId).order("id").range(start, end), "training versions"),
    readPages(z.array(z.object({ id })), (start, end) => db.from("cp_permission").select("id").eq("key", "training.manage").order("id").range(start, end), "training permission"),
    readPages(z.array(z.object({ role_id: id, permission_id: id })), (start, end) => db.from("cp_role_permission")
      .select("role_id,permission_id").order("role_id").range(start, end), "training permission grants"),
  ]);
  const allVersions = await readPages(z.array(z.object({ id, training_id: id, version: z.number() })), (start, end) =>
    db.from("cp_training_version").select("id,training_id,version").eq("store_id", storeId).order("id").range(start, end), "training versions");
  const ancestors: Employee[] = [];
  let leaderId = employee.leaderId;
  const visited = new Set([employee.id]);
  while (leaderId && !visited.has(leaderId)) {
    visited.add(leaderId);
    const leader = directory.employees.find((person) => person.id === leaderId);
    if (!leader) break;
    if (leader.membershipActive && leader.status === 1 && leader.roleRank != null && employee.roleRank != null &&
      leader.roleRank > employee.roleRank && grants.some((grant) => grant.role_id === leader.roleId && permissionRows.some((p) => p.id === grant.permission_id))) ancestors.push(leader);
    leaderId = leader.leaderId;
  }
  const ancestorIds = ancestors.map((person) => person.id);
  const completed = ancestorIds.length ? await readPages(z.array(z.object({ user_id: id, rollout_id: id })), (start, end) =>
    db.from("cp_training_assignment").select("user_id,rollout_id").eq("store_id", storeId).in("user_id", ancestorIds).eq("status", "completed").order("id").range(start, end), "trainer qualifications") : [];
  const qualificationRollouts = [...new Set(completed.map((item) => item.rollout_id))];
  const qualifications = qualificationRollouts.length ? await readPages(z.array(z.object({ id, training_version_id: id })), (start, end) =>
    db.from("cp_training_rollout").select("id,training_version_id").eq("store_id", storeId).in("id", qualificationRollouts)
      .order("id").range(start, end), "trainer training versions") : [];
  const choices = availableGroups.map((group) => {
    const groupItems = items.filter((item) => item.group_id === group.id).sort((a, b) => a.position - b.position);
    const required = groupItems.map((item) => {
      const training = trainingVersions.find((row) => row.id === item.training_id);
      const version = training && allVersions.find((row) => row.training_id === training.id && row.version === training.version);
      if (!training || !version) throw new Error("A training group references missing training.");
      return { id: training.id, name: training.name, active: training.is_active, versionId: version.id };
    });
    return { id: group.id, name: group.name, trainings: required.map((item) => item.name),
      trainers: required.length && required.every((item) => item.active) ? ancestors.filter((person) =>
        required.every((item) => completed.some((entry) => entry.user_id === person.id &&
          qualifications.some((rollout) => rollout.id === entry.rollout_id && rollout.training_version_id === item.versionId))))
        .map((person) => ({ id: person.id, name: person.name })) : [] };
  });
  return { baseInstalled: true as const, installed: true as const, canManage, assignments: visible, groups, choices };
}

export type ProfileTraining = NonNullable<Awaited<ReturnType<typeof getProfileTraining>>>;
