import { NextResponse } from "next/server";
import { z } from "zod";
import { getAssignedTaskWorkspace } from "@/lib/assigned-tasks";
import { getWorkspaceContext } from "@/lib/authorization";
import { createCrewPulseClient } from "@/lib/cp-db";
import { canUseFeature } from "@/lib/feature-access";

export async function GET(_request: Request, { params }: { params: Promise<{ submissionId: string; index: string }> }) {
  const parsed = z.object({
    submissionId: z.coerce.number().int().safe().positive(),
    index: z.coerce.number().int().min(0).max(3),
  }).safeParse(await params);
  if (!parsed.success) return new NextResponse(null, { status: 404 });
  const workspace = await getWorkspaceContext();
  if (!workspace?.current) return new NextResponse(null, { status: 401 });
  if (!await canUseFeature(workspace, "tasks") && !await canUseFeature(workspace, "approvals")) return new NextResponse(null, { status: 404 });
  const tasks = await getAssignedTaskWorkspace(workspace);
  const assignment = tasks.assignments.find((item) => item.history.some((entry) => entry.id === parsed.data.submissionId));
  const submission = assignment?.history.find((entry) => entry.id === parsed.data.submissionId);
  if (!assignment || !submission || parsed.data.index >= submission.photoCount) return new NextResponse(null, { status: 404 });
  const db = createCrewPulseClient();
  const result = await db.from("cp_task_submission").select("photos").eq("id", submission.id)
    .eq("assignment_id", assignment.id).maybeSingle();
  if (result.error) {
    console.error("Unable to load task evidence:", result.error.code);
    return new NextResponse(null, { status: 500 });
  }
  const data = z.object({ photos: z.array(z.string()) }).nullable().parse(result.data);
  const path = data?.photos[parsed.data.index];
  if (!path || !path.startsWith(`${workspace.current.store.id}/${assignment.id}/${submission.submittedBy}/`)) {
    return new NextResponse(null, { status: 404 });
  }
  const file = await db.storage.from("cp-task-evidence").download(path);
  if (file.error || !file.data) {
    console.error("Unable to download task evidence:", file.error?.message);
    return new NextResponse(null, { status: 500 });
  }
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.data.type)) {
    console.error("Task evidence has an invalid content type.");
    return new NextResponse(null, { status: 500 });
  }
  return new NextResponse(file.data, { headers: {
    "Content-Type": file.data.type,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
  } });
}
