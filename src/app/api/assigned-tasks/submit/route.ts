import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getWorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient } from "@/lib/cp-db";
import { canUseFeature } from "@/lib/feature-access";

const maxPhoto = 5 * 1024 * 1024;
const maxBody = maxPhoto + 128 * 1024;

function isImage(data: Uint8Array, type: string) {
  if (type === "image/jpeg") return data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  if (type === "image/png") return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((value, index) => data[index] === value);
  if (type === "image/webp") return data.length >= 12 &&
    String.fromCharCode(...data.slice(0, 4)) === "RIFF" && String.fromCharCode(...data.slice(8, 12)) === "WEBP";
  return false;
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== request.nextUrl.origin) {
    return NextResponse.json({ error: "The request origin is not allowed." }, { status: 403 });
  }
  const workspace = await getWorkspaceContext();
  if (!workspace?.current) return NextResponse.json({ error: "Sign in with an active store membership." }, { status: 401 });
  if (!await canUseFeature(workspace, "tasks")) return NextResponse.json({ error: "Tasks are unavailable." }, { status: 403 });
  if (!request.body) return NextResponse.json({ error: "Provide task submission details." }, { status: 400 });
  const reader = request.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let total = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    total += part.value.byteLength;
    if (total > maxBody) {
      await reader.cancel();
      return NextResponse.json({ error: "The photo must be 5 MB or smaller." }, { status: 413 });
    }
    chunks.push(new Uint8Array(part.value));
  }
  let form: FormData;
  try {
    const contentType = request.headers.get("content-type") ?? "";
    form = await new Request(request.url, { method: "POST", headers: { "content-type": contentType }, body: new Blob(chunks) }).formData();
  } catch {
    return NextResponse.json({ error: "Provide a valid task submission." }, { status: 400 });
  }
  const parsed = z.object({
    assignmentId: z.coerce.number().int().safe().positive(),
    notes: z.string().max(10000),
    requirementId: z.coerce.number().int().safe().positive().nullable(),
    done: z.enum(["true", "false"]).nullable(),
    response: z.string().nullable(),
    explanation: z.string().max(5000).nullable(),
  }).refine((value) => value.requirementId === null
    ? value.done === null && value.response === null && value.explanation === null
    : (value.done !== null) !== (value.response !== null))
    .safeParse({ assignmentId: form.get("assignmentId"), notes: form.get("notes"),
      requirementId: form.get("requirementId"), done: form.get("done"),
      response: form.get("response"), explanation: form.get("explanation") });
  const photo = form.get("photo");
  if (!parsed.success || (photo !== null && !(photo instanceof File))) {
    return NextResponse.json({ error: "Provide valid task submission details." }, { status: 400 });
  }
  let responseValue: boolean | string | null = null;
  if (parsed.data.response !== null) {
    try {
      const value: unknown = JSON.parse(parsed.data.response);
      const response = z.union([z.boolean(), z.string().max(5000), z.null()]).safeParse(value);
      if (!response.success) return NextResponse.json({ error: "Provide a valid checklist response." }, { status: 400 });
      responseValue = response.data;
    } catch {
      return NextResponse.json({ error: "Provide a valid checklist response." }, { status: 400 });
    }
  }
  const db = createCrewPulseClient();
  const common = { p_actor: workspace.user.id, p_store: workspace.current.store.id, p_assignment: parsed.data.assignmentId };
  const authorization = await db.rpc("cp_assigned_task_can_submit_checked", common);
  if (authorization.error) {
    console.error("Unable to authorize task submission:", authorization.error.code);
    return NextResponse.json({ error: "Task submission is unavailable." }, { status: 500 });
  }
  if (authorization.data !== true) return NextResponse.json({ error: "This task is not available to you." }, { status: 403 });
  let path: string | null = null;
  if (photo instanceof File && photo.size > 0) {
    if (photo.size > maxPhoto) return NextResponse.json({ error: "The photo must be 5 MB or smaller." }, { status: 413 });
    const bytes = new Uint8Array(await photo.arrayBuffer());
    if (!isImage(bytes, photo.type)) return NextResponse.json({ error: "Choose a JPEG, PNG, or WebP photo." }, { status: 400 });
    path = `${common.p_store}/${common.p_assignment}/${common.p_actor}/${randomUUID()}`;
    const upload = await db.storage.from("cp-task-evidence").upload(path, bytes, { contentType: photo.type, upsert: false });
    if (upload.error) {
      console.error("Unable to upload task evidence:", upload.error.message);
      return NextResponse.json({ error: "The photo could not be uploaded." }, { status: 500 });
    }
  }
  let result: { error: { code: string; message: string } | null };
  try {
    result = parsed.data.requirementId === null
      ? await db.rpc("cp_assigned_task_submit_checked", { ...common, p_notes: parsed.data.notes, p_photos: path ? [path] : [] })
      : parsed.data.response !== null
        ? await db.rpc("cp_assigned_task_checklist_response_checked", { ...common,
          p_requirement: parsed.data.requirementId, p_response: responseValue, p_explanation: parsed.data.explanation, p_photo: path })
        : await db.rpc("cp_assigned_task_checklist_set_checked", { ...common,
          p_requirement: parsed.data.requirementId, p_done: parsed.data.done === "true", p_photo: path });
  } catch (error) {
    console.error("Task submission request failed:", error);
    result = { error: { code: "NETWORK", message: "The task submission could not be saved." } };
  }
  if (result.error) {
    const error = result.error;
    console.error("Unable to submit assigned task:", error.code);
    if (!/^[0-9A-Z]{5}$/.test(error.code)) {
      return NextResponse.json({ error: "The submission could not be confirmed. Refresh the task before retrying; any uploaded photo was retained." }, { status: 503 });
    }
    if (path) {
      const cleanup = await db.storage.from("cp-task-evidence").remove([path]);
      if (cleanup.error) {
        console.error("Unable to remove unused task evidence:", cleanup.error.message);
        return NextResponse.json({ error: "The submission failed and the uploaded photo could not be removed." }, { status: 500 });
      }
    }
    const expected = ["required photo", "photo is required", "task status changed", "not assigned", "active store member",
      "eligible team member", "unavailable reward balance", "checklist step", "every checklist", "checklist response", "explanation is too long"];
    const message = expected.some((part) => error.message.toLowerCase().includes(part))
      ? error.message : "The task submission could not be saved.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
  revalidatePath("/", "layout");
  return NextResponse.json({ success: parsed.data.requirementId === null ? "Task submitted." : "Checklist updated." });
}
