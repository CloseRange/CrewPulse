import { AppShell } from "@/components/app-shell";
import { PermissionProvider } from "@/components/permission-context";
import { requireWorkspace } from "@/lib/authorization";
import { getPermissionCatalog } from "@/lib/role-management";

export default async function AuthenticatedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const workspace = await requireWorkspace();
  const debugCatalog = process.env.NODE_ENV === "development" ? await getPermissionCatalog() : null;

  return (
    <PermissionProvider workspace={workspace} debugCatalog={debugCatalog}>
      <AppShell>{children}</AppShell>
    </PermissionProvider>
  );
}
