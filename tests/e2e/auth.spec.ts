import { expect, test } from "@playwright/test";
import { shot } from "./helpers";

test.use({ storageState: { cookies: [], origins: [] } });

test("every page is closed without sign-in", async ({ page }) => {
  for (const path of ["/", "/overview", "/queue", "/upload", "/quality", "/documents/00000000-0000-4000-a000-000000000000", "/api/documents/00000000-0000-4000-a000-000000000000/file"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login/);
  }
});
test("the sign-in page says who made the site", async ({ page }) => {
  await page.goto("/login");
  const author = page.locator("footer");
  await expect(author).toHaveText("Made by Daniil Vasenkov.");
  await expect(author.getByRole("link")).toHaveAttribute("href", "https://github.com/pxldizzy");
  await expect(page.getByText("fictional documents")).toBeVisible();
});
test("a forged session cookie does not open the site", async ({ page, context }) => {
  const fake = Buffer.from(JSON.stringify({ access_token: "a.b.c", refresh_token: "x", expires_at: 9999999999 })).toString("base64url");
  await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${fake}`, url: "http://127.0.0.1:3100" }]);
  await page.goto("/overview");
  await expect(page).toHaveURL(/\/login/);
});
test("a wrong password gives a clear message and keeps the email", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("owner@docdesk.test");
  await page.getByLabel("Password").fill("definitely-wrong");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Email or password is incorrect.")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue("owner@docdesk.test");
  await shot(page, "login-error");
});
test("sign out closes the site again", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(process.env.OWNER_EMAIL!);
  await page.getByLabel("Password").fill(process.env.OWNER_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/overview/);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/overview");
  await expect(page).toHaveURL(/\/login/);
});
