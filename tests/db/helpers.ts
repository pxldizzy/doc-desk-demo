import pg from "pg";
import { randomUUID } from "node:crypto";
import { afterAll } from "vitest";
import { dbConfig } from "../../scripts/db-connection";

pg.types.setTypeParser(20, Number); // bigint
pg.types.setTypeParser(1700, Number); // numeric
pg.types.setTypeParser(1082, String); // date

let shared: pg.Client | null = null;
let busy = false;

function drop(db: pg.Client) {
  if (shared === db) shared = null;
  (db as unknown as { connection: { stream: { destroy(): void } } }).connection.stream.destroy();
}

/**
 * On the way to the cloud about one connection in six stalls for many seconds while the others are steady.
 * So a connection is tried out before the tests of a file use it. Only connecting is repeated, never a check.
 */
async function connection() {
  // A test that ran out of time may still be working. It keeps its own connection: on a common one its rollback
  // would end the transaction of the next test, whose changes would then stay in the database.
  if (busy && shared) drop(shared);
  if (shared) return shared;
  for (let attempt = 1; ; attempt++) {
    const db = new pg.Client({ ...dbConfig(process.env.SUPABASE_DB_URL!), connectionTimeoutMillis: 4000, query_timeout: 20_000 });
    db.on("error", () => { if (shared === db) shared = null; });
    try {
      await db.connect();
      for (let i = 0; i < 12; i++) await db.query({ text: "select 1", query_timeout: 1000 } as pg.QueryConfig);
      return (shared = db);
    } catch (error) {
      drop(db);
      if (attempt === 6) throw error;
    }
  }
}
afterAll(async () => { await shared?.end(); shared = null; });

/** Everything inside is rolled back, so tests leave the database exactly as it was. */
export async function sandbox(run: (db: pg.Client) => Promise<void>) {
  const db = await connection();
  busy = true;
  try {
    await db.query("begin");
    await run(db);
  } finally {
    // A connection that cannot even roll back is closed, which undoes everything too, and is not given to the next test.
    await db.query("rollback").catch(() => drop(db));
    if (shared === db || !shared) busy = false;
  }
}

export async function newUser(db: pg.Client, role: "owner" | "guest" | null) {
  const id = randomUUID();
  await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `${id}@docdesk.test`]);
  if (role) await db.query("insert into public.profiles (user_id, role) values ($1, $2)", [id, role]);
  if (role === "guest") await db.query("insert into public.guests (user_id) values ($1)", [id]);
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
