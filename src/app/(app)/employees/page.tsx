import { EmployeeDirectoryView } from "@/components/employee-directory";
import { getEmployeeDirectory } from "@/lib/employees";
import { requirePageAccess } from "@/lib/page-access";

export default async function EmployeesPage() {
  const workspace = await requirePageAccess("/employees");
  const directory = await getEmployeeDirectory(workspace);
  return <EmployeeDirectoryView key={workspace.current?.store.id} directory={directory} workspace={workspace} />;
}
