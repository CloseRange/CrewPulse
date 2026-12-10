import { AssignedTaskWorkspaceView } from "@/components/assigned-task-workspace";
import { assignedTasksInstalled, getAssignedTaskWorkspace } from "@/lib/assigned-tasks";
import { getCleaningPool } from "@/lib/cleaning-pool";
import { requirePageAccess } from "@/lib/page-access";

export default async function TasksPage() {
  const workspace = await requirePageAccess("/tasks");
  if (!workspace.current) return <p>Select an active store to view tasks.</p>;
  if (!await assignedTasksInstalled(workspace.current.store.id)) return <p role="alert">Assigned Tasks are not installed. Apply the Assigned Tasks migration.</p>;
  const [data, cleaning] = await Promise.all([getAssignedTaskWorkspace(workspace), getCleaningPool(workspace)]);
  return <AssignedTaskWorkspaceView data={data} cleaning={cleaning} />;
}
