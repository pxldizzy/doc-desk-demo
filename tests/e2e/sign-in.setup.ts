import { expect, test } from "@playwright/test";

test("owner signs in and lands on the page they asked for", async ({ page }) => {
  await page.goto("/queue?tab=all&days=30");
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByLabel("Email").fill(process.env.OWNER_EMAIL!);
  await page.getByLabel("Password").fill(process.env.OWNER_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/queue\?tab=all&days=30/);
  await expect(page.getByText("as of 25 Dec 2026, 18:00")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sample data" })).toHaveAttribute("aria-pressed", "true");
  await page.context().storageState({ path: "tests/.auth/owner.json" });
});
