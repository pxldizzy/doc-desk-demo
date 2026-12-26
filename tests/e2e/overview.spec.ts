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
const card = (page: Page, label: string) => page.getByRole("link", { name: new RegExp(`^${label}`) });

for (const days of [7, 30, 90]) {
  test(`${days} days: each card opens exactly the documents it counted`, async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    const url = `/overview?days=${days}`;
    await page.goto(url);
    const waiting = Number((await card(page, "Waiting now").locator("span").nth(1).textContent())!);
    const processed = Number((await card(page, "Processed").locator("span").nth(1).textContent())!);
    const noTouch = Number((await card(page, "No-touch rate").textContent())!.match(/(\d+) of \d+ documents/)![1]);
    if (processed < 10) await expect(page.getByText("Not enough data")).toHaveCount(2);

    for (const [label, expected] of [["Waiting now", waiting], ["Processed", processed], ["No-touch rate", noTouch], ["Median time", processed]] as const) {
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
  const reasons = page.getByRole("region", { name: "Why documents stop" }).getByRole("link");
  const reasonLinks = await reasons.evaluateAll((els) => els.map((e) => ({ href: e.getAttribute("href")!, n: Number(e.querySelectorAll("span span")[1]!.textContent) })));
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
  const column = page.getByTestId("per-day-chart").locator("path[fill='var(--outcome-auto)']").first();
  await column.click();
  await expect(page).toHaveURL(/tab=all&day=2026-12-/);
  await expect(page.getByTestId("row").first()).toBeVisible();
});

test("urgent document first, and the page looks right", async ({ page }) => {
  await page.goto("/overview");
  const block = page.getByRole("region", { name: "Needs attention" });
  await expect(block).toContainText("bank account changed");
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
  await block.getByRole("link", { name: "Review next" }).click();
  await expect(page.getByText("Bank account changed").first()).toBeVisible();
  await expect(page.getByText("Read-only for now")).toBeVisible();
  await settled(page);
  await expectNoOverflow(page);
  await shot(page, "document-desktop");
});
