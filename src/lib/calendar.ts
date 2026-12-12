import "server-only";
import { z } from "zod";
import type { WorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient } from "@/lib/cp-db";

const id = z.number().int().safe().positive();
const calendarSchema = z.object({
  month: z.iso.date(), today: z.iso.date(), canViewStore: z.boolean(), canManageEvents: z.boolean(),
  events: z.array(z.object({ id, date: z.iso.date(), title: z.string(), description: z.string(),
    icon: z.string(), color: z.string().regex(/^#[0-9a-f]{6}$/i) })),
  requests: z.array(z.object({ id, startDate: z.iso.date(), endDate: z.iso.date(), isMine: z.boolean(), name: z.string() })),
});

export async function getCalendar(workspace: WorkspaceContext, month: string | null) {
  if (!workspace.current) throw new Error("An active store is required.");
  const result = await createCrewPulseClient().rpc("cp_calendar_view_checked", {
    p_actor: workspace.user.id, p_store: workspace.current.store.id, p_month: month,
  });
  if (result.error) {
    console.error("Unable to load calendar:", result.error.code);
    throw new Error(result.error.code === "PGRST202"
      ? "Calendar is not installed. Apply the calendar migration after the time-off migration."
      : "Unable to load the calendar.");
  }
  const parsed = calendarSchema.safeParse(result.data);
  if (!parsed.success) {
    console.error("Unexpected calendar response:", parsed.error.message);
    throw new Error("Unable to load calendar data. Check that the calendar event appearance migration is installed.");
  }
  return parsed.data;
}
export type CalendarData = z.infer<typeof calendarSchema>;
