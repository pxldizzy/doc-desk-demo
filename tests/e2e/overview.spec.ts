import { expect, test, type Page } from "@playwright/test";
import { expectNoOverflow, settled, shot } from "./helpers";

/** Counts rows on screen across all pages of the queue. */
async function countRows(page: Page) {
  await expect(page.getByTestId("range")).toBeVisible();
  let n = 0;
  for (;;) {
    n += await page.getByTestId("row").count();
    const next = page.getByRole("link", { name: "Next", exact: true });
    if (!(await next.count())) return n;
    const before = await page.getByTestId("range").textContent();
    await next.click();
    await expect(page.getByTestId("range")).not.toHaveText(before!);
  }
}
async function countInQueue(page: Page) {
  const back = page.url();
  await page.goto("/queue?tab=review");
  const n = await countRows(page);
  await page.goto(back);
  await settled(page);
  return n;
}
const card = (page: Page, label: string) => page.getByRole("link", { name: new RegExp(`^${label}`) });

for (const days of [7, 30, 90]) {
  test(`${days} days: each card opens exactly the documents it counted`, async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    const url = `/overview?days=${days}`;
    await page.goto(url);
    await expect(card(page, "Processed").getByTestId("value")).toHaveText(/^\d+$/);
    const processed = Number(await card(page, "Processed").getByTestId("value").textContent());
    const noTouch = Number((await card(page, "No-touch rate").textContent())!.match(/(\d+) of \d+ documents/)![1]);
    if (processed < 10) await expect(page.getByText("Not enough data")).toHaveCount(2);

    for (const [label, expected] of [["Processed", processed], ["No-touch rate", noTouch], ["Median time", processed]] as const) {
      await page.goto(url);
      await card(page, label).click();
      await expect(page).toHaveURL(/\/queue/);
      expect(await countRows(page), label).toBe(expected);
    }
    expect(errors).toEqual([]);
  });
}

test("each reason and each day opens exactly its documents", async ({ page }) => {
  await page.goto("/overview?days=30");
  await settled(page);
  const reasons = page.getByRole("region", { name: "Why documents stop" }).getByRole("link");
  const reasonLinks = await reasons.evaluateAll((els) => els.map((e) => ({ href: e.getAttribute("href")!, n: Number(e.querySelector("[data-testid=reason-count]")!.textContent) })));
  expect(reasonLinks.length).toBeGreaterThan(3);
  await page.getByText("Show as table").click();
  const dayLinks = await page.locator("details tbody tr").evaluateAll((trs) => trs.map((tr) => ({
    href: tr.querySelector("a")!.getAttribute("href")!, n: [...tr.querySelectorAll("td")].reduce((a, td) => a + Number(td.textContent), 0),
  })));
  expect(dayLinks.length).toBeGreaterThan(10);
  for (const { href, n } of [...reasonLinks, ...dayLinks]) {
    await page.goto(href);
    expect(await countRows(page), href).toBe(n);
  }
});

test("a click on a chart column opens that day", async ({ page }) => {
  await page.goto("/overview?days=7");
  await settled(page);
  await page.getByTestId("per-day-chart").getByTestId("block").first().click();
  await expect(page).toHaveURL(/tab=all&day=2026-12-/);
  await expect(page.getByTestId("row").first()).toBeVisible();
  await page.goto("/overview?days=90");
  await settled(page);
  await page.getByTestId("per-day-chart").locator("path[fill='var(--outcome-auto)']").first().click();
  await expect(page).toHaveURL(/tab=all&day=2026-/);
  await expect(page.getByTestId("row").first()).toBeVisible();
  // The first and the last filled columns open their own days, not a neighbour's.
  await page.goto("/overview?days=90");
  await settled(page);
  const days = await page.locator("details tbody a").evaluateAll((els) => els.map((e) => e.getAttribute("href")!));
  for (const [side, href] of [["last", days[0]!], ["first", days.at(-1)!]] as const) {
    await page.goto("/overview?days=90");
    await settled(page);
    const boxes = (await page.getByTestId("per-day-chart").locator("path[fill^='var(--outcome']").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON() as DOMRect))).sort((a, b) => a.x - b.x);
    const box = side === "last" ? boxes.at(-1)! : boxes[0]!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page).toHaveURL(new RegExp(`${href.replace("?", "\\?")}$`));
  }
});

test("one block is one document; 90 days are ordinary columns", async ({ page }) => {
  for (const days of [7, 30]) {
    await page.goto(`/overview?days=${days}`);
    await settled(page);
    const inTable = await page.locator("details tbody td").evaluateAll((tds) => tds.reduce((n, td) => n + Number(td.textContent), 0));
    expect(inTable).toBeGreaterThan(0);
    await expect(page.getByTestId("block")).toHaveCount(inTable);
  }
  const day = page.getByTestId("per-day-chart").getByRole("link").first();
  const label = (await day.getAttribute("aria-label"))!;
  await day.hover();
  await expect(page.getByTestId("day-tooltip")).toContainText(label.split(":")[0]!);
  await page.goto("/overview?days=90");
  await settled(page);
  await expect(page.getByTestId("block")).toHaveCount(0);
  await expect(page.getByTestId("per-day-chart").locator("path[fill='var(--outcome-auto)']").first()).toBeVisible();
});

test("headline and list match the Review tab, in the same order", async ({ page }) => {
  await page.goto("/queue");
  await settled(page);
  const inQueue = await page.getByTestId("row").getByRole("link").evaluateAll((els) => els.map((e) => e.getAttribute("href")));
  await page.goto("/overview");
  await settled(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${await countInQueue(page)} invoices need your decision`);
  await page.goto("/overview");
  await settled(page);
  const onOverview = await page.getByTestId("waiting").getByRole("link").evaluateAll((els) => els.map((e) => e.getAttribute("href")));
  expect(onOverview).toEqual(inQueue.slice(0, 8));
  await expect(page.getByRole("link", { name: /^Show all/ })).toHaveCount(0); // all 8 are already here
  await page.getByTestId("waiting").nth(2).getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`${onOverview[2]}$`));
});

test("urgent document first, and the page looks right", async ({ page }) => {
  await page.goto("/overview");
  const block = page.getByRole("region", { name: "Waiting for review" });
  const panel = page.getByTestId("first-panel");
  await expect(panel).toContainText("Bank account changed");
  await expect(panel).toContainText(/Earlier invoicesends in 3308This invoiceends in 1809/);
  await expect(page.getByTestId("row")).toHaveCount(8);
  await settled(page);
  await expect(page.getByTestId("row").last()).toBeVisible();
  await expectNoOverflow(page);
  await shot(page, "overview-30-desktop");
  await page.goto("/overview?days=90");
  await expect(page.getByTestId("per-day-chart").locator("path").first()).toBeVisible();
  await expect(page.getByTestId("row")).toHaveCount(8);
  await settled(page);
  await expect(page.getByTestId("row").last()).toBeVisible();
  await shot(page, "overview-90-desktop");
  await block.getByRole("link", { name: "Review this invoice" }).click();
  await expect(page.getByText("Bank account changed").first()).toBeVisible();
  await expect(page.getByText("Sample data is read-only")).toBeVisible();
  await settled(page);
  await expectNoOverflow(page);
  await shot(page, "document-desktop");
});
