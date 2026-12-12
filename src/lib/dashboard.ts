import "server-only";
import { z } from "zod";
import type { WorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient } from "@/lib/cp-db";

export async function getDashboardIdentity(workspace: WorkspaceContext) {
  if (!workspace.current) throw new Error("An active store is required.");
  const db = createCrewPulseClient();
  const [store, member, user] = await Promise.all([
    db.from("cp_store").select("timezone").eq("id", workspace.current.store.id).single(),
    db.from("cp_store_user").select("applause_points").eq("store_id", workspace.current.store.id)
      .eq("user_id", workspace.user.id).eq("is_active", true).single(),
    db.from("cp_user").select("crew_credits").eq("id", workspace.user.id).eq("status", 1).single(),
  ]);
  if (store.error || member.error || user.error) throw new Error("Unable to load your store or balances.");
  const timezone = z.object({ timezone: z.string().min(1) }).parse(store.data).timezone;
  const applause = z.object({ applause_points: z.number().nullable() }).parse(member.data).applause_points;
  const credits = z.object({ crew_credits: z.number().nullable() }).parse(user.data).crew_credits;
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "2-digit", hourCycle: "h23" }).format(now));
  const date = new Intl.DateTimeFormat("en-US", { timeZone: timezone, dateStyle: "full" }).format(now);
  return { timezone, applause, credits, date, greeting: hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening" };
}

export async function getUpcomingEvents(workspace: WorkspaceContext) {
  if (!workspace.current) throw new Error("An active store is required.");
  const result = await createCrewPulseClient().rpc("cp_dashboard_upcoming_events_checked", {
    p_actor: workspace.user.id, p_store: workspace.current.store.id, p_limit: 5,
  });
  if (result.error) {
    if (result.error.code === "PGRST202") throw new Error("Apply the dashboard upcoming events migration.");
    throw new Error(`Unable to load upcoming events: ${result.error.message}`);
  }
  return z.array(z.object({ id: z.number().int().safe().positive(), date: z.iso.date(), title: z.string() })).parse(result.data);
}
