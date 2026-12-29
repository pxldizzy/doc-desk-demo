import { withLatest } from "../old-database";
import { connect, resetTestScope } from "../test-scope";

/** Before and after the run: the scope "test" is empty, and the last migration is there even if a run was cut off. */
export default async function reset() {
  const db = await connect();
  try { await withLatest(db); await resetTestScope(db); } finally { await db.end(); }
}
