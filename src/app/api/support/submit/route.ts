import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse, userAgent } from "next/server";
import { z } from "zod";
import { getWorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient } from "@/lib/cp-db";
import { supportRoute } from "@/lib/support-route";

const maxPhoto = 5 * 1024 * 1024;
const maxBody = 3 * maxPhoto + 128 * 1024;
const fields = z.object({
  type: z.enum(["bug", "feature"]), title: z.string().trim().min(1).max(150),
  description: z.string().trim().min(1).max(10000), steps: z.string().max(5000),
  expected: z.string().max(5000), benefit: z.string().max(5000), route: z.string().max(100),
}).refine((value) => value.type !== "feature" || value.benefit.trim().length > 0);

function isImage(data: Uint8Array, type: string) {
  if (type === "image/jpeg") return data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  if (type === "image/png") return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((value, i) => data[i] === value);
  return type === "image/webp" && data.length >= 12 &&
    String.fromCharCode(...data.slice(0, 4)) === "RIFF" && String.fromCharCode(...data.slice(8, 12)) === "WEBP";
}

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== request.nextUrl.origin)
    return NextResponse.json({ error: "The request origin is not allowed." }, { status: 403 });
  const workspace = await getWorkspaceContext();
  if (!workspace?.current) return NextResponse.json({ error: "Sign in with an active store membership." }, { status: 401 });
  if (workspace.current.role && !workspace.current.permissions.includes("support.create"))
    return NextResponse.json({ error: "Support submission is not authorized." }, { status: 403 });
  if (!request.body) return NextResponse.json({ error: "Provide submission details." }, { status: 400 });
  const reader = request.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let total = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    total += part.value.byteLength;
    if (total > maxBody) {
      await reader.cancel();
      return NextResponse.json({ error: "Choose up to three images of 5 MB each." }, { status: 413 });
    }
    chunks.push(new Uint8Array(part.value));
  }
  let form: FormData;
  try {
    form = await new Request(request.url, { method: "POST",
      headers: { "content-type": request.headers.get("content-type") ?? "" }, body: new Blob(chunks) }).formData();
  } catch {
    return NextResponse.json({ error: "Provide valid submission details." }, { status: 400 });
  }
  const parsed = fields.safeParse(Object.fromEntries(["type", "title", "description", "steps", "expected", "benefit", "route"]
    .map((key) => [key, form.get(key)])));
  const photos = form.getAll("photos").filter((photo) => photo instanceof File && photo.size > 0);
  if (!parsed.success || photos.length > 3 || photos.some((photo) => !(photo instanceof File) || photo.size > maxPhoto)) {
    return NextResponse.json({ error: "Check your details and choose up to three images of 5 MB each." }, { status: 400 });
  }
  const files: { bytes: Uint8Array; type: string }[] = [];
  for (const photo of photos) {
    if (!(photo instanceof File)) return NextResponse.json({ error: "Invalid image." }, { status: 400 });
    const bytes = new Uint8Array(await photo.arrayBuffer());
    if (!isImage(bytes, photo.type)) return NextResponse.json({ error: "Choose JPEG, PNG, or WebP images." }, { status: 400 });
    files.push({ bytes, type: photo.type });
  }
  const db = createCrewPulseClient();
  const uploaded: { path: string; mime: string }[] = [];
  async function cleanup() {
    if (!uploaded.length) return true;
    const result = await db.storage.from("cp-support-evidence").remove(uploaded.map((file) => file.path));
    if (result.error) console.error("Unable to remove unused support attachments:", result.error.message);
    return !result.error;
  }
  for (const file of files) {
    const path = `${workspace.user.id}/${randomUUID()}`;
    const result = await db.storage.from("cp-support-evidence").upload(path, file.bytes, { contentType: file.type, upsert: false });
    if (result.error) {
      console.error("Unable to upload support attachment:", result.error.message);
      const removed = await cleanup();
      return NextResponse.json({ error: removed ? "An image could not be uploaded." : "An image could not be uploaded and cleanup failed." }, { status: 500 });
    }
    uploaded.push({ path, mime: file.type });
  }
  const agent = userAgent(request);
  const route = supportRoute(parsed.data.route);
  let result;
  try {
    result = await db.rpc("cp_support_create_checked", {
      p_actor: workspace.user.id, p_store: workspace.current.store.id, p_type: parsed.data.type,
      p_title: parsed.data.title, p_description: parsed.data.description, p_steps: parsed.data.steps,
      p_expected: parsed.data.expected, p_benefit: parsed.data.benefit, p_route: route,
      p_browser: (agent.browser.name ?? "Unknown").slice(0, 80), p_os: (agent.os.name ?? "Unknown").slice(0, 80),
      p_device: (agent.device.type ?? "desktop").slice(0, 30), p_attachments: uploaded,
    });
  } catch (error) {
    console.error("Support submission request failed:", error);
    return NextResponse.json({ error: "The submission could not be confirmed. Refresh before retrying." }, { status: 503 });
  }
  if (result.error) {
    console.error("Unable to submit support report:", result.error.code);
    if (!/^[0-9A-Z]{5}$/.test(result.error.code))
      return NextResponse.json({ error: "The submission could not be confirmed. Refresh before retrying." }, { status: 503 });
    const removed = await cleanup();
    return NextResponse.json({ error: !removed ? "Submission failed and image cleanup failed."
      : result.error.message.includes("limit reached") ? "Submission limit reached. Try again later."
        : "Unable to submit. Check your details and access." }, { status: 400 });
  }
  return NextResponse.json({ success: true });
}
