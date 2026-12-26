import pg from "pg";
import { randomUUID } from "node:crypto";
import { dbConfig } from "../../scripts/db-connection";

pg.types.setTypeParser(20, Number); // bigint
pg.types.setTypeParser(1700, Number); // numeric
pg.types.setTypeParser(1082, String); // date

/** Everything inside is rolled back, so tests leave the database exactly as it was. */
export async function sandbox(run: (db: pg.Client) => Promise<void>) {
  const db = new pg.Client(dbConfig(process.env.SUPABASE_DB_URL!));
  await db.connect();
  try {
    await db.query("begin");
    await run(db);
  } finally {
    await db.query("rollback");
    await db.end();
  }
}

export async function newUser(db: pg.Client, role: "owner" | "guest" | null) {
  const id = randomUUID();
  await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `${id}@docdesk.test`]);
  if (role) await db.query("insert into public.profiles (user_id, role) values ($1, $2)", [id, role]);
  return id;
}

export async function actAs(db: pg.Client, userId: string | null) {
  await db.query("select set_config('request.jwt.claims', $1, true)", [
    JSON.stringify(userId ? { sub: userId, role: "authenticated" } : { role: "anon" }),
  ]);
  await db.query(`set local role ${userId ? "authenticated" : "anon"}`);
}

export async function denied(db: pg.Client, sql: string, params: unknown[] = []) {
  await db.query("savepoint attempt");
  try {
    await db.query(sql, params);
    return null;
  } catch (error) {
    return (error as { code: string }).code;
  } finally {
    await db.query("rollback to savepoint attempt");
  }
}
