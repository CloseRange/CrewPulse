import { z } from "zod";

export const credentialsSchema = z.object({
  username: z.string().trim().min(1).max(200),
  pin: z.string().min(1).max(200),
});

export const emailSchema = z.object({
  email: z.email(),
});

export const passwordSchema = z
  .object({
    password: z.string().min(8),
    confirmPassword: z.string().min(8),
  })
  .refine((value) => value.password === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

export const organizationSchema = z.object({
  name: z.string().trim().min(2).max(100),
  firstStoreName: z.string().trim().min(2).max(100),
});

export const teamSchema = z.object({
  storeId: z.uuid(),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).optional(),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
});
