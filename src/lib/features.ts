export const featureKeys = ["overview", "tasks", "approvals", "employees", "teams", "training", "time_off", "events",
  "communication", "recognition", "reports", "achievements", "rewards_shop", "settings"] as const;
export type FeatureKey = typeof featureKeys[number];
export const featureStates = ["enabled", "coming_soon", "hidden", "admin_preview"] as const;
export type FeatureState = typeof featureStates[number];
export type FeatureConfig = Record<FeatureKey, FeatureState>;
export type FeatureVisibility = Record<FeatureKey, "available" | "coming_soon" | "hidden">;

export function featureAccess(state: FeatureState, globalAdmin: boolean, canPreview: boolean): boolean {
  return state === "enabled" || (state === "admin_preview" && globalAdmin && canPreview);
}

export function visibleFeatures(config: FeatureConfig, globalAdmin: boolean, canPreview: boolean): FeatureVisibility {
  const result: FeatureVisibility = { overview: "hidden", tasks: "hidden", approvals: "hidden", employees: "hidden",
    teams: "hidden", training: "hidden", time_off: "hidden", events: "hidden", communication: "hidden",
    recognition: "hidden", reports: "hidden", achievements: "hidden", rewards_shop: "hidden", settings: "hidden" };
  for (const key of featureKeys) result[key] = featureAccess(config[key], globalAdmin, canPreview) ? "available"
    : config[key] === "coming_soon" ? "coming_soon" : "hidden";
  return result;
}
