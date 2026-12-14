import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/authorization";
import { getSupport } from "@/lib/support";
import { SupportWorkspace } from "@/components/support-workspace";

export default async function SupportManagementPage() {
  const workspace = await requireWorkspace();
  if (!workspace.current || !workspace.user.is_global_admin || !workspace.current.permissions.includes("support.manage")) notFound();
  const data = await getSupport(workspace, true);
  return <SupportWorkspace data={data} admin canCreate={false}
    canRespond={workspace.current.permissions.includes("support.respond")}
    actorId={workspace.user.id} storeId={workspace.current.store.id} from="/settings" />;
}
