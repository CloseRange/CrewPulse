import { TrainingWorkspaceView } from "@/components/training-workspace";
import { getTrainingWorkspace } from "@/lib/training";
import { requirePageAccess } from "@/lib/page-access";

export default async function TrainingPage() {
  const workspace = await requirePageAccess("/training");
  if (!workspace.current) return <p>Select an active store to view training.</p>;
  const training = await getTrainingWorkspace(workspace);
  return <TrainingWorkspaceView data={training} />;
}
