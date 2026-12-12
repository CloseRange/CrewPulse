import { NextResponse } from "next/server";
import { z } from "zod";
import { getAssignedTaskWorkspace } from "@/lib/assigned-tasks";
import { getWorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient } from "@/lib/cp-db";
import { canUseFeature } from "@/lib/feature-access";

export async function GET(request: Request, { params }: { params: Promise<{ assignmentId: string; requirementId: string }> }) {
  const parsed = z.object({
    assignmentId: z.coerce.number().int().safe().positive(),
    requirementId: z.coerce.number().int().safe().positive(),
    submissionId: z.coerce.number().int().safe().positive().nullable(),
  }).safeParse({ ...await params, submissionId: new URL(request.url).searchParams.get("submissionId") });
  if (!parsed.success) return new NextResponse(null, { status: 404 });
  const workspace = await getWorkspaceContext();
  if (!workspace?.current) return new NextResponse(null, { status: 401 });
  if (!await canUseFeature(workspace, "tasks") && !await canUseFeature(workspace, "approvals")) return new NextResponse(null, { status: 404 });
  const tasks = await getAssignedTaskWorkspace(workspace);
  const task = tasks.assignments.find((item) => item.id === parsed.data.assignmentId);
  const step = task?.checklist.find((item) => item.id === parsed.data.requirementId);
  const entry = parsed.data.submissionId === null ? null : task?.history.find((item) => item.id === parsed.data.submissionId);
  if (!task || !step || (parsed.data.submissionId !== null && !entry?.checklist.some((item) => item.requirementId === step.id && item.hasPhoto)) ||
    (parsed.data.submissionId === null && !step.hasPhoto)) return new NextResponse(null, { status: 404 });
  const db = createCrewPulseClient();
  const query = parsed.data.submissionId === null
    ? db.from("cp_task_checklist_progress").select("photo,completed_by")
      .eq("store_id", workspace.current.store.id).eq("assignment_id", task.id).eq("requirement_id", step.id)
    : db.from("cp_task_submission_checklist").select("photo,completed_by")
      .eq("submission_id", parsed.data.submissionId).eq("requirement_id", step.id);
  const result = await query.maybeSingle();
  if (result.error) {
    console.error("Unable to load checklist evidence:", result.error.code);
    return new NextResponse(null, { status: 500 });
  }
  const data = z.object({ photo: z.string().nullable(), completed_by: z.number().int().safe().positive() }).nullable().parse(result.data);
  if (!data?.photo?.startsWith(`${workspace.current.store.id}/${task.id}/${data.completed_by}/`))
    return new NextResponse(null, { status: 404 });
  const file = await db.storage.from("cp-task-evidence").download(data.photo);
  if (file.error || !file.data || !["image/jpeg", "image/png", "image/webp"].includes(file.data.type)) {
    console.error("Unable to download checklist evidence:", file.error?.message ?? "Invalid content type");
    return new NextResponse(null, { status: 500 });
  }
  return new NextResponse(file.data, { headers: {
    "Content-Type": file.data.type, "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin",
  } });
}
