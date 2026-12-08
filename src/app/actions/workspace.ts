"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { getWorkspaceContext } from "@/lib/authorization";
import { selectedStoreCookie } from "@/lib/session";

export async function selectStore(storeId: number): Promise<{ error?: string }> {
  const context = await getWorkspaceContext();
  if (!context || !Number.isSafeInteger(storeId) || !context.memberships.some((membership) => membership.store.id === storeId)) {
    return { error: "You do not have access to that store." };
  }
  (await cookies()).set(selectedStoreCookie, String(storeId), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 8,
  });
  revalidatePath("/", "layout");
  return {};
}
