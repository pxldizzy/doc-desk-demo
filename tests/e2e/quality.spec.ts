import { spawnSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import type pg from "pg";
import { connect, resetTestScope } from "../test-scope";
import { check } from "./axe";
import { expectNoOverflow, settled, simulate } from "./helpers";

test.describe.configure({ mode: "default" });
let db: pg.Client;
test.beforeAll(async () => { db = await connect(); await resetTestScope(db); });
test.afterAll(async () => { await resetTestScope(db); await db.end(); });
async function both(page: Page, name: string) {
  for (const [size, viewport] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 375, height: 812 }]] as const) {
    await page.setViewportSize(viewport);
    await expectNoOverflow(page);
    await check(page, `${name} ${size}`);
    await page.screenshot({ path: `test-results/shots/${name}-${size}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test("before the measurement there are no numbers at all", async ({ page }) => {
  await page.goto("/quality");
  await expect(page.getByText("Not measured yet.")).toBeVisible();
  await settled(page);
  await expect(page.getByTestId("quality-card")).toHaveCount(0);
  await both(page, "quality-empty");
});

test("the numbers on the screen are the ones the database counts", async ({ page }) => {
  const run = spawnSync(process.execPath, ["tests/load-placeholder.mjs"], { encoding: "utf8" });
  expect(run.stderr).toBe("");
  const s = (await db.query("select * from public.quality_summary('placeholder')")).rows[0];
  await page.goto("/quality");
  await settled(page);
  const card = (label: string) => page.getByTestId("quality-card").filter({ hasText: label });
  await expect(card("Missed errors")).toContainText("2");
  await expect(card("Field accuracy")).toContainText("93.5%");
  await expect(card("Field accuracy")).toContainText(`${s.fields_right} of ${s.fields_all}`);
  await expect(card("Fully correct")).toContainText(`${s.fully_right} of ${s.documents}`);
  await expect(card("Extra stops")).toContainText(`${s.extra_stops} of ${s.should_pass}`);
  await expect(page.getByText("Synthetic invoices", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Traps" }).getByText("Caught")).toHaveCount(4);
  await expect(page.getByRole("region", { name: "Traps" }).getByText("Missed")).toHaveCount(1);
  await expect(page.getByRole("region", { name: "Stopped on purpose" })).toContainText("3 of 3 stopped");
  // The document without an answer takes one row, not one for each field.
  const wrong = (await db.query("select count(*) filter (where d.answered) + count(distinct m.document_id) filter (where not d.answered) as n from public.quality_mistakes('placeholder') m join public.benchmark_documents d using (document_id)")).rows[0].n;
  await expect(page.getByTestId("mistake")).toHaveCount(Number(wrong));
  await expect(page.getByTestId("mistake").first()).toContainText("Approved");
  await expect(page.getByTestId("mistake").filter({ hasText: "no usable answer" })).toHaveCount(1);
  // The same ten values that the accuracy counts: 200 for 20 documents.
  expect(s.fields_all).toBe(s.documents * 10);
  await expect(page.getByTestId("mistake").filter({ hasText: "no usable answer" })).toContainText("10 values and the lines");
  await expect(page.getByRole("group", { name: "Which documents to show" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Time" })).toContainText("Not measured yet");
  await page.getByText("How it was measured").click();
  await both(page, "quality");
  // Every trap leads to its document.
  await page.getByRole("region", { name: "Traps" }).getByRole("link").first().click();
  await expect(page).toHaveURL(/\/documents\//);
});

test("a failed block says so and keeps the rest", async ({ page }) => {
  await simulate(page, "error:mistakes");
  await page.goto("/quality");
  await expect(page.getByRole("region", { name: "Mistakes" }).getByRole("button", { name: "Retry" })).toBeVisible();
  await expect(page.getByTestId("quality-card")).toHaveCount(4);
  await simulate(page, "error:all");
  await page.goto("/quality");
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(1);
});
