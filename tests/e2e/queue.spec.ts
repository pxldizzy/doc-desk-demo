import { expect, test } from "@playwright/test";
import { expectNoOverflow, settled, shot } from "./helpers";

test("changed bank accounts come first, then the oldest", async ({ page }) => {
  await page.goto("/queue");
  await expect(page.getByTestId("row")).toHaveCount(8);
  await settled(page);
  await expect(page.getByTestId("row").last()).toBeVisible();
  const reasons = await page.getByTestId("row").evaluateAll((rows) => rows.map((r) => r.querySelectorAll("td")[4]!.textContent));
  expect(reasons.slice(0, 2)).toEqual(["Bank account changed", "Bank account changed"]);
  expect(reasons.slice(2)).not.toContain("Bank account changed");
  await expectNoOverflow(page);
  await shot(page, "queue-review-desktop");
});

test("tab counters match the tabs", async ({ page }) => {
  await page.goto("/queue?tab=all");
  await expect(page.getByTestId("count-all").filter({ hasText: /\d/ })).toHaveText("60");
  await expect(page.getByTestId("row")).toHaveCount(25);
  await settled(page);
  await expect(page.getByTestId("row").last()).toBeVisible();
  await shot(page, "queue-all-desktop");
  for (const tab of ["review", "auto_approved", "approved", "rejected", "failed", "all"]) {
    await page.goto(`/queue?tab=${tab}`);
    const n = await page.getByTestId(`count-${tab}`).filter({ hasText: /\d/ }).textContent();
    await expect(page.getByTestId("range")).toHaveText(new RegExp(`of ${n}$`));
  }
});

test("search and reason live in the address and survive a reload", async ({ page }) => {
  await page.goto("/queue?tab=all");
  await page.getByRole("searchbox").fill("harbor");
  await expect(page).toHaveURL(/q=harbor/);
  await expect(page.getByTestId("row").first()).toContainText("Harbor");
  await page.getByRole("combobox").selectOption("bank_changed");
  await expect(page).toHaveURL(/q=harbor&reason=bank_changed/);
  await expect(page.getByTestId("row")).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole("searchbox")).toHaveValue("harbor");
  await expect(page.getByTestId("row")).toHaveCount(1);
  await page.getByRole("searchbox").fill("zzz");
  await expect(page.getByText("No matches for these filters.")).toBeVisible();
  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(page.getByTestId("range")).toHaveText("1–25 of 60");
  await expect(page.getByRole("searchbox")).toHaveValue("");
});

test("sorting by decision time puts the slowest first", async ({ page }) => {
  await page.goto("/queue?tab=all&decided=1&sort=time");
  await expect(page.getByTestId("row").first()).toContainText("1d 2h");
  await page.getByRole("link", { name: "Remove filter: Decided only" }).click();
  await expect(page).not.toHaveURL(/decided/);
});

test("odd addresses do not break the page", async ({ page }) => {
  for (const url of ["/queue?tab=nope&reason=x&day=2026-99-99&page=-4", "/queue?tab=all&page=999", "/queue?tab=all&q=%25%27%22%3B"]) {
    await page.goto(url);
    await expect(page.getByRole("heading", { name: "Queue" })).toBeVisible();
    await expect(page.getByText("Couldn't load")).toHaveCount(0);
  }
  await page.goto("/documents/not-an-id");
  await expect(page.getByText("Document not found")).toBeVisible();
  await page.goto("/documents/00000000-0000-4000-a000-000000000000");
  await expect(page.getByText("Document not found")).toBeVisible();
});
