import "server-only";

import { z } from "zod";
import type { WorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient, readPages } from "@/lib/cp-db";
import { getEmployeeDirectory } from "@/lib/employees";
import type { TeamDirectory, TeamPerson } from "@/lib/team-types";

const id = z.number().int().safe().positive();
const teamSchema = z.object({
  id, store_id: id, leader_id: id, name: z.string(), description: z.string().nullable(),
  color: z.string().nullable(), icon: z.string().nullable(), is_active: z.boolean(),
  created_at: z.string(),
});
const memberSchema = z.object({ team_id: id, store_id: id, user_id: id });

export async function getTeamDirectory(workspace: WorkspaceContext, sharedDirectory?: ReturnType<typeof getEmployeeDirectory>): Promise<TeamDirectory> {
  const current = workspace.current;
  if (!current) throw new Error("An active store is required.");
  const db = createCrewPulseClient();
  const [rows, memberships, directory] = await Promise.all([
    readPages(z.array(teamSchema), (start, end) => db.from("cp_team")
      .select("id,store_id,leader_id,name,description,color,icon,is_active,created_at")
      .eq("store_id", current.store.id).order("id").range(start, end), "store teams"),
    readPages(z.array(memberSchema), (start, end) => db.from("cp_team_user")
      .select("team_id,store_id,user_id").eq("store_id", current.store.id)
      .order("team_id").order("user_id").range(start, end), "team memberships"),
    sharedDirectory ?? getEmployeeDirectory(workspace),
  ]);
  const employees = directory.employees.map((employee): TeamPerson => ({
    id: employee.id,
    name: employee.name,
    roleName: employee.roleName,
    roleId: employee.roleId,
    roleRank: employee.roleRank,
    leaderId: employee.leaderId,
    leaderName: employee.leaderName,
    applausePoints: employee.applausePoints,
    teamNames: [],
    active: employee.isActive,
    canManage: employee.id === workspace.user.id || employee.canManage,
  }));
  const people = new Map(employees.map((employee) => [employee.id, employee]));
  const teamIds = new Set(rows.map((team) => team.id));
  if (memberships.some((member) => !teamIds.has(member.team_id))) {
    throw new Error("A team membership references a team outside the selected store.");
  }
  const membersByTeam = new Map<number, TeamPerson[]>();
  const teamsWithHiddenMembers = new Set<number>();
  const teamById = new Map(rows.map((team) => [team.id, team]));
  for (const membership of memberships) {
    const person = people.get(membership.user_id);
    if (!person) teamsWithHiddenMembers.add(membership.team_id);
    if (!person?.active) continue;
    const members = membersByTeam.get(membership.team_id) ?? [];
    const team = teamById.get(membership.team_id);
    if (team) person.teamNames.push(team.name);
    members.push(person);
    membersByTeam.set(membership.team_id, members);
  }
  const teams = rows.map((row) => {
    const leader = people.get(row.leader_id);
    return {
      id: row.id, name: row.name, description: row.description, color: row.color, icon: row.icon,
      isActive: row.is_active, createdAt: row.created_at, leaderId: row.leader_id,
      leaderName: leader?.name ?? "Unavailable employee", leaderActive: leader?.active ?? false,
      canManage: row.leader_id === workspace.user.id || Boolean(leader?.canManage),
      hasHiddenMembers: teamsWithHiddenMembers.has(row.id),
      members: (membersByTeam.get(row.id) ?? []).sort((a, b) => a.name.localeCompare(b.name)),
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
  const activeTeamIds = new Set(teams.filter((team) => team.isActive).map((team) => team.id));
  const assignedIds = new Set(memberships.filter((member) => activeTeamIds.has(member.team_id)).map((member) => member.user_id));
  return { teams, employees, unassigned: employees.filter((employee) => employee.active && !assignedIds.has(employee.id)) };
}
