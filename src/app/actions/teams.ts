"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import { createCrewPulseClient, readPages } from "@/lib/cp-db";
import { getSession, selectedStoreCookie } from "@/lib/session";

const id = z.number().int().safe().positive();
const details = {
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500),
};
const inputSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("create"), ...details, color: z.string().regex(/^#[0-9a-f]{6}$/i),
    icon: z.string().max(500), leaderId: id }),
  z.object({ operation: z.literal("edit"), teamId: id, ...details,
    color: z.string().max(7).nullable(), icon: z.string().max(500).nullable() }),
  z.object({ operation: z.literal("deactivate"), teamId: id }),
  z.object({ operation: z.literal("reactivate"), teamId: id }),
  z.object({ operation: z.literal("assign_leader"), teamId: id, leaderId: id }),
  z.object({ operation: z.enum(["add_members", "remove_members"]), teamId: id,
    userIds: z.array(id).min(1).max(100).refine((ids) => new Set(ids).size === ids.length) }),
  z.object({ operation: z.literal("add_direct_reports"), teamId: id }),
]);

export async function manageTeam(input: unknown): Promise<{ error?: string; success?: string; teamId?: number }> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { error: "Enter valid team details and distinct member selections." };
  const session = await getSession();
  if (!session) return { error: "Sign in to manage teams." };
  const db = createCrewPulseClient();
  const memberships = await readPages(z.object({ store_id: id, is_primary: z.boolean().nullable() }).array(),
    (start, end) => db.from("cp_store_user").select("store_id,is_primary")
      .eq("user_id", session.userId).eq("is_active", true).order("store_id").range(start, end),
    "store memberships");
  const selected = (await cookies()).get(selectedStoreCookie)?.value;
  const store = memberships.find((membership) => String(membership.store_id) === selected)
    ?? memberships.find((membership) => membership.is_primary) ?? memberships[0];
  if (!store) return { error: "You must have an active store membership." };
  const change = parsed.data;
  const { data: result, error } = change.operation === "reactivate"
    ? await db.rpc("cp_reactivate_team_checked", {
      p_actor_id: session.userId, p_store_id: store.store_id, p_team_id: change.teamId,
    })
    : await db.rpc("cp_manage_team_checked", {
    p_actor_id: session.userId,
    p_store_id: store.store_id,
    p_operation: change.operation,
    p_team_id: "teamId" in change ? change.teamId : null,
    p_data: {
      ...("name" in change ? { name: change.name, description: change.description, color: change.color, icon: change.icon } : {}),
      ...("leaderId" in change ? { leader_id: change.leaderId } : {}),
      ...("userIds" in change ? { user_ids: change.userIds } : {}),
    },
    });
  if (error) {
    if (error.code === "PGRST202") return { error: change.operation === "reactivate"
      ? "Team reactivation is not installed. Apply the team reactivation migration."
      : "Team management is not installed. Apply the team management migration." };
    const expected = ["not authorized", "not found in the selected store", "eligible store membership",
      "management scope or rank", "leader cannot be removed", "team with this name already exists",
      "valid team", "Choose", "active leader in the same store"];
    if (expected.some((message) => error.message.includes(message))) return { error: error.message };
    console.error("Unable to manage team:", error.code);
    return { error: "The team change could not be saved." };
  }
  revalidatePath("/teams", "layout");
  return { success: "Team change saved.", teamId: typeof result === "number" ? result : undefined };
}
