import "server-only";

import { requirePermission, requireWorkspace } from "@/lib/authorization";
import { navigation } from "@/lib/navigation";
import { requireFeature } from "@/lib/feature-access";

export async function requirePageAccess(path: string) {
  const item = navigation.find((entry) => entry.href === path);
  if (!item) throw new Error(`No navigation access rule for ${path}.`);
  const workspace = item.requirement ? await requirePermission(item.requirement) : await requireWorkspace();
  await requireFeature(workspace, item.feature);
  return workspace;
}
