import "server-only";
import { cache } from "react";
import { z } from "zod";
import { createCrewPulseClient } from "@/lib/cp-db";
import type { WorkspaceContext } from "@/lib/authorization";

const item = z.object({
  id: z.number(), type: z.enum(["bug", "feature"]), title: z.string(), description: z.string(),
  steps: z.string(), expected: z.string(), benefit: z.string(),
  status: z.enum(["new", "under_review", "planned", "in_progress", "resolved", "closed"]),
  createdAt: z.string(), updatedAt: z.string(), unread: z.boolean(),
  employee: z.string().nullable(), store: z.string().nullable(), storeId: z.number().nullable(),
  priority: z.enum(["low", "normal", "high", "urgent"]).nullable(),
  version: z.string().nullable(), route: z.string().nullable(), browser: z.string().nullable(),
  os: z.string().nullable(), device: z.string().nullable(), fixVersion: z.string(), duplicateOf: z.number().nullable(),
  attachments: z.array(z.object({ id: z.number() })),
  responses: z.array(z.object({ body: z.string(), private: z.boolean(), createdAt: z.string() })),
  history: z.array(z.object({ status: z.string(), explanation: z.string(), createdAt: z.string() })),
  related: z.array(z.number()),
});
export type SupportItem = z.infer<typeof item>;

export async function getSupport(workspace: WorkspaceContext, admin: boolean) {
  if (!workspace.current) throw new Error("An active store is required.");
  const { data, error } = await createCrewPulseClient().rpc("cp_support_read_checked", {
    p_actor: workspace.user.id, p_store: workspace.current.store.id, p_admin: admin, p_id: null,
  });
  if (error) {
    console.error("Unable to load support submissions:", error.code);
    throw new Error(error.code === "PGRST202" ? "Apply the support migration." : "Unable to load support submissions.");
  }
  return z.array(item).parse(data);
}

export const getSupportCounts = cache(async (workspace: WorkspaceContext) => {
  if (!workspace.current) throw new Error("An active store is required.");
  const { data, error } = await createCrewPulseClient().rpc("cp_support_counts_checked", {
    p_actor: workspace.user.id, p_store: workspace.current.store.id,
  });
  if (error) {
    console.error("Unable to load support notifications:", error.code);
    throw new Error("Unable to load support notifications.");
  }
  return { ...z.object({ unread: z.number().int().nonnegative(), new: z.number().int().nonnegative() }).parse(data),
    actorId: workspace.user.id, storeId: workspace.current.store.id };
});
