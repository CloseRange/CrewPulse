"use server";

import type { FormState } from "@/app/actions/auth";

export async function createOrganization(): Promise<FormState> {
  return { error: "Organization creation is not available for PIN accounts." };
}

export async function createTeam(): Promise<FormState> {
  return { error: "Team creation is not available yet." };
}

export async function createInvitation(): Promise<FormState> {
  return { error: "Invitations are not available for PIN accounts." };
}
