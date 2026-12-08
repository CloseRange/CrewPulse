import "server-only";

import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

export function createCrewPulseClient() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export async function readPages<T>(
  schema: z.ZodType<T[]>,
  query: (start: number, end: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
  label: string,
): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += 500) {
    const result = await query(offset, offset + 499);
    if (result.error) throw new Error(`Unable to load ${label}: ${result.error.message}`);
    const page = schema.parse(result.data);
    rows.push(...page);
    if (page.length < 500) return rows;
  }
}
