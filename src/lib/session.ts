import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

const cookieName = "crewpulse_session";
const sessionLifetime = 60 * 60 * 8;
export const selectedStoreCookie = "crewpulse_store";

function signature(payload: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("Set SESSION_SECRET to enable sign-in.");
  return createHmac("sha256", secret).update(payload).digest();
}

export async function createSession(userId: number) {
  const payload = Buffer.from(JSON.stringify({
    userId,
    expires: Date.now() + sessionLifetime * 1000,
  })).toString("base64url");
  const token = `${payload}.${signature(payload).toString("base64url")}`;
  const cookieStore = await cookies();
  cookieStore.delete(selectedStoreCookie);
  cookieStore.set(cookieName, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: sessionLifetime,
  });
}

export async function getSession() {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || !/^[A-Za-z0-9_-]+$/.test(parts[1])) return null;
  const actual = Buffer.from(parts[1], "base64url");
  const expected = signature(parts[0]);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (
    typeof payload !== "object" || payload === null ||
    !("userId" in payload) || typeof payload.userId !== "number" || !Number.isSafeInteger(payload.userId) || payload.userId <= 0 ||
    !("expires" in payload) || typeof payload.expires !== "number" || payload.expires <= Date.now()
  ) return null;
  return { userId: payload.userId };
}

export async function deleteSession() {
  const cookieStore = await cookies();
  cookieStore.delete(cookieName);
  cookieStore.delete(selectedStoreCookie);
}
