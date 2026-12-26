import { expect, test } from "@playwright/test";
import { expectNoOverflow, settled, shot } from "./helpers";

const PAGES = [["overview", "/overview"], ["overview-7", "/overview?days=7"], ["overview-90", "/overview?days=90"], ["queue-review", "/queue"], ["queue-filters", "/queue?tab=all&days=90&decided=1&sort=time"]] as const;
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
    await shot(page, `${name}-phone`);
  });
}
test("375 px: open a document from the queue", async ({ page }) => {
  await page.goto("/queue");
  await page.getByTestId("card").first().getByRole("link").tap();
  await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
  await settled(page);
  await expectNoOverflow(page);
  await shot(page, "document-phone");
});
