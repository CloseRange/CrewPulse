import { AssignedTaskWorkspaceView } from "@/components/assigned-task-workspace";
import { assignedTasksInstalled, getAssignedTaskWorkspace } from "@/lib/assigned-tasks";
import { getCleaningPool } from "@/lib/cleaning-pool";
import { requirePageAccess } from "@/lib/page-access";

export default async function TasksPage({ searchParams }: {
  searchParams: Promise<{ assignment?: string; view?: string; create?: string }>;
}) {
  const workspace = await requirePageAccess("/tasks");
  if (!workspace.current) return <p>Select an active store to view tasks.</p>;
  if (!await assignedTasksInstalled(workspace.current.store.id)) return <p role="alert">Assigned Tasks are not installed. Apply the Assigned Tasks migration.</p>;
  const [data, cleaning] = await Promise.all([getAssignedTaskWorkspace(workspace), getCleaningPool(workspace)]);
  const params = await searchParams;
  const assignment = typeof params.assignment === "string" && /^[1-9]\d*$/.test(params.assignment)
    ? Number(params.assignment) : null;
  return <AssignedTaskWorkspaceView key={`${data.storeId}:${data.actorId}:${params.assignment ?? ""}:${params.view ?? ""}:${params.create ?? ""}`}
    data={data} cleaning={cleaning} initialAssignment={Number.isSafeInteger(assignment) ? assignment : null}
    initialView={params.view} initialCreate={params.create === "1"} />;
}
