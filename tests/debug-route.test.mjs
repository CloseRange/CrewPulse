import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import { NextRequest } from "next/server.js";

const require = createRequire(import.meta.url);
require.extensions[".ts"] = (module, filename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  module._compile(outputText, filename);
};
const { proxy } = require("../src/proxy.ts");

test("debug route is unavailable in production for requests and server action posts", async () => {
  const previous = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "production";
    for (const [pathname, method] of [["/debug/permissions", "GET"], ["/debug/permissions", "POST"], ["/debug/permissions/extra", "GET"]]) {
      const response = await proxy(new NextRequest(`http://localhost${pathname}`, { method }));
      assert.equal(response.status, 404);
    }
    process.env.NODE_ENV = "development";
    const response = await proxy(new NextRequest("http://localhost/debug/permissions"));
    assert.equal(response.headers.get("x-middleware-next"), "1");
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});
