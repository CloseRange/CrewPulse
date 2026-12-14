import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";

const require = createRequire(import.meta.url);
const Module = require("node:module");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
require.extensions[".ts"] = (module, filename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  module._compile(outputText, filename);
};
let db;
let sessionUser;
let rpcError;
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "next/navigation") return { redirect: (url) => { throw new Error(`redirect:${url}`); } };
  if (request === "@/lib/session") return { createSession: async (id) => { sessionUser = id; }, deleteSession: async () => {} };
  if (request === "@/lib/cp-db") return { createCrewPulseClient: () => ({
    rpc: async (_name, args) => rpcError ? { data: null, error: rpcError } : {
      data: (await db.query("select * from cp_sign_in_checked($1,$2)", [args.p_username, args.p_pin])).rows,
      error: null,
    },
  }) };
  if (request.startsWith("@/")) return originalLoad.call(this, path.join(root, `${request.slice(2)}.ts`), parent, isMain);
  return originalLoad.call(this, request, parent, isMain);
};
const { signIn } = require("../src/app/actions/auth.ts");

test("sign-in matches username case without weakening PIN or account checks", async (t) => {
  db = new PGlite();
  t.after(() => db.close());
  const names = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SESSION_SECRET"];
  const original = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  for (const name of names) process.env[name] = "test";
  t.after(() => {
    for (const name of names) {
      if (original[name] === undefined) delete process.env[name];
      else process.env[name] = original[name];
    }
  });
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table cp_user(id bigint primary key, username text, pin text, status smallint);
    grant select on cp_user to service_role;
    insert into cp_user values (1,'MixedUser','AbC',1),(2,'wild%_*\\name','Z9',1),(3,'inactive','Secret',0);
  `);
  await db.exec(await readFile(new URL("../supabase/migrations/20261214040000_cp_case_insensitive_signin.sql", import.meta.url), "utf8"));
  const form = (username, pin) => { const data = new FormData(); data.set("username", username); data.set("pin", pin); return data; };
  const attempt = async (username, pin) => { sessionUser = undefined; return signIn({}, form(username, pin)); };

  await t.test("accepts different username casing and exact PIN", async () => {
    await assert.rejects(attempt(" MIXEDuser ", "AbC"), /redirect:\/dashboard/);
    assert.equal(sessionUser, 1);
    assert.match((await attempt("mixeduser", "abc")).error, /Unable to sign in/);
    assert.equal(sessionUser, undefined);
  });
  await t.test("matches special characters literally and rejects inactive users", async () => {
    await assert.rejects(attempt("WILD%_*\\NAME", "Z9"), /redirect:\/dashboard/);
    assert.equal(sessionUser, 2);
    assert.match((await attempt("wildZZZname", "Z9")).error, /Unable to sign in/);
    assert.match((await attempt("INACTIVE", "Secret")).error, /Unable to sign in/);
    assert.equal(sessionUser, undefined);
  });
  await t.test("rejects ambiguous usernames even when their PINs differ", async () => {
    await db.exec("insert into cp_user values (4,'mixeduser','Other',1)");
    assert.match((await attempt("MixedUser", "AbC")).error, /Unable to sign in/);
    assert.match((await attempt("mixeduser", "Other")).error, /Unable to sign in/);
    assert.equal(sessionUser, undefined);
  });
  await t.test("restricts the checked function and surfaces missing migrations", async () => {
    const privileges = (await db.query(`select
      has_function_privilege('authenticated','cp_sign_in_checked(text,text)','execute') as browser,
      has_function_privilege('service_role','cp_sign_in_checked(text,text)','execute') as service`)).rows[0];
    assert.deepEqual(privileges, { browser: false, service: true });
    await db.exec("set role service_role");
    try { assert.equal((await db.query("select * from cp_sign_in_checked('WILD%_*\\NAME','Z9')")).rows[0].id, 2); }
    finally { await db.exec("reset role"); }
    rpcError = { code: "PGRST202" };
    assert.match((await attempt("mixeduser", "AbC")).error, /Apply the case-insensitive sign-in migration/);
    assert.equal(sessionUser, undefined);
    rpcError = null;
  });
});
