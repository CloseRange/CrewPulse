import "server-only";

import { z } from "zod";
import type { WorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient, readPages } from "@/lib/cp-db";
import { getEmployeeDirectory } from "@/lib/employees";
import { hasPermission, subordinateIds } from "@/lib/permissions";

const id = z.number().int().safe().positive();
const instanceSchema = z.object({
  id, name: z.string(), description: z.string().nullable(), priority: z.number().int(),
  approval_mode: z.number().int(), requires_photo: z.boolean(), applause_points: z.number().int(),
  crew_credits: z.number().int(), due_at: z.string().nullable(), created_by: id.nullable(),
  created_at: z.string(), available_at: z.string(), generation_key: z.string().nullable(), is_optional: z.boolean(),
  business_date: z.string().nullable(), subcategory: z.string().nullable(),
  config: z.object({ estimatedMinutes: z.number().int().positive().optional() }).passthrough(),
});
const assignmentSchema = z.object({
  id, instance_id: id, assignee_type: z.number().int(), user_id: id.nullable(), team_id: id.nullable(),
  status: z.number().int(), assigned_by: id.nullable(), due_at: z.string().nullable(),
  completed_by: id.nullable(), submitted_at: z.string().nullable(), completed_at: z.string().nullable(),
});
const recipientSchema = z.object({ assignment_id: id, user_id: id, exempted_at: z.string().nullable() });
const roleExclusionSchema = z.object({ instance_id: id, role_id: id });
const recurringSchema = z.object({ id, name: z.string(), status: z.enum(["active", "paused", "ended"]),
  unit: z.enum(["hour", "day", "week", "month"]), frequency: z.number().int().positive(),
  weekdays: z.array(z.number().int().min(0).max(6)), start_mode: z.enum(["business", "specific"]), open_time: z.string().nullable(),
  end_mode: z.enum(["business", "specific"]), end_time: z.string().nullable(), allowance: z.number().int().nullable(),
  audience: z.string(), next_occurrence: z.string().nullable(), needs_attention: z.boolean(),
  first_date: z.iso.date(), due_offset: z.number().int().nonnegative(), until_date: z.iso.date().nullable() });
const teamSchema = z.object({ id, name: z.string(), is_active: z.boolean(), icon: z.string().nullable(), color: z.string().nullable() });
const teamMemberSchema = z.object({ team_id: id, user_id: id });
const submissionSchema = z.object({
  id, assignment_id: id, submitted_by: id, notes: z.string().nullable(), photos: z.array(z.string()),
  status: z.number().int(), reviewed_by: id.nullable(), review_notes: z.string().nullable(), created_at: z.string(),
});
const evidenceCondition = z.enum(["never", "always", "yes", "no", "unexpected"]);
const responseValue = z.union([z.boolean(), z.string(), z.null()]);
const requirementSchema = z.object({
  id, instance_id: id, position: z.number().int().positive(), name: z.string(),
  instructions: z.string(), requires_photo: z.boolean(),
  response_type: z.enum(["checkbox", "yes_no", "text"]).default("checkbox"),
  expected_answer: z.boolean().nullable().default(null),
  photo_condition: evidenceCondition.default("never"), explanation_condition: evidenceCondition.default("never"),
});
const progressSchema = z.object({
  assignment_id: id, requirement_id: id, completed_by: id, completed_at: z.string(), photo: z.string().nullable(),
  response_value: responseValue.default(true), explanation: z.string().nullable().default(null), is_complete: z.boolean().default(true),
});
const checklistSubmissionSchema = z.object({
  submission_id: id, requirement_id: id, completed_by: id, completed_at: z.string(), photo: z.string().nullable(),
  response_value: responseValue.default(true), explanation: z.string().nullable().default(null),
});
const deadlineEventSchema = z.object({ id, assignment_id: id, event: z.string(), previous_due_at: z.string().nullable(),
  due_at: z.string().nullable(), actor_id: id.nullable(), reason: z.string().nullable(), created_at: z.string() });

export async function assignedTasksInstalled(storeId: number) {
  const result = await createCrewPulseClient().from("cp_task_team_recipient")
    .select("assignment_id").eq("store_id", storeId).range(0, 0);
  if (!result.error) return true;
  if (result.error.code === "42P01" || result.error.code === "PGRST205") return false;
  throw new Error(`Unable to check Assigned Tasks installation: ${result.error.message}`);
}

export async function getAssignedTaskNotifications(workspace: WorkspaceContext) {
  if (!workspace.current) return null;
  const result = await createCrewPulseClient().rpc("cp_assigned_task_notifications_checked", {
    p_actor: workspace.user.id, p_store: workspace.current.store.id,
  });
  if (result.error) throw new Error(`Unable to load task notifications: ${result.error.message}`);
  const [counts] = z.array(z.object({
    my_count: z.number().int().safe().nonnegative(),
    overdue_count: z.number().int().safe().nonnegative(),
    approval_count: z.number().int().safe().nonnegative(),
  })).length(1).parse(result.data);
  if (counts.overdue_count > counts.my_count) throw new Error("Task notification counts are inconsistent.");
  return { actorId: workspace.user.id, storeId: workspace.current.store.id,
    myCount: counts.my_count, overdueCount: counts.overdue_count, approvalCount: counts.approval_count };
}

export async function getAssignedTaskWorkspace(workspace: WorkspaceContext, sharedDirectory?: ReturnType<typeof getEmployeeDirectory>) {
  const current = workspace.current;
  if (!current) throw new Error("An active store is required.");
  const db = createCrewPulseClient();
  const storeId = current.store.id;
  const actor = workspace.user.id;
  const permissions = current.permissions;
  const canViewAll = hasPermission(permissions, "tasks.view_all");
  const canViewReports = hasPermission(permissions, "tasks.view_subordinates");
  const canVerifyAll = hasPermission(permissions, "tasks.verify_all");
  const canVerify = hasPermission(permissions, "tasks.verify");
  const [directory, instances, assignments, recipients, teams, teamMembers, storeResult, checklistProbe, exclusionProbe, schedulerProbe, eventProbe, roles] = await Promise.all([
    sharedDirectory ?? getEmployeeDirectory(workspace),
    readPages(z.array(instanceSchema), (start, end) => db.from("cp_task_instance")
      .select("id,name,description,subcategory,priority,approval_mode,requires_photo,applause_points,crew_credits,due_at,created_by,created_at,available_at,generation_key,is_optional,config,business_date")
      .eq("store_id", storeId).eq("category", 4).order("id").range(start, end), "assigned task instances"),
    readPages(z.array(assignmentSchema), (start, end) => db.from("cp_task_assignment")
      .select("id,instance_id,assignee_type,user_id,team_id,status,assigned_by,due_at,completed_by,submitted_at,completed_at")
      .eq("store_id", storeId).order("id").range(start, end), "task assignments"),
    readPages(z.array(recipientSchema), (start, end) => db.from("cp_task_team_recipient")
      .select("assignment_id,user_id,exempted_at").eq("store_id", storeId).order("assignment_id").order("user_id").range(start, end), "task team recipients"),
    readPages(z.array(teamSchema), (start, end) => db.from("cp_team")
      .select("id,name,is_active,icon,color").eq("store_id", storeId).order("id").range(start, end), "task teams"),
    readPages(z.array(teamMemberSchema), (start, end) => db.from("cp_team_user")
      .select("team_id,user_id").eq("store_id", storeId).order("team_id").order("user_id").range(start, end), "task team members"),
    db.from("cp_store").select("timezone,business_day_start").eq("id", storeId).maybeSingle(),
    db.from("cp_task_checklist_requirement").select("id").eq("store_id", storeId).range(0, 0),
    db.from("cp_task_role_exclusion").select("instance_id").eq("store_id", storeId).range(0, 0),
    db.rpc("cp_assigned_task_scheduler_checked", { p_actor: actor, p_store: storeId }),
    db.from("cp_task_deadline_event").select("id").eq("store_id", storeId).range(0, 0),
    hasPermission(permissions, "tasks.assign_store")
      ? readPages(z.array(z.object({ id, name: z.string().nullable() })), (start, end) => db.from("cp_role")
        .select("id,name").order("id").range(start, end), "task audience roles") : Promise.resolve([]),
  ]);
  if (checklistProbe.error && !["42P01", "PGRST205"].includes(checklistProbe.error.code))
    throw new Error(`Unable to check task checklist installation: ${checklistProbe.error.message}`);
  const checklistsInstalled = !checklistProbe.error;
  if (schedulerProbe.error && schedulerProbe.error.code !== "PGRST202")
    throw new Error(`Unable to check recurring task scheduler: ${schedulerProbe.error.message}`);
  const recurrenceReady = schedulerProbe.error ? false : z.boolean().parse(schedulerProbe.data);
  const scheduleResult = !schedulerProbe.error && hasPermission(permissions, "tasks.edit")
    ? await db.rpc("cp_assigned_task_schedules_checked", { p_actor: actor, p_store: storeId }) : null;
  if (scheduleResult?.error) throw new Error(`Unable to load recurring tasks: ${scheduleResult.error.message}`);
  const recurrences = scheduleResult ? z.array(recurringSchema).parse(scheduleResult.data) : [];
  if (exclusionProbe.error && !["42P01", "PGRST205"].includes(exclusionProbe.error.code))
    throw new Error(`Unable to check task role exclusions: ${exclusionProbe.error.message}`);
  const roleExclusions = exclusionProbe.error ? [] : await readPages(z.array(roleExclusionSchema),
    (start, end) => db.from("cp_task_role_exclusion").select("instance_id,role_id")
      .eq("store_id", storeId).order("instance_id").order("role_id").range(start, end), "task role exclusions");
  const excludedRolesByInstance = new Map<number, Set<number>>();
  for (const exclusion of roleExclusions) {
    const roles = excludedRolesByInstance.get(exclusion.instance_id) ?? new Set<number>();
    roles.add(exclusion.role_id);
    excludedRolesByInstance.set(exclusion.instance_id, roles);
  }
  if (storeResult.error) throw new Error(`Unable to load the store time zone: ${storeResult.error.message}`);
  const store = z.object({ timezone: z.string().min(1), business_day_start: z.string().nullable() }).parse(storeResult.data);
  try { new Intl.DateTimeFormat("en-US", { timeZone: store.timezone }); }
  catch { throw new Error("The selected store has an invalid time zone."); }
  const people = new Map(directory.employees.map((person) => [person.id, person]));
  const relationships = directory.employees.filter((person) => person.isActive)
    .map((person) => ({ userId: person.id, leaderId: person.leaderId }));
  const reports = new Set(subordinateIds(relationships, actor));
  const inReportingScope = (userId: number) => {
    const person = people.get(userId);
    return Boolean(person && current.role?.rank != null && person.roleRank != null &&
      current.role.rank > person.roleRank && (reports.has(userId) ||
        (!person.isActive && person.leaderId !== null && (person.leaderId === actor || reports.has(person.leaderId)))));
  };
  const instancesById = new Map(instances.map((instance) => [instance.id, instance]));
  const teamsById = new Map(teams.map((team) => [team.id, team]));
  const recipientsByAssignment = new Map<number, number[]>();
  const activeRecipientsByAssignment = new Map<number, number[]>();
  for (const recipient of recipients) {
    const list = recipientsByAssignment.get(recipient.assignment_id) ?? [];
    list.push(recipient.user_id);
    recipientsByAssignment.set(recipient.assignment_id, list);
    if (recipient.exempted_at === null) {
      const active = activeRecipientsByAssignment.get(recipient.assignment_id) ?? [];
      active.push(recipient.user_id);
      activeRecipientsByAssignment.set(recipient.assignment_id, active);
    }
  }
  const membersByTeam = new Map<number, Set<number>>();
  for (const member of teamMembers) {
    const members = membersByTeam.get(member.team_id) ?? new Set<number>();
    members.add(member.user_id);
    membersByTeam.set(member.team_id, members);
  }
  const canAssignPerson = (userId: number) => {
    const person = people.get(userId);
    return Boolean(person?.isActive && current.role?.rank != null && person.roleRank != null &&
      (userId === actor || hasPermission(permissions, "tasks.assign_store") ||
        (current.role.rank > person.roleRank && reports.has(userId))));
  };
  const canManagePerson = (userId: number) => {
    const person = people.get(userId);
    return Boolean(person && current.role?.rank != null && person.roleRank != null &&
      (userId === actor || hasPermission(permissions, "tasks.assign_store") ||
        (current.role.rank > person.roleRank && (reports.has(userId) ||
          (!person.isActive && person.leaderId !== null && (person.leaderId === actor || reports.has(person.leaderId)))))));
  };
  const included = (assignment: z.infer<typeof assignmentSchema>) => assignment.assignee_type === 0
    ? assignment.user_id ? [assignment.user_id] : []
    : assignment.assignee_type === 1 ? activeRecipientsByAssignment.get(assignment.id) ?? [] : [];
  const activeTeamRecipient = (assignment: z.infer<typeof assignmentSchema>, userId: number) =>
    assignment.assignee_type === 1 && assignment.team_id !== null && Boolean(teamsById.get(assignment.team_id)?.is_active) &&
    Boolean(people.get(userId)?.isActive) && Boolean(membersByTeam.get(assignment.team_id)?.has(userId)) &&
    (activeRecipientsByAssignment.get(assignment.id) ?? []).includes(userId);
  const exemptTeamRecipient = (assignment: z.infer<typeof assignmentSchema>, userId: number) =>
    assignment.assignee_type === 1 && assignment.team_id !== null && Boolean(teamsById.get(assignment.team_id)?.is_active) &&
    Boolean(people.get(userId)?.isActive) && Boolean(membersByTeam.get(assignment.team_id)?.has(userId)) &&
    (recipientsByAssignment.get(assignment.id) ?? []).includes(userId) &&
    !(activeRecipientsByAssignment.get(assignment.id) ?? []).includes(userId);
  const myAssignment = (assignment: z.infer<typeof assignmentSchema>) => assignment.user_id === actor ||
    assignment.assignee_type === 2 || activeTeamRecipient(assignment, actor) || exemptTeamRecipient(assignment, actor);
  const canViewAssignment = (assignment: z.infer<typeof assignmentSchema>) => myAssignment(assignment) ||
    canViewAll || (canViewReports && included(assignment).some(inReportingScope));
  const canReviewSubmission = (submitterId: number) => {
    const submitter = people.get(submitterId);
    return submitterId !== actor && Boolean(submitter?.isActive && current.role?.rank != null &&
      submitter.roleRank != null && current.role.rank > submitter.roleRank &&
      (canVerifyAll || (canVerify && reports.has(submitterId))));
  };
  const candidates = assignments.filter((assignment) => {
    const excluded = excludedRolesByInstance.get(assignment.instance_id);
    const assigneeRole = assignment.user_id ? people.get(assignment.user_id)?.roleId : null;
    return instancesById.has(assignment.instance_id) &&
      !(current.role?.id && excluded?.has(current.role.id)) &&
      !(assignment.assignee_type === 0 && assigneeRole && [1, 2, 4].includes(assignment.status) && excluded?.has(assigneeRole)) &&
      (canViewAssignment(assignment) || canVerify || canVerifyAll);
  });
  const visibleIds = candidates.map((assignment) => assignment.id);
  const submissions: z.infer<typeof submissionSchema>[] = [];
  for (let offset = 0; offset < visibleIds.length; offset += 500) {
    const ids = visibleIds.slice(offset, offset + 500);
    submissions.push(...await readPages(z.array(submissionSchema), (start, end) => db.from("cp_task_submission")
      .select("id,assignment_id,submitted_by,notes,photos,status,reviewed_by,review_notes,created_at")
      .in("assignment_id", ids).order("id").range(start, end), "task submissions"));
  }
  const submissionsByAssignment = new Map<number, z.infer<typeof submissionSchema>[]>();
  for (const submission of submissions) {
    const list = submissionsByAssignment.get(submission.assignment_id) ?? [];
    list.push(submission);
    submissionsByAssignment.set(submission.assignment_id, list);
  }
  const visible = candidates.filter((assignment) => canViewAssignment(assignment) ||
    (submissionsByAssignment.get(assignment.id) ?? []).some((submission) => canReviewSubmission(submission.submitted_by)));
  if (eventProbe.error && !["42P01", "PGRST205"].includes(eventProbe.error.code))
    throw new Error(`Unable to check task deadline history: ${eventProbe.error.message}`);
  const deadlineEvents: z.infer<typeof deadlineEventSchema>[] = [];
  if (!eventProbe.error) {
    const ids = visible.map((assignment) => assignment.id);
    for (let offset = 0; offset < ids.length; offset += 500) {
      deadlineEvents.push(...await readPages(z.array(deadlineEventSchema), (start, end) => db.from("cp_task_deadline_event")
        .select("id,assignment_id,event,previous_due_at,due_at,actor_id,reason,created_at").eq("store_id", storeId)
        .in("assignment_id", ids.slice(offset, offset + 500)).order("id").range(start, end), "task deadline history"));
    }
  }
  const name = (userId: number | null) => userId === null ? "Unavailable" : people.get(userId)?.name ?? "Unavailable employee";
  const contributorName = (userId: number, assignment: z.infer<typeof assignmentSchema>, canReview = false) =>
    userId === actor || canViewAll || (canViewReports && inReportingScope(userId)) ||
    canReviewSubmission(userId) || ((activeTeamRecipient(assignment, userId) ||
      (assignment.assignee_type === 2 && Boolean(people.get(userId)?.isActive))) && (myAssignment(assignment) || canReview))
      ? name(userId) : "Unavailable employee";
  const requirements: z.infer<typeof requirementSchema>[] = [];
  const progress: z.infer<typeof progressSchema>[] = [];
  const checklistSubmissions: z.infer<typeof checklistSubmissionSchema>[] = [];
  if (checklistsInstalled) {
    const instanceIds = [...new Set(visible.map((assignment) => assignment.instance_id))];
    const assignmentIds = visible.map((assignment) => assignment.id);
    const submissionIds = submissions.filter((submission) => submission.submitted_by === actor || canViewAll ||
      (canViewReports && inReportingScope(submission.submitted_by)) || canReviewSubmission(submission.submitted_by))
      .map((submission) => submission.id);
    for (let offset = 0; offset < instanceIds.length; offset += 500) {
      requirements.push(...await readPages(z.array(requirementSchema), (start, end) => db.from("cp_task_checklist_requirement")
        .select("id,instance_id,position,name,instructions,requires_photo,response_type,expected_answer,photo_condition,explanation_condition").eq("store_id", storeId)
        .in("instance_id", instanceIds.slice(offset, offset + 500)).order("id").range(start, end), "task checklist requirements"));
    }
    for (let offset = 0; offset < assignmentIds.length; offset += 500) {
      progress.push(...await readPages(z.array(progressSchema), (start, end) => db.from("cp_task_checklist_progress")
        .select("assignment_id,requirement_id,completed_by,completed_at,photo,response_value,explanation,is_complete").eq("store_id", storeId)
        .in("assignment_id", assignmentIds.slice(offset, offset + 500)).order("assignment_id").order("requirement_id").range(start, end), "task checklist progress"));
    }
    for (let offset = 0; offset < submissionIds.length; offset += 500) {
      checklistSubmissions.push(...await readPages(z.array(checklistSubmissionSchema), (start, end) => db.from("cp_task_submission_checklist")
        .select("submission_id,requirement_id,completed_by,completed_at,photo,response_value,explanation")
        .in("submission_id", submissionIds.slice(offset, offset + 500)).order("submission_id").order("requirement_id").range(start, end), "submitted task checklists"));
    }
  }
  const generatedAt = Date.now();
  const results = visible.map((assignment) => {
    const instance = instancesById.get(assignment.instance_id)!;
    const dueAt = assignment.due_at ?? instance.due_at;
    const status = [1, 2, 4].includes(assignment.status) && dueAt !== null && new Date(dueAt).getTime() <= generatedAt
      ? 7 : assignment.status;
    const participantIds = included(assignment);
    const scopeIds = assignment.assignee_type === 1 ? recipientsByAssignment.get(assignment.id) ?? [] : participantIds;
    const inScope = assignment.assignee_type === 2 ? hasPermission(permissions, "tasks.assign_store")
      : scopeIds.length > 0 && scopeIds.every(canManagePerson);
    const history = (submissionsByAssignment.get(assignment.id) ?? []).filter((submission) =>
      submission.submitted_by === actor || canViewAll || (canViewReports && inReportingScope(submission.submitted_by)) ||
      canReviewSubmission(submission.submitted_by))
      .map((submission) => ({
        id: submission.id, submittedBy: submission.submitted_by, submitterName: name(submission.submitted_by),
        notes: submission.notes, photoCount: submission.photos.length, status: submission.status,
        feedback: submission.review_notes, createdAt: submission.created_at, reviewedBy: submission.reviewed_by,
        canReviewHistory: canReviewSubmission(submission.submitted_by),
        canReview: assignment.status === 3 && submission.status === 0 && canReviewSubmission(submission.submitted_by),
        checklist: checklistSubmissions.filter((item) => item.submission_id === submission.id).map((item) => ({
          requirementId: item.requirement_id, completedBy: contributorName(item.completed_by, assignment, canReviewSubmission(submission.submitted_by)),
          completedAt: item.completed_at, hasPhoto: item.photo !== null, response: item.response_value, explanation: item.explanation,
        })),
      }));
    return {
      id: assignment.id, instanceId: instance.id, name: instance.name, description: instance.description,
      priority: instance.priority, dueAt, originalDueAt: deadlineEvents.find((event) =>
        event.assignment_id === assignment.id && event.event === "missed")?.previous_due_at ?? instance.due_at, businessDate: instance.business_date,
      availableAt: instance.available_at, isOptional: instance.is_optional,
      area: instance.subcategory, teamIcon: assignment.team_id ? teamsById.get(assignment.team_id)?.icon ?? null : null,
      teamColor: assignment.team_id ? teamsById.get(assignment.team_id)?.color ?? null : null,
      estimatedMinutes: instance.config.estimatedMinutes ?? null,
      isRecurring: instance.generation_key?.startsWith("assigned:") ?? false,
      status, assignedBy: name(assignment.assigned_by),
      assignedById: assignment.assigned_by, requiresPhoto: instance.requires_photo,
      approvalRequired: instance.approval_mode !== 0, applausePoints: instance.applause_points,
      crewCredits: instance.crew_credits, teamId: assignment.team_id, isSharedStore: assignment.assignee_type === 2,
      assigneeName: assignment.assignee_type === 2 ? "Entire store" : assignment.team_id ? teamsById.get(assignment.team_id)?.name ?? "Unavailable team" : name(assignment.user_id),
      userId: assignment.user_id,
      participantIds: participantIds.filter((userId) => userId === actor || canViewAll || (canViewReports && inReportingScope(userId))),
      teamRecipients: assignment.team_id && inScope && hasPermission(permissions, "tasks.exempt")
        ? participantIds.map((userId) => ({ id: userId, name: name(userId) })) : [],
      isMine: myAssignment(assignment), myStatus: exemptTeamRecipient(assignment, actor) ? 6 : status, inScope,
      createdAt: instance.created_at, completedBy: assignment.completed_by, history,
      deadlineHistory: deadlineEvents.filter((event) => event.assignment_id === assignment.id).map((event) => ({
        id: event.id, event: event.event, previousDueAt: event.previous_due_at, dueAt: event.due_at,
        actor: event.actor_id === null ? "System" : name(event.actor_id), reason: event.reason, createdAt: event.created_at,
      })),
      checklist: requirements.filter((item) => item.instance_id === instance.id).sort((a, b) => a.position - b.position).map((item) => {
        const completed = progress.find((entry) => entry.assignment_id === assignment.id && entry.requirement_id === item.id);
        return { id: item.id, name: item.name, instructions: item.instructions, requiresPhoto: item.requires_photo,
          responseType: item.response_type, expectedAnswer: item.expected_answer, photoCondition: item.photo_condition,
          explanationCondition: item.explanation_condition, response: completed?.response_value ?? null, explanation: completed?.explanation ?? null,
          completedBy: completed ? contributorName(completed.completed_by, assignment) : null,
          answeredAt: completed?.completed_at ?? null, completedAt: completed?.is_complete ? completed.completed_at : null,
          hasPhoto: completed?.photo != null };
      }),
    };
  });
  const canCreate = hasPermission(permissions, "tasks.create") && hasPermission(permissions, "tasks.assign");
  const canChoosePeople = canCreate || hasPermission(permissions, "tasks.reassign");
  return {
    actorId: actor, storeId, timezone: store.timezone, businessDayStart: store.business_day_start, generatedAt, permissions, checklistsInstalled,
    roleExclusionsInstalled: !exclusionProbe.error, recurrenceReady,
    assignments: results,
    roles: roles.map((role) => ({ id: role.id, name: role.name ?? "Unnamed role" })), recurrences,
    people: directory.employees.filter((person) => canChoosePeople && canAssignPerson(person.id))
      .map((person) => ({ id: person.id, name: person.name, role: person.roleName })),
    directReports: (canViewReports || canViewAll ? directory.employees.filter((person) =>
      person.isActive && person.leaderId === actor && (canViewAll || inReportingScope(person.id))) : [])
      .map((person) => ({ id: person.id, name: person.name, role: person.roleName })),
    reports: (canViewReports || canViewAll ? directory.employees.filter((person) =>
      person.isActive && (inReportingScope(person.id) || canViewAll)) : [])
      .map((person) => ({ id: person.id, name: person.name, role: person.roleName, leaderId: person.leaderId })),
    teams: teams.filter((team) => canChoosePeople && team.is_active).map((team) => {
      const members = [...(membersByTeam.get(team.id) ?? [])].filter((userId) => people.get(userId)?.isActive);
      return { id: team.id, name: team.name, icon: team.icon, color: team.color, memberCount: members.length,
        assignable: members.length > 0 && members.every(canAssignPerson) };
    }),
  };
}

export type AssignedTaskWorkspace = Awaited<ReturnType<typeof getAssignedTaskWorkspace>>;
