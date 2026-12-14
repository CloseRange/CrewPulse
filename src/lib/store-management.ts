import "server-only";

import { z } from "zod";
import type { WorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient, readPages } from "@/lib/cp-db";
import { getAssignableRoles, getPermissionCatalog } from "@/lib/role-management";

export async function getTransferOptions(workspace: WorkspaceContext) {
  const current = workspace.current;
  if (!current || !current.permissions.includes("stores.manage_memberships")) return null;
  const db = createCrewPulseClient();
  const [stores, catalog] = await Promise.all([
    readPages(z.array(z.object({ id: z.number().int().safe().positive(), name: z.string().nullable(), number: z.string().nullable() })),
      (start, end) => db.from("cp_store").select("id,name,number").order("name").order("id").range(start, end), "destination stores"),
    getPermissionCatalog(),
  ]);
  return {
    stores: stores.filter((store) => store.id !== current.store.id),
    roles: current.role ? getAssignableRoles(catalog, current.role.id) : [],
  };
}
