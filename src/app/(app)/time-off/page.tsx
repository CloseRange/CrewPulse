import { TimeOffWorkspace } from "@/components/time-off-workspace";
import { requireWorkspace } from "@/lib/authorization";
import { getTimeOff } from "@/lib/time-off";

export default async function TimeOffPage({ searchParams }: { searchParams: Promise<{ view?: string; create?: string }> }) {
  const workspace = await requireWorkspace();
  if (!workspace.current) return <p>Select an active store to view time off.</p>;
  const params = await searchParams;
  return <TimeOffWorkspace key={`${workspace.current.store.id}:${workspace.user.id}:${params.view ?? ""}:${params.create ?? ""}`} data={await getTimeOff(workspace)}
    initialView={params.view === "store" ? "store" : "mine"} initialCreate={params.create === "1"} />;
}
