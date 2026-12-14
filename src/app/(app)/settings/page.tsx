import { SettingsWorkspace } from "@/components/settings-workspace";
import { requireWorkspace } from "@/lib/authorization";
import { getStoreSettings, getV1Settings } from "@/lib/v1-settings";
import { visibleFeatures } from "@/lib/features";
import { getSupportCounts } from "@/lib/support";

export default async function SettingsPage() {
  const workspace = await requireWorkspace();
  if (!workspace.current) return <p>Your account has no active store memberships.</p>;
  const data = await getV1Settings(workspace.user.id, workspace.current.store.id);
  const store = workspace.current.permissions.includes("stores.settings") ? await getStoreSettings(workspace.current.store.id) : null;
  const features = workspace.user.is_global_admin && workspace.current.permissions.includes("features.manage") ? data.features : null;
  const supportCounts = workspace.user.is_global_admin && workspace.current.permissions.includes("support.manage")
    ? await getSupportCounts(workspace) : null;
  return <SettingsWorkspace key={`${workspace.user.id}:${workspace.current.store.id}`} workspace={workspace}
    preferences={data.preferences} application={data.application} features={features} store={store}
    visibility={visibleFeatures(data.features, workspace.user.is_global_admin, workspace.current.permissions.includes("features.preview"))}
    supportNewCount={supportCounts?.new ?? 0} />;
}
