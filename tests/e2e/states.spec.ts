import { expect, test } from "@playwright/test";
import { expectNoOverflow, shot, simulate } from "./helpers";

test("one broken block does not break the others, and Retry recovers it", async ({ page }, info) => {
  await simulate(page, "error:perday");
  await page.goto("/overview");
  await expect(page.getByText("Couldn't load the chart.")).toBeVisible();
  await expect(page.getByRole("link", { name: /^Processed/ })).toBeVisible();
  await simulate(page, "off");
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByTestId("per-day-chart")).toBeVisible();
  await expect(page.getByText("Couldn't load")).toHaveCount(0);
  await simulate(page, "error:review.waiting.period.perday.reasons.latest");
  await page.goto("/overview");
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(8);
  await expectNoOverflow(page);
  await shot(page, `overview-error-${info.project.name}`);
});
test("overview shows placeholders while loading", async ({ page }, info) => {
  await simulate(page, "slow:review.waiting.period.perday.reasons.latest");
  await page.goto("/overview", { waitUntil: "commit" });
  await expect(page.getByRole("status", { name: "Loading documents" })).toBeVisible();
  await expect(page.getByRole("status", { name: "Loading waiting invoices" })).toBeVisible();
  await expect(page.getByText("Median time", { exact: true })).toBeVisible();
  await expectNoOverflow(page);
  await shot(page, `overview-loading-${info.project.name}`);
  await expect(page.getByRole("heading", { name: "8 invoices need your decision" })).toBeVisible();
});
test("overview when nothing waits", async ({ page }, info) => {
  await simulate(page, "empty:review.waiting.reasons.latest");
  await page.goto("/overview");
  await expect(page.getByRole("heading", { level: 1, name: "Nothing needs review" })).toBeVisible();
  await expect(page.getByText("New documents that fail a check will appear here.")).toBeVisible();
  await expect(page.getByText("Nothing is stopped right now.")).toBeVisible();
  await expect(page.getByText("No documents yet.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Review this invoice" })).toHaveCount(0);
  await expectNoOverflow(page);
  await shot(page, `overview-empty-${info.project.name}`);
});
test("the reason stays readable when the details fail to load", async ({ page }) => {
  await simulate(page, "error:details");
  await page.goto("/overview");
  await expect(page.getByText(/^Bank account ends in 1809/).filter({ visible: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Review this invoice" })).toBeVisible();
});
test("queue: loading, error and empty", async ({ page }, info) => {
  await simulate(page, "slow:rows.counts");
  await page.goto("/queue", { waitUntil: "commit" });
  await expect(page.getByRole("status", { name: "Loading documents" })).toBeVisible();
  await expect(page.getByRole("searchbox")).toBeVisible();
  await shot(page, `queue-loading-${info.project.name}`);
  await simulate(page, "error:rows.counts");
  await page.goto("/queue?tab=all&q=harbor");
  await expect(page.getByText("Couldn't load the documents.")).toBeVisible();
  await expect(page.getByRole("searchbox")).toHaveValue("harbor");
  await shot(page, `queue-error-${info.project.name}`);
  await simulate(page, "off");
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByTestId("range")).toBeVisible();
  await page.goto("/queue?tab=auto_approved&reason=duplicate");
  await expect(page.getByText("No matches for these filters.")).toBeVisible();
  await expectNoOverflow(page);
  await shot(page, `queue-empty-${info.project.name}`);
});
