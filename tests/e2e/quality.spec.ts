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
  await expect(page.getByRole("region", { name: "Time" })).toHaveCount(0);
  await page.getByText("How it was measured").click();
  await both(page, "quality");
  // Every trap leads to its document.
  await page.getByRole("region", { name: "Traps" }).getByRole("link").first().click();
  await expect(page).toHaveURL(/\/documents\//);
  // The day of the date checks is not called the day of the answer.
  const address = page.url();
  await page.getByRole("button", { name: "My uploads" }).click();
  await expect(page.getByRole("button", { name: "My uploads" })).toHaveAttribute("aria-pressed", "true");
  await page.goto(address);
  await expect(page.getByText("Recorded AI response. Dates are compared with 28 Dec 2026.").filter({ visible: true })).toBeVisible();
});

test("an earlier measurement is named below the latest one", async ({ page }) => {
  await page.goto("/quality");
  await settled(page);
  await expect(page.getByRole("region", { name: "Earlier measurement" })).toHaveCount(0);
  // The same documents, once more as an earlier run in which two more values were wrong.
  const latest = (await db.query("update public.benchmark_runs set round = 2 where part = 'placeholder' returning id")).rows[0].id;
  const run = (await db.query("insert into public.benchmark_runs (part, round, model, fingerprint, measured_on, checked_as_of) values ('placeholder', 1, 'made-up answers', 'earlier', '2026-12-27', '2026-12-27') returning id")).rows[0].id;
  await db.query("insert into public.benchmark_results select $2, document_id, position, kind, trap, new_supplier, expected_reason, reason_found, answered from public.benchmark_results where run_id = $1", [latest, run]);
  await db.query("insert into public.benchmark_fields select $2, f.document_id, field, expected, found, correct and not (r.position in (1, 3) and field = 'total') from public.benchmark_fields f join public.benchmark_results r using (run_id, document_id) where run_id = $1", [latest, run]);
  const h = (await db.query("select * from public.quality_history('placeholder')")).rows[0];
  expect(h).toMatchObject({ fields_right: 185, fields_all: 200, missed: 4 });
  await page.reload();
  await settled(page);
  const earlier = page.getByRole("region", { name: "Earlier measurement" });
  await expect(earlier).toContainText("27 Dec 2026 · 20 other documents · 4 missed errors · 185 of 200 values right");
  await expect(page.getByTestId("quality-card").filter({ hasText: "Field accuracy" })).toContainText("187 of 200");
  await expect(page.getByRole("region", { name: "Traps" }).getByRole("listitem")).toHaveCount(5);
  await both(page, "quality-earlier");
  await simulate(page, "error:history");
  await page.reload();
  await expect(earlier.getByRole("button", { name: "Retry" })).toBeVisible();
  await simulate(page, "");
});

test("the time: both medians, the hands-on time and every invoice, the slower one included", async ({ page }) => {
  for (let i = 1; i <= 10; i++) {
    const kind = { 3: "scan", 7: "new supplier", 9: "new bank account" }[i] ?? "clean";
    await db.query("insert into public.benchmark_times (part, invoice, method, kind, seconds, hands_on_seconds, mistakes, interrupted) values ('placeholder', $1, 'hand', $2, $3, null, $4, $5), ('placeholder', $1, 'doc_desk', $2, $6, $7, 0, false)",
      [i, kind, 100 + i, i === 2 ? 1 : 0, i === 5, i === 3 ? 340 : 20 + i, 5 + i]);
    if (i === 9) { await page.goto("/quality"); await settled(page); await expect(page.getByTestId("quality-card")).toHaveCount(4); await expect(page.getByRole("region", { name: "Time" })).toHaveCount(0); }
  }
  await page.goto("/quality");
  await settled(page);
  const time = page.getByRole("region", { name: "Time" });
  const medians = (await db.query("select * from public.quality_times('placeholder') order by method desc")).rows;
  expect(medians).toMatchObject([{ median_seconds: 105.5, mistakes: 1 }, { median_seconds: 26.5, median_hands_on: 10.5 }]);
  await expect(time.locator("dl > div").nth(0)).toContainText("1m 46s1 wrong value of 100");
  await expect(time.locator("dl > div").nth(1)).toContainText("27s11s hands-on time0 wrong values of 100");
  await expect(time).toContainText("By hand, text could be copied from a PDF and the scan was retyped.");
  await expect(time).toContainText("Doc Desk was slower on 1 of 10 invoices.");
  await time.getByText("Time for each invoice").click();
  await expect(time.getByTestId("time-pair")).toHaveCount(10);
  await expect(time.getByTestId("time-pair").filter({ hasText: "slower" })).toHaveText(/3, scan.*5m 40s/);
  await expect(time.getByTestId("time-pair").filter({ hasText: "interrupted" })).toHaveCount(1);
  await both(page, "quality-time");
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
