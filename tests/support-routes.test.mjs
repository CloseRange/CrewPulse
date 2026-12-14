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
function reset() { state = { uploaded: [], removed: [], calls: [], allowed: true, denied: false }; }
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "server-only") return {};
  if (request === "@/lib/authorization") return { getWorkspaceContext: async () => ({ user: { id: 3 },
    current: { store: { id: 11 }, role: { id: 1 }, permissions: state.allowed ? ["support.create"] : [] } }) };
  if (request === "@/lib/cp-db") return { createCrewPulseClient: () => ({
    rpc: async (name, args) => {
      state.calls.push({ name, args });
      if (name === "cp_support_attachment_checked")
        return state.denied ? { data: null, error: { code: "P0001" } } : { data: { path: "3/photo", mime: "image/png" }, error: null };
      return { data: 1, error: null };
    },
    storage: { from: () => ({
      upload: async (path) => { state.uploaded.push(path); return { error: null }; },
      remove: async (paths) => { state.removed.push(...paths); return { error: null }; },
      download: async () => ({ data: new Blob(["image"]), error: null }),
    }) },
  }) };
  if (request.startsWith("@/")) return originalLoad.call(this, path.join(root, `${request.slice(2)}.ts`), parent, isMain);
  return originalLoad.call(this, request, parent, isMain);
};
const { NextRequest } = require("next/server");
const { POST } = require("../src/app/api/support/submit/route.ts");
const { GET } = require("../src/app/api/support/attachments/[id]/route.ts");
const { supportRoute } = require("../src/lib/support-route.ts");

function request(bytes = [0xff, 0xd8, 0xff], origin = "http://localhost:3000") {
  const form = new FormData();
  for (const [key, value] of Object.entries({ type: "bug", title: "Bug", description: "Broken", steps: "",
    expected: "", benefit: "", route: "/employees/secret-token?pin=1234" })) form.set(key, value);
  form.append("photos", new File([new Uint8Array(bytes)], "photo.jpg", { type: "image/jpeg" }));
  return new NextRequest("http://localhost:3000/api/support/submit", { method: "POST", headers: { origin }, body: form });
}

test("support upload validates origin and image and stores only a sanitized route", async () => {
  reset();
  assert.equal((await POST(request(undefined, "https://other.example"))).status, 403);
  assert.equal((await POST(request([1, 2, 3]))).status, 400);
  state.allowed = false;
  assert.equal((await POST(request())).status, 403);
  assert.equal(state.uploaded.length, 0);
  state.allowed = true;
  assert.equal((await POST(request())).status, 200);
  assert.match(state.uploaded[0], /^3\/[0-9a-f-]{36}$/);
  assert.equal(state.calls[0].args.p_route, "/employees");
  assert.equal(JSON.stringify(state.calls).includes("secret-token"), false);
  assert.equal(supportRoute("/employees/123?token=secret"), "/employees/[id]");
  assert.equal(supportRoute(supportRoute("/teams/5")), "/teams/[id]");
});

test("support attachment route rejects unauthorized users before storage access", async () => {
  reset();
  state.denied = true;
  const params = Promise.resolve({ id: "1" });
  assert.equal((await GET(new Request("http://localhost"), { params })).status, 404);
  state.denied = false;
  const response = await GET(new Request("http://localhost"), { params });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
});
