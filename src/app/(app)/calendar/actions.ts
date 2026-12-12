"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getWorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient } from "@/lib/cp-db";
import { teamIcons } from "@/lib/team-icons";
import { canUseFeature } from "@/lib/feature-access";

const id = z.number().int().safe().positive();
const input = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("save"), eventId: id.nullable(), date: z.iso.date(),
    title: z.string().trim().min(1).max(150), description: z.string().max(5000),
    icon: z.string().refine((value) => Object.hasOwn(teamIcons, value)),
    color: z.string().regex(/^#[0-9a-f]{6}$/i) }),
  z.object({ operation: z.literal("delete"), eventId: id }),
]);
export async function calendarAction(value: unknown): Promise<{ error?: string; success?: string }> {
  const parsed = input.safeParse(value);
  if (!parsed.success) return { error: "Enter valid event details." };
  const workspace = await getWorkspaceContext();
  if (!workspace?.current) return { error: "Sign in with an active store membership." };
  if (!await canUseFeature(workspace, "events")) return { error: "Events are unavailable." };
  const common = { p_actor: workspace.user.id, p_store: workspace.current.store.id };
  const change = parsed.data;
  const db = createCrewPulseClient();
  const result = change.operation === "save"
    ? await db.rpc("cp_calendar_event_save_checked", { ...common, p_event: change.eventId, p_date: change.date,
      p_title: change.title, p_description: change.description, p_icon: change.icon, p_color: change.color })
    : await db.rpc("cp_calendar_event_delete_checked", { ...common, p_event: change.eventId });
  if (result.error) {
    console.error("Unable to change calendar event:", result.error.code);
    return { error: result.error.code === "23505" ? "This day already has an event. Edit or delete it instead."
      : result.error.code === "PGRST202" ? "Apply the calendar event appearance migration first."
      : "Unable to save the event. Check your access and try again." };
  }
  revalidatePath("/calendar");
  revalidatePath("/dashboard");
  return { success: "Calendar updated." };
}
