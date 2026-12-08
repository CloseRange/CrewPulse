import { WorkspacePreview } from "@/components/workspace-preview";
import { requirePermission } from "@/lib/authorization";

export default async function NewOrganizationPage() {
  await requirePermission({ permission: "stores.create" });
  return <WorkspacePreview section="organization" />;
}
