"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { credentialsSchema } from "@/lib/validation";
import { createSession, deleteSession } from "@/lib/session";
import { createCrewPulseClient } from "@/lib/cp-db";
import { AccountStatus } from "@/lib/account-status";

export type FormState = { error?: string; success?: string; inviteUrl?: string };

function readText(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

export async function signIn(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const credentials = credentialsSchema.safeParse({
    username: readText(formData, "username"),
    pin: readText(formData, "pin"),
  });

  if (!credentials.success) {
    return { error: "Enter your username and PIN." };
  }

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !process.env.SESSION_SECRET) {
    return { error: "Sign-in is unavailable. Configure SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and SESSION_SECRET." };
  }
  const supabase = createCrewPulseClient();
  const { data, error } = await supabase.rpc("cp_sign_in_checked", {
    p_username: credentials.data.username,
    p_pin: credentials.data.pin,
  });
  if (error) {
    console.error("Unable to check cp_user credentials:", error.code);
    return { error: error.code === "PGRST202"
      ? "Sign-in is unavailable. Apply the case-insensitive sign-in migration."
      : "Sign-in is temporarily unavailable. Please try again." };
  }
  const users = z.array(z.object({ id: z.number().int().safe().positive(), status: z.number().nullable() })).safeParse(data);
  if (!users.success) {
    console.error("Invalid cp_user account data:", users.error.message);
    return { error: "Sign-in is temporarily unavailable. Please try again." };
  }
  if (users.data.length !== 1 || users.data[0].status !== AccountStatus.Active) {
    return { error: "Unable to sign in with that username and PIN." };
  }
  await createSession(users.data[0].id);

  const destination = readText(formData, "next");
  redirect(destination.startsWith("/") && !destination.startsWith("//") && !/[\\\x00-\x1f]/.test(destination) ? destination : "/dashboard");
}

export async function requestPasswordReset(): Promise<FormState> {
  return { error: "PIN recovery is not available yet." };
}

export async function updatePassword(): Promise<FormState> {
  return { error: "PIN recovery is not available yet." };
}

export async function acceptInvitation(): Promise<FormState> {
  return { error: "Invitations are not available for PIN accounts." };
}

export async function signOut() {
  await deleteSession();
  redirect("/login");
}
