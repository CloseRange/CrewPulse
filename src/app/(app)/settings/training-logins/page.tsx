import { requireWorkspace } from "@/lib/authorization";
import { getTrainingLogins } from "@/lib/training-logins";
import { TrainingLogins } from "@/components/training-logins";

export default async function TrainingLoginsPage() {
  const workspace = await requireWorkspace();
  if (!workspace.current) return <p>An active store membership is required.</p>;
  const logins = await getTrainingLogins(workspace);
  return <TrainingLogins key={`${workspace.user.id}:${workspace.current.store.id}`}
    actorId={workspace.user.id} storeId={workspace.current.store.id} storeName={workspace.current.store.name ?? "Selected store"} logins={logins} />;
}
