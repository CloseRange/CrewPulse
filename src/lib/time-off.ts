import "server-only";
import { z } from "zod";
import { createCrewPulseClient } from "@/lib/cp-db";
import type { WorkspaceContext } from "@/lib/authorization";

const requestSchema = z.object({
  id: z.number().int().safe().positive(), userId: z.number().int().safe().positive(), name: z.string(),
  startDate: z.iso.date(), endDate: z.iso.date(), submittedAt: z.string(), submittedDate: z.iso.date(), shortNotice: z.boolean(), isMine: z.boolean(),
});
const dataSchema = z.object({ today: z.iso.date(), noticeDays: z.number().int(), canViewStore: z.boolean(),
  canManagePolicy: z.boolean(), requests: z.array(requestSchema) });

export async function getTimeOff(workspace: WorkspaceContext) {
  if (!workspace.current) throw new Error("An active store is required.");
  const result = await createCrewPulseClient().rpc("cp_time_off_view_checked", {
    p_actor: workspace.user.id, p_store: workspace.current.store.id,
  });
  if (result.error) {
    console.error("Unable to load time-off requests:", result.error.code);
    throw new Error(result.error.code === "PGRST202"
      ? "Time off is not installed. Apply the time-off migration."
      : "Unable to load time-off requests.");
  }
  return dataSchema.parse(result.data);
}
export type TimeOffData = z.infer<typeof dataSchema>;
