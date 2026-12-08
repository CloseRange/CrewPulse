import Link from "next/link";
import { notFound } from "next/navigation";
import { EmployeeManagement } from "@/components/employee-management";
import { getEmployeeDirectory, getEmployeeMemberships } from "@/lib/employees";
import { requirePageAccess } from "@/lib/page-access";
import "./employee-profile.css";

export default async function EmployeeProfilePage({ params }: PageProps<"/employees/[membershipId]">) {
  const workspace = await requirePageAccess("/employees");
  const { membershipId } = await params;
  if (!/^[1-9]\d*$/.test(membershipId) || !Number.isSafeInteger(Number(membershipId))) notFound();
  const directory = await getEmployeeDirectory(workspace);
  const employee = directory.employees.find((item) => item.id === Number(membershipId));
  if (!employee) notFound();
  const memberships = await getEmployeeMemberships(workspace, employee);
  const initials = employee.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return (
    <div className="employee-profile">
      <Link className="employee-profile-back" href="/employees">← Back to employees</Link>
      <header className="employee-profile-hero">
        <div className="employee-profile-avatar" aria-hidden="true">{initials}</div>
        <div>
          <p className="employee-profile-eyebrow">Employee profile</p>
          <h1>{employee.name}</h1>
          <p className="employee-profile-hero-detail">{employee.roleName} <span aria-hidden="true">·</span> {workspace.current?.store.name ?? "Current store"}</p>
          {employee.canViewManagement && employee.username && <p className="employee-profile-hero-detail">Username: {employee.username}</p>}
        </div>
      </header>
      <EmployeeManagement employee={employee} directory={directory} workspace={workspace} memberships={memberships} />
    </div>
  );
}
