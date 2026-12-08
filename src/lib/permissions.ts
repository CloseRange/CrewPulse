import { isPermissionKey, type PermissionKey } from "./permission-keys";

export type PermissionRequirement =
  | { permission: PermissionKey }
  | { any: readonly PermissionKey[] }
  | { all: readonly PermissionKey[] };

export function hasPermission(granted: readonly PermissionKey[], permission: string): boolean {
  return isPermissionKey(permission) && granted.includes(permission);
}

export function hasAnyPermission(granted: readonly PermissionKey[], permissions: readonly string[]): boolean {
  return permissions.length > 0 && permissions.some((permission) => hasPermission(granted, permission));
}

export function hasAllPermissions(granted: readonly PermissionKey[], permissions: readonly string[]): boolean {
  return permissions.length > 0 && permissions.every((permission) => hasPermission(granted, permission));
}

export function meetsRequirement(granted: readonly PermissionKey[], requirement: PermissionRequirement): boolean {
  if ("permission" in requirement) return hasPermission(granted, requirement.permission);
  if ("any" in requirement) return hasAnyPermission(granted, requirement.any);
  return hasAllPermissions(granted, requirement.all);
}

export type HierarchyMember = { userId: number; leaderId: number | null };

export function subordinateIds(members: readonly HierarchyMember[], userId: number, directOnly = false): number[] {
  const result: number[] = [];
  const seen = new Set([userId]);
  const queue = [userId];
  while (queue.length) {
    const leader = queue.shift()!;
    for (const member of members) {
      if (member.leaderId !== leader || seen.has(member.userId)) continue;
      seen.add(member.userId);
      result.push(member.userId);
      if (!directOnly) queue.push(member.userId);
    }
  }
  return result;
}

export function wouldCreateReportingCycle(members: readonly HierarchyMember[], userId: number, leaderId: number | null): boolean {
  const leaders = new Map(members.map((member) => [member.userId, member.leaderId]));
  const seen = new Set<number>();
  let current = leaderId;
  while (current !== null) {
    if (current === userId || seen.has(current)) return true;
    seen.add(current);
    current = leaders.get(current) ?? null;
  }
  return false;
}

export function canAssignRole(input: {
  actorId: number;
  targetId: number;
  actorRank: number | null;
  currentRank: number | null;
  proposedRank: number | null;
  inManagementScope: boolean;
  actorPermissions: readonly PermissionKey[];
  proposedPermissions: readonly string[];
}): boolean {
  const { actorId, targetId, actorRank, currentRank, proposedRank, inManagementScope, actorPermissions, proposedPermissions } = input;
  return actorId !== targetId && inManagementScope &&
    actorRank !== null && currentRank !== null && proposedRank !== null &&
    currentRank < actorRank && proposedRank < actorRank &&
    hasPermission(actorPermissions, "employees.assign_role") &&
    proposedPermissions.every((permission) => hasPermission(actorPermissions, permission));
}
