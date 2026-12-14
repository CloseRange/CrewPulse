import { notFound } from "next/navigation";
import { EmployeeManagement } from "@/components/employee-management";
import { getEmployeeDirectory, getEmployeeMemberships } from "@/lib/employees";
import { requireWorkspace } from "@/lib/authorization";
import { hasPermission } from "@/lib/permissions";
import { getTeamDirectory } from "@/lib/teams";
import { getProfileTraining } from "@/lib/profile-training";
import { canUseFeature, requireFeature } from "@/lib/feature-access";
import { getTransferOptions } from "@/lib/store-management";
import "./employee-profile.css";

export default async function EmployeeProfilePage({ params }: PageProps<"/employees/[membershipId]">) {
  const workspace = await requireWorkspace();
  await requireFeature(workspace, "employees");
  const { membershipId } = await params;
  if (!/^[1-9]\d*$/.test(membershipId) || !Number.isSafeInteger(Number(membershipId))) notFound();
  const canViewEmployees = hasPermission(workspace.current?.permissions ?? [], "employees.view");
  if (!workspace.current || (!canViewEmployees && Number(membershipId) !== workspace.user.id)) notFound();
  const directory = await getEmployeeDirectory(workspace);
  const employee = directory.employees.find((item) => item.id === Number(membershipId));
  if (!employee) notFound();
  const [memberships, teamDirectory, training, transferOptions] = await Promise.all([
    getEmployeeMemberships(workspace, employee, directory),
    hasPermission(workspace.current.permissions, "teams.view") && await canUseFeature(workspace, "teams") ? getTeamDirectory(workspace) : null,
    await canUseFeature(workspace, "training") ? getProfileTraining(workspace, employee, directory) : null,
    employee.canManage && employee.isActive ? getTransferOptions(workspace) : null,
  ]);
  const teams = teamDirectory?.teams.map((team) => ({
    id: team.id, name: team.name, icon: team.icon, color: team.color, isActive: team.isActive,
    leaderId: team.leaderId, canManage: team.canManage, member: team.members.some((person) => person.id === employee.id),
  })) ?? null;
  const visibleDirectory = canViewEmployees ? directory : { ...directory, employees: [employee], assignableRoles: [] };
  return <EmployeeManagement employee={employee} directory={visibleDirectory} workspace={workspace} memberships={memberships} teams={teams} training={training} transferOptions={transferOptions} />;
}
