import { TrainingWorkspaceView } from "@/components/training-workspace";
import { getTrainingWorkspace } from "@/lib/training";
import { requirePageAccess } from "@/lib/page-access";
import { canUseFeature } from "@/lib/feature-access";

export default async function TrainingPage({ searchParams }: {
  searchParams: Promise<{ assignment?: string; view?: string }>;
}) {
  const workspace = await requirePageAccess("/training");
  if (!workspace.current) return <p>Select an active store to view training.</p>;
  const training = await getTrainingWorkspace(workspace);
  const params = await searchParams;
  const assignment = typeof params.assignment === "string" && /^[1-9]\d*$/.test(params.assignment)
    ? Number(params.assignment) : null;
  return <TrainingWorkspaceView key={`${training.storeId}:${training.actorId}:${params.assignment ?? ""}:${params.view ?? ""}`} data={training}
    initialAssignment={Number.isSafeInteger(assignment) ? assignment : null} initialView={params.view}
    employeesAvailable={await canUseFeature(workspace, "employees")} />;
}
