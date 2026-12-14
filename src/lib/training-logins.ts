import "server-only";

import { z } from "zod";
import type { WorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient } from "@/lib/cp-db";

const row = z.object({
  user_id: z.number().int().safe().positive(), username: z.string().nullable(),
  first_name: z.string().nullable(), last_name: z.string().nullable(), training_password: z.string().nullable(),
});

export async function getTrainingLogins(workspace: WorkspaceContext) {
  if (!workspace.current) throw new Error("An active store membership is required.");
  const db = createCrewPulseClient();
  const rows: z.infer<typeof row>[] = [];
  for (let offset = 0; ; offset += 500) {
    const result = await db.rpc("cp_training_logins_read_checked", {
      p_actor: workspace.user.id, p_store: workspace.current.store.id,
    }).order("last_name").order("first_name").order("user_id").range(offset, offset + 499);
    if (result.error) {
      console.error("Unable to load training logins:", result.error.code);
      throw new Error(result.error.code === "PGRST202"
        ? "Apply the training logins migration to use this page."
        : "Unable to load training logins.");
    }
    const page = z.array(row).parse(result.data);
    rows.push(...page);
    if (page.length < 500) break;
  }
  return rows.map((person) => ({
    id: person.user_id,
    name: [person.first_name, person.last_name].filter(Boolean).join(" ") || "Crew member",
    username: person.username,
    password: person.training_password,
  }));
}

export type TrainingLogin = Awaited<ReturnType<typeof getTrainingLogins>>[number];
