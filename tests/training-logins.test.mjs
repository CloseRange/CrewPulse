import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("training login notes use active shared-store access", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table cp_user(id bigint primary key, username text, pin text, first_name text, last_name text, status smallint);
    create table cp_store_user(user_id bigint, store_id bigint, is_active boolean, primary key(user_id,store_id));
    insert into cp_user values (1,'one','111','One','First',1), (2,'two','222','Two','Second',1),
      (3,'three','333','Three','Third',1), (4,'four','444','Four','Fourth',0), (5,'five','555','Five','Fifth',1);
    insert into cp_store_user values (1,11,true),(2,11,true),(2,12,true),(3,12,true),(4,11,true),(5,11,false);
  `);
  const authSql = await readFile(new URL("../supabase/migrations/20261208080000_cp_authorization.sql", import.meta.url), "utf8");
  const start = authSql.indexOf("create or replace function public.cp_block_browser_authorization_writes()");
  await db.exec(authSql.slice(start, authSql.indexOf("do $$", start)));
  await db.exec(await readFile(new URL("../supabase/migrations/20261214030000_cp_training_logins.sql", import.meta.url), "utf8"));
  const read = (actor, store) => db.query("select * from cp_training_logins_read_checked($1,$2)", [actor, store]);
  const save = (actor, store, user, password) => db.query("select cp_training_login_save_checked($1,$2,$3,$4)", [actor, store, user, password]);

  await t.test("restricts browser roles and does not return PINs", async () => {
    const privileges = (await db.query(`select
      has_function_privilege('authenticated','cp_training_logins_read_checked(bigint,bigint)','execute') as read,
      has_function_privilege('anon','cp_training_login_save_checked(bigint,bigint,bigint,text)','execute') as write,
      has_table_privilege('authenticated','cp_training_login','select') as direct,
      has_function_privilege('service_role','cp_training_login_save_checked(bigint,bigint,bigint,text)','execute') as service`)).rows[0];
    assert.deepEqual(privileges, { read: false, write: false, direct: false, service: true });
    const rows = (await read(1, 11)).rows;
    assert.deepEqual(rows.map((item) => item.user_id), [1, 2]);
    assert.equal("pin" in rows[0], false);
  });
  await t.test("allows peers to edit shared notes without changing the PIN", async () => {
    await save(1, 11, 2, " training value ");
    const person = (await read(3, 12)).rows.find((item) => item.user_id === 2);
    assert.equal(person.username, "two");
    assert.equal(person.training_password, " training value ");
    assert.equal((await db.query("select pin from cp_user where id=2")).rows[0].pin, "222");
    await db.exec("update cp_user set username='updated' where id=2");
    assert.equal((await read(1, 11)).rows.find((item) => item.user_id === 2).username, "updated");
    await save(2, 11, 2, "");
    assert.equal((await read(1, 11)).rows.find((item) => item.user_id === 2).training_password, null);
  });
  await t.test("rejects cross-store, inactive, and invalid requests", async () => {
    await assert.rejects(read(1, 12), /active store membership/);
    await assert.rejects(save(1, 11, 3, "value"), /active shared store membership/);
    await assert.rejects(save(1, 11, 4, "value"), /active shared store membership/);
    await assert.rejects(save(5, 11, 2, "value"), /active shared store membership/);
    await assert.rejects(save(1, 11, 2, null), /Invalid training password/);
    await assert.rejects(save(1, 11, 2, "a".repeat(201)), /Invalid training password/);
    await db.exec("update cp_store_user set is_active=false where user_id=2 and store_id=11");
    await assert.rejects(save(1, 11, 2, "value"), /active shared store membership/);
    assert.deepEqual((await read(1, 11)).rows.map((item) => item.user_id), [1]);
  });
});
