import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";

export async function database(t, beforeRecords) {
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
    .sort()) {
    if (path.endsWith("_client_records.sql") && beforeRecords)
      await beforeRecords(sql);
    await sql(readFileSync("supabase/migrations/" + path, "utf8"));
  }
  return { db, sql, rows, id, login };
}
