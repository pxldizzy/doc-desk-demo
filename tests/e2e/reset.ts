import { connect, resetTestScope } from "../test-scope";

/** Before and after the run: the scope "test" is empty. */
export default async function reset() {
  const db = await connect();
  try { await resetTestScope(db); } finally { await db.end(); }
}
