import { AppShell } from "@/components/app-shell";
import { PermissionProvider } from "@/components/permission-context";
import { requireWorkspace } from "@/lib/authorization";
import { assignedTasksInstalled, getAssignedTaskNotifications } from "@/lib/assigned-tasks";
import { getPermissionCatalog } from "@/lib/role-management";
import { getTrainingNotifications } from "@/lib/training";
import { getV1Settings } from "@/lib/v1-settings";
import { featureKeys, visibleFeatures } from "@/lib/features";
import { getSupportCounts } from "@/lib/support";

export default async function AuthenticatedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const workspace = await requireWorkspace();
  const config = workspace.current ? await getV1Settings(workspace.user.id, workspace.current.store.id) : null;
  const features = config ? visibleFeatures(config.features, workspace.user.is_global_admin,
    workspace.current?.permissions.includes("features.preview") ?? false) : null;
  const debugCatalog = process.env.NODE_ENV === "development" ? await getPermissionCatalog() : null;
  let trainingNotifications: Awaited<ReturnType<typeof getTrainingNotifications>> = null;
  let trainingNotificationsError = false;
  let taskNotifications: Awaited<ReturnType<typeof getAssignedTaskNotifications>> = null;
  let taskNotificationsError = false;
  let supportCounts: Awaited<ReturnType<typeof getSupportCounts>> | null = null;
  if (workspace.current) {
    try { supportCounts = await getSupportCounts(workspace); }
    catch (error) { console.error("Unable to load support counts:", error); }
  }
  if (features?.training === "available") {
    try {
      trainingNotifications = await getTrainingNotifications(workspace);
    } catch (error) {
      console.error("Unable to load training notifications:", error);
      trainingNotificationsError = Boolean(workspace.current);
    }
  }
  if ((features?.tasks === "available" || features?.approvals === "available") &&
    workspace.current?.permissions.some((permission) => ["tasks.view", "tasks.verify", "tasks.verify_all"].includes(permission))) {
    try {
      if (await assignedTasksInstalled(workspace.current.store.id)) {
        taskNotifications = await getAssignedTaskNotifications(workspace);
      }
    } catch (error) {
      console.error("Unable to load task notifications:", error);
      taskNotificationsError = true;
    }
  }

  return (
    <PermissionProvider workspace={workspace} debugCatalog={debugCatalog}>
      <AppShell features={features} previewOnly={workspace.user.is_global_admin && config
        ? featureKeys.filter((key) => config.features[key] === "admin_preview") : []}
        theme={config?.preferences.theme ?? null} supportCounts={supportCounts} trainingNotifications={trainingNotifications} trainingNotificationsError={trainingNotificationsError}
        taskNotifications={taskNotifications} taskNotificationsError={taskNotificationsError}>{children}</AppShell>
    </PermissionProvider>
  );
}
