import { AssignedTaskApprovals } from "@/components/assigned-task-approvals";
import { assignedTasksInstalled, getAssignedTaskWorkspace } from "@/lib/assigned-tasks";
import { requirePageAccess } from "@/lib/page-access";

export default async function ApprovalsPage() {
  const workspace = await requirePageAccess("/approvals");
  if (!workspace.current) return <p>Select an active store to review tasks.</p>;
  if (!await assignedTasksInstalled(workspace.current.store.id)) return <p role="alert">Assigned Tasks are not installed. Apply the Assigned Tasks migration.</p>;
  return <AssignedTaskApprovals data={await getAssignedTaskWorkspace(workspace)} />;
}
