import "server-only";

import { requirePermission, requireWorkspace } from "@/lib/authorization";
import { navigation } from "@/lib/navigation";

export async function requirePageAccess(path: string) {
  const item = navigation.find((entry) => entry.href === path);
  if (!item) throw new Error(`No navigation access rule for ${path}.`);
  return item.requirement ? requirePermission(item.requirement) : requireWorkspace();
}
