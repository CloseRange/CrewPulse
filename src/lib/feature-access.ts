import "server-only";
import { notFound } from "next/navigation";
import { featureAccess, type FeatureKey } from "@/lib/features";
import type { WorkspaceContext } from "@/lib/authorization";
import { getV1Settings } from "@/lib/v1-settings";

export async function canUseFeature(workspace: WorkspaceContext, key: FeatureKey) {
  if (key === "overview" || key === "settings") return true;
  if (!workspace.current) return false;
  const settings = await getV1Settings(workspace.user.id, workspace.current.store.id);
  return featureAccess(settings.features[key], workspace.user.is_global_admin,
    workspace.current.permissions.includes("features.preview"));
}

export async function requireFeature(workspace: WorkspaceContext, key: FeatureKey) {
  if (!await canUseFeature(workspace, key)) notFound();
}
