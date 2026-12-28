import { expect, it } from "vitest";
import { newUser, sandbox } from "./helpers";

it("a test that is still running cannot make the next one leave data behind", async () => {
  let release = () => {}, started = () => {}, id = "";
  const running = new Promise<void>((r) => (started = r));
  const late = sandbox(async (db) => { await db.query("select 1"); started(); await new Promise<void>((r) => (release = r)); }).catch(() => {});
  await running;
  await sandbox(async (db) => {
    release();
    await late; // the late test has rolled back or lost its connection by now
    id = await newUser(db, "guest");
  });
  await sandbox(async (db) => {
    expect((await db.query("select count(*) as n from auth.users where id=$1", [id])).rows[0].n).toBe(0);
  });
});
