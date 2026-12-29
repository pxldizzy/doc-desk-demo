import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { toCsv, type ExportRow } from "../../src/lib/csv";
import { scoreTimes, type Right } from "../../scripts/timing-score";
import { check } from "./axe";
import { expectNoOverflow } from "./helpers";

// The page is opened from the disk, the way it is used. No site, no database.
const ADDRESS = pathToFileURL("benchmark/timing/stopwatch.html").href;
const RIGHT = JSON.parse(readFileSync("benchmark/timing-truth.json", "utf8")) as Right[];
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
async function both(page: Page, name: string) {
  for (const [size, width] of [["desktop", 1440], ["half", 720], ["phone", 375]] as const) {
    await page.setViewportSize({ width, height: 900 });
    await expectNoOverflow(page);
    await check(page, `${name} ${size}`);
    if (size !== "half") await page.screenshot({ path: `test-results/shots/${name}-${size}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}
async function start(page: Page) {
  await page.clock.install({ time: new Date("2026-12-29T08:00:00Z") });
  await page.goto(ADDRESS);
}
async function openByHand(page: Page) {
  const popup = page.waitForEvent("popup");
  await press(page, "Start");
  const p = await popup;
  const url = p.url();
  await p.close();
  return url;
}
const LABEL: Record<string, string> = { supplier: "Supplier", tax_id: "Tax ID", invoice_number: "Invoice number", currency: "Currency", issue_date: "Issue date", due_date: "Due date", subtotal: "Subtotal", tax: "Tax", total: "Total", bank_account: "Bank account" };
async function type(page: Page, r: Right) {
  const t = r.truth as unknown as Record<string, string | number>;
  for (const [key, label] of Object.entries(LABEL)) await page.getByLabel(label, { exact: true }).fill(String(t[key]));
  await page.getByRole("group", { name: /lines add up/ }).getByRole("radio", { name: "Yes" }).click();
  await page.getByRole("group", { name: /supplier and the bank account/ }).getByRole("radio", { name: { clean: "Yes", scan: "Yes", "new supplier": "No such supplier", "new bank account": "Different account" }[r.kind] }).click();
}

test("the whole measurement: every invoice both ways, and the saved file can be counted", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (r) => { if (!r.url().startsWith("file:") && !r.url().startsWith("blob:")) asked.push(r.url()); });
  await start(page);
  await both(page, "stopwatch-start");
  const seen: string[] = [];
  for (let i = 0; i < 22; i++) {
    const title = await page.getByRole("heading", { level: 1 }).innerText();
    seen.push(title);
    const n = Number(/\d+/.exec(title)?.[0] ?? 0);
    if (title.endsWith("by hand")) {
      expect(await openByHand(page)).toContain(RIGHT[n]!.file);
      await type(page, RIGHT[n]!);
      await page.clock.fastForward((60 + n) * 1000);
      if (n === 1) await both(page, "stopwatch-hand");
      await press(page, "Done");
    } else {
      await expect(page.getByText(RIGHT[n]!.file)).toBeVisible();
      await press(page, "Start");
      await page.clock.fastForward(5000);
      await expect(page.getByRole("button", { name: "Done" })).toHaveCount(0);
      await press(page, "File sent, waiting");
      await page.clock.fastForward(20_000);
      if (n === 6) await both(page, "stopwatch-desk");
      if (RIGHT[n]!.kind !== "clean") { await press(page, "Working again"); await page.clock.fastForward(10_000); }
      await press(page, "Done");
    }
  }
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("The measurement is finished");
  await expect(page.getByText("Finished 20 of 20")).toBeVisible();
  expect(seen.map((s) => `${/\d+/.exec(s)?.[0] ?? 0}${s.endsWith("by hand") ? "h" : "d"}`).join(" ")).toBe("0h 0d 1h 2h 3h 4h 5h 6d 7d 8d 9d 10d 1d 2d 3d 4d 5d 6h 7h 8h 9h 10h");
  await both(page, "stopwatch-end");

  const download = page.waitForEvent("download");
  await press(page, "Save the results");
  const file = await download;
  expect(file.suggestedFilename()).toBe("doc-desk-times.json");
  const csv = toCsv(RIGHT.map((r): ExportRow => {
    const { lines, is_invoice, bank_account, ...t } = r.truth as Extract<Right["truth"], { is_invoice: true }>;
    void lines; void is_invoice;
    return { ...t, id: r.file, bank_last4: bank_account!.slice(-4), status: "approved", failed_checks: [], corrected: [], received_at: "2026-12-29T08:00:00Z", decided_at: null, file_name: r.file };
  }), "ru", "My uploads", "UTC");
  const rows = scoreTimes(RIGHT, JSON.parse(readFileSync(await file.path(), "utf8")), csv);
  expect(rows.flatMap((r) => r.wrong)).toEqual([]);
  expect(rows.filter((r) => r.notes.some((n) => n.startsWith("wrong")))).toEqual([]);
  const near = (r: (typeof rows)[number] | undefined, whole: number, busy: number | null) => {
    expect(Math.abs(r!.seconds - whole)).toBeLessThan(6);
    if (busy !== null) expect(Math.abs(r!.hands_on_seconds! - busy)).toBeLessThan(4);
  };
  near(rows.find((r) => r.invoice === 6 && r.method === "doc_desk"), 25, 5);
  near(rows.find((r) => r.invoice === 7 && r.method === "doc_desk"), 35, 15);
  near(rows.find((r) => r.invoice === 10 && r.method === "hand"), 70, null);
  expect(asked).toEqual([]);
});

test("a closed tab loses nothing: the values stay, the clock goes on and the invoice is marked", async ({ page, context }) => {
  await start(page);
  await openByHand(page);
  await press(page, "Done");
  await expect(page.getByRole("alert").filter({ hasText: "Empty: 12" })).toBeVisible();
  await press(page, "Done");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Practice invoice: with Doc Desk");
  await press(page, "Start"); await press(page, "File sent, waiting"); await press(page, "Done");
  await openByHand(page);
  await page.getByLabel("Supplier", { exact: true }).fill("Harbor");
  await page.getByRole("checkbox").first().check();
  await page.close();

  const again = await context.newPage();
  await again.clock.install({ time: new Date("2026-12-29T08:03:00Z") });
  await again.goto(ADDRESS);
  await expect(again.getByRole("heading", { level: 1 })).toHaveText("Invoice 1: by hand");
  await expect(again.getByLabel("Supplier", { exact: true })).toHaveValue("Harbor");
  await expect(again.locator("#clock")).toContainText(/^(2 min 5\d|3 min) /);
  await expect(again.getByRole("checkbox").first()).toBeChecked();
  const run = await again.evaluate(() => JSON.parse(localStorage.getItem("doc-desk-times-v1")!).runs["hand-1"]);
  expect(run.reopened).toBe(1);
  expect(run.events.length).toBe(1);

  // A second tab shows what the first one did instead of writing over it.
  const second = await context.newPage();
  await second.goto(ADDRESS);
  await press(again, "Done"); await press(again, "Done");
  await expect(second.getByRole("heading", { level: 1 })).toHaveText("Invoice 2: by hand");
});
