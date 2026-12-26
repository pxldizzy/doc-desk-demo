import { expect, test } from "@playwright/test";
import { expectNoOverflow, settled, shot } from "./helpers";

const PAGES = [["overview", "/overview"], ["overview-7", "/overview?days=7"], ["overview-90", "/overview?days=90"], ["queue-review", "/queue"], ["queue-all", "/queue?tab=all"], ["queue-filters", "/queue?tab=all&days=90&decided=1&sort=time"]] as const;
for (const [name, path] of PAGES) {
  test(`375 px: ${name}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByTestId("card").first()).toBeVisible();
    await settled(page);
    await expect(page.getByTestId("row").first()).toBeHidden();
    await expectNoOverflow(page);
    // Comfortable to tap: every control in the page body is at least 36 px high.
    const small = await page.locator("main a:visible, main button:visible, main select:visible, main input:visible").evaluateAll((els) =>
      els.filter((e) => e.getBoundingClientRect().height < 36).map((e) => `${e.textContent} ${e.getBoundingClientRect().height}`));
    expect(small).toEqual([]);
    if (path.startsWith("/queue")) {
      const current = page.locator("nav[aria-label='Queue tabs'] a[aria-current]");
      await expect(current).toHaveCount(1);
      await expect(current).toHaveText(/\d/);
      await expect(current).toBeInViewport({ ratio: 1 });
    }
    await expect(page.getByText("Decided in —").filter({ visible: true })).toHaveCount(0);
    await shot(page, `${name}-phone`);
  });
}
test("375 px: first invoice as a card, four more rows, then the rest", async ({ page }) => {
  await page.goto("/overview");
  await settled(page);
  await expect(page.getByTestId("first-card")).toContainText(/Earlier invoicesends in 3308This invoiceends in 1809/);
  await expect(page.getByTestId("first-panel")).toBeHidden();
  await expect(page.getByTestId("waiting").filter({ visible: true })).toHaveCount(4);
  await page.getByRole("link", { name: "Show all 8" }).tap();
  await expect(page).toHaveURL(/\/queue\?tab=review$/);
  await expect(page.getByTestId("card")).toHaveCount(8);
});
test("375 px: a tap on a day opens it, blocks and columns alike", async ({ page }) => {
  for (const [days, mark] of [[30, "[data-testid=block]"], [90, "path[fill='var(--outcome-auto)']"]] as const) {
    await page.goto(`/overview?days=${days}`);
    await settled(page);
    await page.getByTestId("per-day-chart").locator(mark).first().tap();
    await expect(page).toHaveURL(/tab=all&day=2026-/);
    await expect(page.getByTestId("card").first()).toBeVisible();
  }
});
test("375 px: open a document from the queue", async ({ page }) => {
  await page.goto("/queue");
  await page.getByTestId("card").first().getByRole("link").tap();
  await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
  await settled(page);
  await expectNoOverflow(page);
  await shot(page, "document-phone");
});
