import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import type pg from "pg";
import { connect } from "../test-scope";
import { check } from "./axe";
import { expectNoOverflow, settled } from "./helpers";

let db: pg.Client;
const emails = new Set<string>();
test.beforeAll(async () => { db = await connect(); });
test.afterAll(async () => {
  // Only the guests opened by this file.
  const ids = (await db.query("select id from auth.users where email = any($1)", [[...emails]])).rows.map((r) => r.id);
  await db.query("delete from public.documents where guest_id = any($1)", [ids]);
  await db.query("delete from auth.users where id = any($1)", [ids]);
  await db.end();
});
async function who(context: BrowserContext) {
  const cookie = (await context.cookies()).find((c) => c.name === "docdesk-guest")!;
  expect(cookie.httpOnly).toBe(true);
  const { email } = JSON.parse(decodeURIComponent(cookie.value)) as { email: string };
  emails.add(email);
  return (await db.query("select id from auth.users where email=$1", [email])).rows[0]?.id as string;
}
async function open(page: Page) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Open the demo" }).click();
  await expect(page).toHaveURL(/\/overview/);
  return who(page.context());
}
const sample = (page: Page, title: string) => page.getByTestId("demo-sample").filter({ hasText: title }).getByRole("button");
async function both(page: Page, name: string) {
  for (const [size, viewport] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 375, height: 812 }]] as const) {
    await page.setViewportSize(viewport);
    await expectNoOverflow(page);
    await check(page, `${name} ${size}`);
    await page.screenshot({ path: `test-results/shots/${name}-${size}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test("one button, then a changed bank account stops, is confirmed and approved", async ({ page }) => {
  await open(page);
  await settled(page);
  await expect(page.getByRole("heading", { name: "Try 5 sample invoices" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Upload", exact: true })).toHaveCount(0);
  await both(page, "guest-overview");

  // Sample data: only a look, and the way to an invoice that can be decided on.
  await page.getByRole("link", { name: "View this invoice" }).click();
  await expect(page.getByText("Sample data is read-only.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Approve|Reject/ })).toHaveCount(0);
  await both(page, "guest-sample-document");
  await page.getByRole("link", { name: "Try a sample invoice to make a decision" }).click();
  await expect(page.getByRole("heading", { name: "Try 5 sample invoices" })).toBeVisible();

  await sample(page, "New bank account").click();
  await expect(page).toHaveURL(/\/documents\//);
  await expect(page.getByText("new-bank.pdf · Sample invoice").filter({ visible: true })).toBeVisible();
  await expect(page.getByText("Recorded AI response").filter({ visible: true })).toBeVisible();
  await expect(page.getByText("of 27 Dec 2026").filter({ visible: true })).toBeVisible();
  await expect(page.locator("canvas")).toHaveCount(1);
  await both(page, "guest-document");
  await page.getByRole("button", { name: "Approve" }).click();
  const dialog = page.getByRole("dialog", { name: "The bank account is new" });
  await dialog.getByLabel("I confirmed this account with the supplier").check();
  await dialog.getByRole("button", { name: "Approve" }).click();
  await expect(page).toHaveURL(/\/queue\?tab=review&after=/);
  await expect(page.getByText("Approved:")).toBeVisible();
  await page.getByRole("button", { name: "Return to review" }).click();
  await expect(page).toHaveURL(/\/documents\//);
  await page.goto("/queue?tab=review");
  await expect(page.getByRole("cell", { name: "Sample invoice" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Upload" })).toHaveCount(0);
  await page.getByRole("link", { name: "Overview" }).click();
  await expect(page.getByRole("link", { name: "Review this invoice" })).toBeVisible();
  await expect(sample(page, "New bank account")).toContainText("Needs review");
});

test("all five samples open with the expected result, and a scan shows its picture", async ({ page }) => {
  await open(page);
  for (const [title, text] of [["Clean invoice", "Auto-approved"], ["Wrong total", "Lines add up to"], ["Note to the AI", "Lines add up to"], ["Scan", "scan or a photo"]] as const) {
    await page.goto("/overview");
    await sample(page, title).click();
    await expect(page).toHaveURL(/\/documents\//);
    await expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible();
  }
  await expect(page.locator("section[aria-label=\"Original document\"] img")).toHaveCount(1);
  await page.goto("/overview");
  await settled(page);
  await both(page, "guest-overview-used");
});

test("a guest cannot reach uploads, exports or another guest, and comes back to the same demo", async ({ page, browser }, info) => {
  const id = await open(page);
  await sample(page, "Clean invoice").click();
  await expect(page).toHaveURL(/\/documents\//);
  const mine = page.url();
  const doc = mine.split("/").pop()!;
  expect((await page.request.get(`/api/documents/${doc}/file`)).headers()["content-type"]).toBe("application/pdf");
  expect((await page.request.get("/api/export?tab=all&format=en")).status()).toBe(403);
  expect((await page.request.post("/api/uploads", { data: { name: "a.pdf", type: "application/pdf", size: 10 } })).status()).toBe(403);
  await page.goto("/upload");
  await expect(page.getByText("Only the owner can upload documents.")).toBeVisible();
  await page.goto("/queue?tab=all");
  await expect(page.getByRole("group", { name: /Which documents/ })).toContainText("My copies");
  await expect(page.getByText(/^Export/)).toHaveCount(0);

  const other = await browser.newContext({ baseURL: info.project.use.baseURL });
  const stranger = await other.newPage();
  expect(await open(stranger)).not.toBe(id);
  await stranger.goto(mine);
  await expect(stranger.getByRole("heading", { name: /not found|could not be found/i })).toBeVisible();
  expect((await stranger.request.get(`/api/documents/${doc}/file`)).status()).toBe(404);
  await other.close();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  expect(await open(page)).toBe(id);
});

test("after 24 hours the demo is closed, and a new one can be opened", async ({ page }) => {
  const id = await open(page);
  await sample(page, "Clean invoice").click();
  await expect(page).toHaveURL(/\/documents\//);
  const doc = page.url().split("/").pop()!;
  await db.query("update public.guests set expires_at = now() where user_id=$1", [id]);
  await page.goto("/overview");
  await expect(page.getByRole("heading", { name: "This demo has ended" })).toBeVisible();
  expect((await page.request.get(`/api/documents/${doc}/file`)).status()).toBe(403);
  await both(page, "guest-ended");
  await page.getByRole("button", { name: "Open a new demo" }).click();
  await expect(page.getByRole("heading", { name: "Try 5 sample invoices" })).toBeVisible();
  expect(await who(page.context())).not.toBe(id);
});
