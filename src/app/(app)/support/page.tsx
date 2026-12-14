import { requireWorkspace } from "@/lib/authorization";
import { getSupport } from "@/lib/support";
import { SupportWorkspace } from "@/components/support-workspace";

export default async function SupportPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const workspace = await requireWorkspace();
  if (!workspace.current) return <p>An active store membership is required.</p>;
  if (workspace.current.role && !workspace.current.permissions.includes("support.view_own")) return <p>You do not have access to support submissions.</p>;
  const data = await getSupport(workspace, false);
  const { from } = await searchParams;
  return <SupportWorkspace data={data} admin={false} canCreate={!workspace.current.role || workspace.current.permissions.includes("support.create")}
    canRespond={false} actorId={workspace.user.id} storeId={workspace.current.store.id} from={from ?? "/support"} />;
}
