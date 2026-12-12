import "server-only";
import { cache } from "react";
import { z } from "zod";
import { createCrewPulseClient } from "@/lib/cp-db";
import { featureStates } from "@/lib/features";

const response = z.object({
  features: z.object({ overview: z.literal("enabled"), settings: z.literal("enabled"),
    tasks: z.enum(featureStates), approvals: z.enum(featureStates), employees: z.enum(featureStates),
    teams: z.enum(featureStates), training: z.enum(featureStates), time_off: z.enum(featureStates), events: z.enum(featureStates),
    communication: z.enum(featureStates), recognition: z.enum(featureStates), reports: z.enum(featureStates),
    achievements: z.enum(featureStates), rewards_shop: z.enum(featureStates) }),
  preferences: z.object({ theme: z.enum(["system", "light", "dark"]), defaultStoreId: z.number().int().safe().positive().nullable() }),
  application: z.object({ name: z.string(), version: z.string(), releaseChannel: z.enum(["Development", "Beta", "Stable"]), releaseNotes: z.string() }),
});

export const getV1Settings = cache(async (actor: number, store: number) => {
  const result = await createCrewPulseClient().rpc("cp_v1_read_checked", { p_actor: actor, p_store: store });
  if (result.error) {
    console.error("Unable to load settings:", result.error.code);
    throw new Error(result.error.code === "PGRST202" ? "Apply the V1 settings and feature availability migration." : "Unable to load application settings.");
  }
  const parsed = response.parse(result.data);
  return parsed;
});

export async function getStoreSettings(store: number) {
  const result = await createCrewPulseClient().from("cp_store")
    .select("name,number,address,timezone,business_day_start,buisness_day_end").eq("id", store).single();
  if (result.error) throw new Error("Unable to load store settings.");
  return z.object({ name: z.string().nullable(), number: z.string().nullable(), address: z.string().nullable(),
    timezone: z.string(), business_day_start: z.string(), buisness_day_end: z.string().nullable() }).parse(result.data);
}
