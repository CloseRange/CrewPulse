import { z } from "zod";

export const checklistStepSchema = z.object({
  name: z.string().trim().min(1).max(150),
  instructions: z.string().max(5000),
  requiresPhoto: z.boolean(),
  responseType: z.enum(["checkbox", "yes_no", "text"]).default("checkbox"),
  expectedAnswer: z.boolean().nullable().default(null),
  photoCondition: z.enum(["never", "always", "yes", "no", "unexpected"]).optional(),
  explanationCondition: z.enum(["never", "always", "yes", "no", "unexpected"]).default("never"),
}).transform((step) => ({
  ...step,
  photoCondition: step.photoCondition ?? (step.requiresPhoto ? "always" as const : "never" as const),
  requiresPhoto: step.photoCondition === undefined ? step.requiresPhoto : step.photoCondition === "always",
})).refine((step) => (step.responseType === "yes_no" ||
  (step.expectedAnswer === null && ["never", "always"].includes(step.photoCondition) &&
    ["never", "always"].includes(step.explanationCondition))) &&
  (step.expectedAnswer !== null || (step.photoCondition !== "unexpected" && step.explanationCondition !== "unexpected")));

export type ChecklistStep = z.output<typeof checklistStepSchema>;
