import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const require = createRequire(import.meta.url);
const Module = require("node:module");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
require.extensions[".ts"] = (module, filename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  module._compile(outputText, filename);
};

let state;
function reset() {
  state = { allowed: true, upload: [], removed: [], download: [], submitError: null, submitThrows: false,
    taskData: { assignments: [] }, photoPaths: [], stepRow: null, revalidated: [], rpcCalls: [], features: true };
}
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "server-only") return {};
  if (request === "next/cache") return { revalidatePath: (...args) => state.revalidated.push(args) };
  if (request === "@/lib/authorization") return { getWorkspaceContext: async () => ({ user: { id: 3 }, current: { store: { id: 11 } } }) };
  if (request === "@/lib/feature-access") return { canUseFeature: async () => state.features };
  if (request === "@/lib/assigned-tasks") return { getAssignedTaskWorkspace: async () => state.taskData };
  if (request === "@/lib/cp-db") return { createCrewPulseClient: () => ({
    rpc: async (name, args) => {
      state.rpcCalls.push({ name, args });
      if (name === "cp_assigned_task_can_submit_checked") return { data: state.allowed, error: null };
      if (state.submitThrows) throw new Error("network unavailable");
      return { data: 1, error: state.submitError };
    },
    storage: { from: () => ({
      upload: async (name) => { state.upload.push(name); return { error: null }; },
      remove: async (names) => { state.removed.push(...names); return { error: null }; },
      download: async (name) => { state.download.push(name); return { data: new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: "image/jpeg" }), error: null }; },
    }) },
    from: (table) => ({ select() { return this; }, eq() { return this; },
      maybeSingle: async () => ({ data: table === "cp_task_submission" ? { photos: state.photoPaths } : state.stepRow, error: null }) }),
  }) };
  if (request.startsWith("@/")) return originalLoad.call(this, path.join(root, `${request.slice(2)}.ts`), parent, isMain);
  return originalLoad.call(this, request, parent, isMain);
};
const { NextRequest } = require("next/server");
const { POST } = require("../src/app/api/assigned-tasks/submit/route.ts");
const { GET } = require("../src/app/api/assigned-tasks/evidence/[submissionId]/[index]/route.ts");
const { GET: getChecklistEvidence } = require("../src/app/api/assigned-tasks/checklist-evidence/[assignmentId]/[requirementId]/route.ts");

function requestWithPhoto(bytes = [0xff, 0xd8, 0xff], origin = "http://localhost:3000") {
  const form = new FormData();
  form.set("assignmentId", "7");
  form.set("notes", "Done");
  form.set("photo", new File([new Uint8Array(bytes)], "photo.jpg", { type: "image/jpeg" }));
  return new NextRequest("http://localhost:3000/api/assigned-tasks/submit", { method: "POST", headers: { origin }, body: form });
}

test("disabled task and approval features reject direct API access", async () => {
  reset();
  state.features = false;
  assert.equal((await POST(requestWithPhoto())).status, 403);
  assert.equal((await GET(new Request("http://localhost"), { params: Promise.resolve({ submissionId: "1", index: "0" }) })).status, 404);
  assert.equal(state.rpcCalls.length, 0);
});

test("photo uploads require current authorization and reject invalid images and origins", async () => {
  reset();
  assert.equal((await POST(requestWithPhoto([1, 2, 3]))).status, 400);
  assert.equal((await POST(requestWithPhoto(undefined, "https://other.example"))).status, 403);
  state.allowed = false;
  assert.equal((await POST(requestWithPhoto())).status, 403);
  assert.deepEqual(state.upload, []);
  state.allowed = true;
  assert.equal((await POST(requestWithPhoto())).status, 200);
  assert.match(state.upload[0], /^11\/7\/3\/[0-9a-f-]{36}$/);
  assert.deepEqual(state.revalidated, [["/", "layout"]]);
});

test("failed submissions remove uploads only when the database confirms rollback", async () => {
  reset();
  state.submitError = { code: "P0001", message: "The task status changed" };
  assert.equal((await POST(requestWithPhoto())).status, 400);
  assert.deepEqual(state.removed, state.upload);
  reset();
  state.submitThrows = true;
  assert.equal((await POST(requestWithPhoto())).status, 503);
  assert.equal(state.upload.length, 1);
  assert.deepEqual(state.removed, []);
});

test("private task evidence is served only for visible submission history in the current store", async () => {
  reset();
  const params = Promise.resolve({ submissionId: "9", index: "0" });
  assert.equal((await GET(new Request("http://localhost"), { params })).status, 404);
  state.taskData = { assignments: [{ id: 7, history: [{ id: 9, photoCount: 1, submittedBy: 3 }] }] };
  state.photoPaths = ["12/7/3/00000000-0000-4000-8000-000000000001"];
  assert.equal((await GET(new Request("http://localhost"), { params })).status, 404);
  assert.deepEqual(state.download, []);
  state.photoPaths = ["11/7/3/00000000-0000-4000-8000-000000000001"];
  const result = await GET(new Request("http://localhost"), { params });
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "private, no-store");
  assert.equal(state.download.length, 1);
});

test("checklist photos are uploaded through the checked step operation", async () => {
  reset();
  const form = new FormData();
  form.set("assignmentId", "7"); form.set("requirementId", "4"); form.set("done", "true"); form.set("notes", "");
  form.set("photo", new File([new Uint8Array([0xff, 0xd8, 0xff])], "step.jpg", { type: "image/jpeg" }));
  const request = new NextRequest("http://localhost:3000/api/assigned-tasks/submit", {
    method: "POST", headers: { origin: "http://localhost:3000" }, body: form,
  });
  assert.equal((await POST(request)).status, 200);
  assert.equal(state.rpcCalls[1].name, "cp_assigned_task_checklist_set_checked");
  assert.deepEqual(state.rpcCalls[1].args, {
    p_actor: 3, p_store: 11, p_assignment: 7, p_requirement: 4, p_done: true, p_photo: state.upload[0],
  });
});

test("inspection responses preserve false answers and reject malformed values", async () => {
  reset();
  const makeRequest = (value) => {
    const form = new FormData();
    form.set("assignmentId", "7"); form.set("requirementId", "4"); form.set("notes", "");
    form.set("response", value); form.set("explanation", "Needs attention");
    return new NextRequest("http://localhost:3000/api/assigned-tasks/submit", {
      method: "POST", headers: { origin: "http://localhost:3000" }, body: form,
    });
  };
  assert.equal((await POST(makeRequest("false"))).status, 200);
  assert.deepEqual(state.rpcCalls[1], { name: "cp_assigned_task_checklist_response_checked", args: {
    p_actor: 3, p_store: 11, p_assignment: 7, p_requirement: 4, p_response: false,
    p_explanation: "Needs attention", p_photo: null,
  } });
  assert.equal((await POST(makeRequest('{"bad":true}'))).status, 400);
});

test("checklist evidence requires visibility of the assignment and historical submission", async () => {
  reset();
  const params = Promise.resolve({ assignmentId: "7", requirementId: "4" });
  const url = "http://localhost:3000/api/assigned-tasks/checklist-evidence/7/4";
  assert.equal((await getChecklistEvidence(new Request(url), { params })).status, 404);
  state.taskData = { assignments: [{ id: 7, checklist: [{ id: 4, hasPhoto: true }],
    history: [{ id: 9, checklist: [{ requirementId: 4, hasPhoto: true }] }] }] };
  state.stepRow = { photo: "12/7/3/00000000-0000-4000-8000-000000000001", completed_by: 3 };
  assert.equal((await getChecklistEvidence(new Request(url), { params })).status, 404);
  state.stepRow.photo = "11/7/3/00000000-0000-4000-8000-000000000001";
  assert.equal((await getChecklistEvidence(new Request(`${url}?submissionId=10`), { params })).status, 404);
  const response = await getChecklistEvidence(new Request(`${url}?submissionId=9`), { params });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
});
