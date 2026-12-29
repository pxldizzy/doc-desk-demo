import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type pg from "pg";
import { shape, withLatest, withoutLatest } from "../old-database";
import { connect, resetTestScope } from "../test-scope";
import { settled } from "./helpers";

let db: pg.Client;
let before: string;
let email = "";
test.beforeAll(async () => { db = await connect(); await resetTestScope(db); before = await shape(db); });
test.afterAll(async () => {
  await withLatest(db);
  expect(await shape(db)).toBe(before);
  await db.query("delete from public.documents where guest_id = (select id from auth.users where email = $1)", [email]);
  await db.query("delete from auth.users where email = $1", [email]);
  await resetTestScope(db);
  await db.end();
});

/** The site may go online before the migration does. This one runs last and alone. */
test("the site works with the database that has no migration for the time yet", async ({ page, browser }) => {
  test.setTimeout(90_000);
  expect(readdirSync("supabase/migrations").sort().at(-1), "a newer migration needs a test of its own").toMatch(/^20261230000600/);
  expect(spawnSync(process.execPath, ["tests/load-placeholder.mjs"], { encoding: "utf8" }).stderr).toBe("");
  await withoutLatest(db);
  // The interface to the database has noticed: the function the site asks for is really not there.
  const api = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
  await expect.poll(async () => (await api.rpc("quality_times", { p_part: "final" })).error?.code, { timeout: 15_000 }).toBe("PGRST202");

  await page.goto("/quality");
  await settled(page);
  await expect(page.getByTestId("quality-card")).toHaveCount(4);
  await expect(page.getByRole("region", { name: "Traps" }).getByRole("listitem")).toHaveCount(5);
  await expect(page.getByRole("region", { name: "Time" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);

  for (const path of ["/overview", "/queue?tab=all", "/upload"]) {
    await page.goto(path);
    await settled(page);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "Retry" }), path).toHaveCount(0);
  }
  await page.goto("/queue?tab=all");
  await settled(page);
  await page.locator("main a[href^='/documents/']").filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/documents\//);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // A guest: a new account, the checks and a result.
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const guest = await context.newPage();
  await guest.goto("http://127.0.0.1:3100/login");
  await guest.getByRole("button", { name: "Open the demo" }).click();
  await expect(guest).toHaveURL(/\/overview/, { timeout: 20_000 });
  const cookie = (await context.cookies()).find((c) => c.name === "docdesk-guest")!;
  email = (JSON.parse(decodeURIComponent(cookie.value)) as { email: string }).email;
  await guest.getByTestId("demo-sample").filter({ hasText: "Clean invoice" }).getByRole("button").click();
  await expect(guest).toHaveURL(/\/documents\//);
  await expect(guest.getByText("Auto-approved").filter({ visible: true }).first()).toBeVisible();
  await context.close();
});
