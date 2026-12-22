import { PGlite } from "@electric-sql/pglite";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

test("PostgreSQL enforces staff, assignment, compensation, approval and revision boundaries", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const sql = (q) => db.exec(q);
  const rows = async (q) => (await db.query(q)).rows;
  const id = (n) => "00000000-0000-4000-8000-00000000000" + n;
  const login = (n) =>
    sql(
      `reset role; set role authenticated; set request.jwt.claim.sub='${id(n)}'`,
    );
  await sql(`
    create role anon; create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz);
    create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('session_id',auth.uid())$$;
    grant usage on schema auth to authenticated;
    insert into auth.users values ('${id(1)}','admin@example.test',now()), ('${id(2)}','staff@example.test',now()),
      ('${id(3)}','other@example.test',now()), ('${id(4)}','pending@example.test',null);
    insert into auth.sessions select id,id from auth.users;
  `);
  for (const path of readdirSync("supabase/migrations")
    .filter((x) => x.endsWith(".sql"))
    .sort())
    await sql(readFileSync("supabase/migrations/" + path, "utf8"));
  await sql(
    "insert into tipon_staff(email,is_admin) values ('admin@example.test',true); set role anon",
  );
  await assert.rejects(sql("select * from tipon_clients"), /permission denied/);
  await assert.rejects(sql("delete from tipon_clients"), /permission denied/);
  await login(1);
  await sql(
    "insert into tipon_clients(name) values ('Second'); insert into tipon_staff(email) values ('staff@example.test')",
  );
  const [a, b] = await rows("select id from tipon_clients order by name");
  await sql(
    `insert into tipon_assignments values ('${a.id}','staff@example.test')`,
  );
  await assert.rejects(
    sql("insert into tipon_staff(email) values('pending@example.test')"),
    /Verified/,
  );
  const remove = (client) =>
    rows(`delete from tipon_clients where id='${client.id}' returning id`);
  await assert.rejects(remove(a), /tipon_assignments/);
  await login(4);
  assert.equal((await rows("select * from tipon_clients")).length, 0);
  await login(3);
  assert.equal((await rows("select * from tipon_staff")).length, 0);
  await assert.rejects(
    sql("insert into tipon_staff(email) values('other@example.test')"),
    /row-level|requires admin/,
  );
  await login(2);
  assert.deepEqual(await rows("select id from tipon_clients"), [a]);
  assert.deepEqual(await remove(a), []);
  assert.deepEqual(await remove(b), []);
  await assert.rejects(
    sql("update tipon_staff set is_admin=true"),
    /permission denied/,
  );
  await assert.rejects(
    sql(
      `insert into tipon_assignments values ('${b.id}','staff@example.test')`,
    ),
    /row-level/,
  );
  const save = async (client, rev = 0, key = null, choices = [], pay = null) =>
    (
      await db.query(
        "select tipon_save($1,'2025-02-01','2025-02-14',$2,$3,$4,$5,$6) as id",
        [
          client.id,
          key,
          rev,
          JSON.stringify({
            employees: [["001", "Test"]],
            schedules: [["001", "2025-02-01"]],
            punches: [],
            settings: {},
          }),
          JSON.stringify(choices),
          pay && JSON.stringify(pay),
        ],
      )
    ).rows[0].id;
  await assert.rejects(save(b), /row-level/);
  await assert.rejects(save(a, 0, null, [], { rate: 600 }), /row-level/);
  const key = await save(a);
  await assert.rejects(
    save(a, 1, key, [["001", "2025-02-01", true]]),
    /row-level/,
  );
  await assert.rejects(
    sql(`update tipon_cutoffs set client_id='${b.id}',revision=2`),
    /Invalid cutoff revision/,
  );
  await save(a, 1, key);
  await assert.rejects(save(a, 1, key), /Reload/);
  await login(1);
  await save(a, 2, key, [["001", "2025-02-01", true]], { rate: 600 });
  assert.equal(
    (await rows("select details from tipon_pay"))[0].details.rate,
    600,
  );
  assert.equal(
    (
      await rows(
        "select actor from tipon_history where resource='tipon_cutoffs'",
      )
    ).length,
    3,
  );
  await login(2);
  assert.equal((await rows("select * from tipon_pay")).length, 0);
  assert.equal((await rows("select * from tipon_history")).length, 0);
  await assert.rejects(save(a, 3, key), /Reload/);
  await assert.rejects(sql("delete from tipon_history"), /permission denied/);
  await login(1);
  await sql(
    "reset role; delete from auth.sessions where user_id='" + id(2) + "'",
  );
  await login(2);
  assert.equal((await rows("select * from tipon_cutoffs")).length, 0);
  await sql(
    "reset role; insert into auth.sessions values ('" +
      id(2) +
      "','" +
      id(2) +
      "')",
  );
  await sql(
    "reset role; update tipon_staff set expires_at=now()-interval '1 minute' where not is_admin",
  );
  await login(2);
  assert.equal((await rows("select * from tipon_clients")).length, 0);
  await sql("reset role; update tipon_staff set expires_at=null");
  await login(1);
  await sql("delete from tipon_staff where email='staff@example.test'");
  await assert.rejects(remove(a), /tipon_cutoffs/);
  assert.deepEqual(await remove(b), [b]);
  assert.deepEqual(await rows("select id from tipon_clients"), [a]);
  assert.deepEqual(
    await rows(
      "select previous->>'id' as id, actor from tipon_history where resource='tipon_clients' and action='DELETE'",
    ),
    [{ id: b.id, actor: id(1) }],
  );
  await login(2);
  assert.equal((await rows("select * from tipon_cutoffs")).length, 0);
});
