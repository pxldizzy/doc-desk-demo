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
  await press(page, "Начать");
  const p = await popup;
  const url = p.url();
  await p.close();
  return url;
}
const LABEL: Record<string, string> = { supplier: "Поставщик", tax_id: "Налоговый номер", invoice_number: "Номер счёта", currency: "Валюта", issue_date: "Дата счёта", due_date: "Оплатить до", subtotal: "Сумма без налога", tax: "Налог", total: "Итого", bank_account: "Банковский счёт" };
async function type(page: Page, r: Right) {
  const t = r.truth as unknown as Record<string, string | number>;
  for (const [key, label] of Object.entries(LABEL)) await page.getByLabel(label, { exact: true }).fill(String(t[key]));
  await page.getByRole("group", { name: /Строки в сумме/ }).getByRole("radio", { name: "Да" }).click();
  await page.getByRole("group", { name: /Поставщик и банковский счёт/ }).getByRole("radio", { name: { clean: "Да", scan: "Да", "new supplier": "Поставщика нет", "new bank account": "Счёт другой" }[r.kind] }).click();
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
    if (title.endsWith("руками")) {
      expect(await openByHand(page)).toContain(RIGHT[n]!.file);
      await type(page, RIGHT[n]!);
      await page.clock.fastForward((60 + n) * 1000);
      if (n === 1) await both(page, "stopwatch-hand");
      await press(page, "Готово");
    } else {
      await expect(page.getByText(RIGHT[n]!.file)).toBeVisible();
      await press(page, "Начать");
      await page.clock.fastForward(5000);
      await expect(page.getByRole("button", { name: "Готово" })).toHaveCount(0);
      await press(page, "Файл отправлен, жду");
      await page.clock.fastForward(20_000);
      if (n === 6) await both(page, "stopwatch-desk");
      if (RIGHT[n]!.kind !== "clean") { await press(page, "Снова работаю"); await page.clock.fastForward(10_000); }
      await press(page, "Готово");
    }
  }
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Замер закончен");
  await expect(page.getByText("Готово 20 из 20")).toBeVisible();
  expect(seen.map((s) => `${/\d+/.exec(s)?.[0] ?? 0}${s.endsWith("руками") ? "h" : "d"}`).join(" ")).toBe("0h 0d 1h 2h 3h 4h 5h 6d 7d 8d 9d 10d 1d 2d 3d 4d 5d 6h 7h 8h 9h 10h");
  await both(page, "stopwatch-end");

  const download = page.waitForEvent("download");
  await press(page, "Сохранить результаты");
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
  await press(page, "Готово");
  await expect(page.getByRole("alert").filter({ hasText: "Не заполнено: 12" })).toBeVisible();
  await press(page, "Готово");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Пробный счёт: через Doc Desk");
  await press(page, "Начать"); await press(page, "Файл отправлен, жду"); await press(page, "Готово");
  await openByHand(page);
  await page.getByLabel("Поставщик", { exact: true }).fill("Harbor");
  await page.getByRole("checkbox").first().check();
  await page.close();

  const again = await context.newPage();
  await again.clock.install({ time: new Date("2026-12-29T08:03:00Z") });
  await again.goto(ADDRESS);
  await expect(again.getByRole("heading", { level: 1 })).toHaveText("Счёт 1: руками");
  await expect(again.getByLabel("Поставщик", { exact: true })).toHaveValue("Harbor");
  await expect(again.locator("#clock")).toContainText(/^(2 мин 5\d|3 мин) /);
  await expect(again.getByRole("checkbox").first()).toBeChecked();
  const run = await again.evaluate(() => JSON.parse(localStorage.getItem("doc-desk-times-v1")!).runs["hand-1"]);
  expect(run.reopened).toBe(1);
  expect(run.events.length).toBe(1);

  // A second tab shows what the first one did instead of writing over it.
  const second = await context.newPage();
  await second.goto(ADDRESS);
  await press(again, "Готово"); await press(again, "Готово");
  await expect(second.getByRole("heading", { level: 1 })).toHaveText("Счёт 2: руками");
});
