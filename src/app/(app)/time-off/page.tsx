import { TimeOffWorkspace } from "@/components/time-off-workspace";
import { requireWorkspace } from "@/lib/authorization";
import { getTimeOff } from "@/lib/time-off";
import { requireFeature } from "@/lib/feature-access";

export default async function TimeOffPage({ searchParams }: { searchParams: Promise<{ view?: string; create?: string; settings?: string }> }) {
  const workspace = await requireWorkspace();
  await requireFeature(workspace, "time_off");
  if (!workspace.current) return <p>Select an active store to view time off.</p>;
  const params = await searchParams;
  return <TimeOffWorkspace key={`${workspace.current.store.id}:${workspace.user.id}:${params.view ?? ""}:${params.create ?? ""}:${params.settings ?? ""}`} data={await getTimeOff(workspace)}
    initialView={params.view === "store" ? "store" : "mine"} initialCreate={params.create === "1"} initialSettings={params.settings === "1"} />;
}
