import { NextResponse } from "next/server";
import { z } from "zod";
import { getWorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient } from "@/lib/cp-db";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = z.coerce.number().int().safe().positive().safeParse((await params).id);
  if (!id.success) return new NextResponse(null, { status: 404 });
  const workspace = await getWorkspaceContext();
  if (!workspace?.current) return new NextResponse(null, { status: 401 });
  const db = createCrewPulseClient();
  const result = await db.rpc("cp_support_attachment_checked", {
    p_actor: workspace.user.id, p_store: workspace.current.store.id, p_attachment: id.data,
  });
  if (result.error) {
    if (result.error.code === "P0001") return new NextResponse(null, { status: 404 });
    console.error("Unable to authorize support attachment:", result.error.code);
    return new NextResponse(null, { status: 500 });
  }
  const metadata = z.object({ path: z.string(), mime: z.enum(["image/jpeg", "image/png", "image/webp"]) }).parse(result.data);
  const file = await db.storage.from("cp-support-evidence").download(metadata.path);
  if (file.error || !file.data) {
    console.error("Unable to load support attachment:", file.error?.message);
    return new NextResponse(null, { status: 500 });
  }
  return new NextResponse(file.data, { headers: { "Content-Type": metadata.mime, "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin" } });
}
