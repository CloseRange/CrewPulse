import { AppShell } from "@/components/app-shell";
import { PermissionProvider } from "@/components/permission-context";
import { requireWorkspace } from "@/lib/authorization";
import { assignedTasksInstalled, getAssignedTaskNotifications } from "@/lib/assigned-tasks";
import { getPermissionCatalog } from "@/lib/role-management";
import { getTrainingNotifications } from "@/lib/training";

export default async function AuthenticatedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const workspace = await requireWorkspace();
  const debugCatalog = process.env.NODE_ENV === "development" ? await getPermissionCatalog() : null;
  let trainingNotifications: Awaited<ReturnType<typeof getTrainingNotifications>> = null;
  let trainingNotificationsError = false;
  let taskNotifications: Awaited<ReturnType<typeof getAssignedTaskNotifications>> = null;
  let taskNotificationsError = false;
  try {
    trainingNotifications = await getTrainingNotifications(workspace);
  } catch (error) {
    console.error("Unable to load training notifications:", error);
    trainingNotificationsError = Boolean(workspace.current);
  }
  if (workspace.current?.permissions.some((permission) => ["tasks.view", "tasks.verify", "tasks.verify_all"].includes(permission))) {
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
      <AppShell trainingNotifications={trainingNotifications} trainingNotificationsError={trainingNotificationsError}
        taskNotifications={taskNotifications} taskNotificationsError={taskNotificationsError}>{children}</AppShell>
    </PermissionProvider>
  );
}
