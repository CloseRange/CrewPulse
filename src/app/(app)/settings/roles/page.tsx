import { PageHeading } from "@/components/page-heading";
import { RolePermissionsEditor } from "@/components/role-permissions-editor";
import { requirePermission } from "@/lib/authorization";
import { getRoleCatalog } from "@/lib/role-management";

export default async function RolesPage() {
  const workspace = await requirePermission({ any: ["roles.view", "roles.manage_permissions"] });
  const catalog = await getRoleCatalog();
  return (
    <>
      <PageHeading eyebrow="ADMINISTRATION" title="Roles & permissions"
        description="Roles are global. Changes affect every store." />
      <RolePermissionsEditor catalog={catalog} workspace={workspace} />
    </>
  );
}
