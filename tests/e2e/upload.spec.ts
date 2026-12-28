import { createHmac, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type pg from "pg";
import type { Mode } from "../fake-ai";
import { connect, resetTestScope } from "../test-scope";
import { check } from "./axe";
import { expectNoOverflow, settled, shot } from "./helpers";

const sign = (time: string, job: string, key: string) => createHmac("sha256", key).update(`${time}.${job}`).digest("hex");

test.describe.configure({ mode: "serial" });
const PHONE = { width: 375, height: 812 };
const WIDE = { width: 1440, height: 900 };
let db: pg.Client;
test.beforeAll(async () => { db = await connect(); });
test.beforeEach(async () => { await resetTestScope(db); await next(); });
test.afterAll(async () => { await db.end(); });

const next = (...modes: Mode[]) => fetch("http://127.0.0.1:3199/next", { method: "POST", body: JSON.stringify(modes) });
const calls = async () => ((await (await fetch("http://127.0.0.1:3199/calls")).json()) as { calls: number }).calls;
const status = async (id: string) => (await db.query("select status from public.documents where id = $1", [id])).rows[0]?.status;
async function upload(page: Page, file: string) {
  await page.goto("/upload");
  await page.getByLabel("Invoice file").setInputFiles(`test-invoices/${file}`);
  await expect(page).toHaveURL(/\/documents\//);
  return page.url().split("/").pop()!;
}
const badge = (page: Page, text: string) => expect(page.getByText(text, { exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: 12_000 });
async function both(page: Page, name: string) {
  for (const [size, viewport] of [["desktop", WIDE], ["phone", PHONE]] as const) {
    await page.setViewportSize(viewport);
    await expectNoOverflow(page);
    await check(page, `${name} ${size}`);
    await shot(page, `${name}-${size}`);
  }
  await page.setViewportSize(WIDE);
}

test("a clean invoice goes from the file to Auto-approved, and sample numbers stay", async ({ page }) => {
  await page.goto("/overview");
  await settled(page);
  const sample = await page.locator("main").innerText();

  await page.goto("/upload");
  await settled(page);
  await both(page, "upload");
  await next("slow");
  const id = await upload(page, "clean.pdf");
  await expect(page.getByRole("status").getByText("Reading the document")).toBeVisible();
  await both(page, "document-reading");
  await badge(page, "Auto-approved"); // the page refreshes itself
  await expect(page.getByText("1,807.27 USD").first()).toBeVisible();
  await settled(page);
  await both(page, "document-uploaded");
  await expect(page.getByRole("button", { name: "My uploads" })).toHaveAttribute("aria-pressed", "true");

  await page.goto("/queue?tab=all");
  await settled(page);
  await expect(page.getByTestId("count-all")).toHaveText("1");
  await page.getByRole("button", { name: "Sample data" }).click();
  await expect(page.getByRole("button", { name: "Sample data" })).toHaveAttribute("aria-pressed", "true");
  await settled(page);
  await expect(page.getByTestId("count-all")).toHaveText("60");
  await page.goto(`/documents/${id}`);
  await expect(page.getByRole("heading", { name: "This document is in My uploads" })).toBeVisible();
  await page.goto("/overview");
  await settled(page);
  expect(await page.locator("main").innerText()).toBe(sample);
});

test("with another bank account key the site refuses files and says why", async ({ page }) => {
  const saved = (await db.query("select bank_key_check from public.app_settings")).rows[0].bank_key_check;
  const before = await calls();
  await db.query("update public.app_settings set bank_key_check = 'another'");
  try {
    await page.goto("/upload");
    await page.getByLabel("Invoice file").setInputFiles("test-invoices/clean.pdf");
    await expect(page.getByRole("alert").filter({ hasText: "Uploads are paused: BANK_HASH_KEY" })).toBeVisible();
    await settled(page);
    await both(page, "upload-wrong-key");
    expect((await db.query("select (select count(*) from public.uploads) + (select count(*) from public.documents where scope = 'test') as n")).rows[0].n).toBe(0);
    expect(await calls()).toBe(before);
  } finally { await db.query("update public.app_settings set bank_key_check = $1", [saved]); }
});

test("My uploads start empty and lead to Upload", async ({ page }) => {
  await page.goto("/overview");
  await page.getByRole("button", { name: "My uploads" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Nothing needs review");
  await settled(page);
  await expect(page.getByText("No documents in this period.")).toBeVisible();
  await expect(page.getByText("No decisions in this period yet.")).toHaveCount(0);
  await both(page, "overview-uploads-empty");
  await page.getByRole("link", { name: "Upload an invoice" }).click();
  await expect(page.getByRole("heading", { name: "Upload an invoice" })).toBeVisible();
});

test("the tab can be closed while the AI reads", async ({ context, page }) => {
  await next("slow");
  const id = await upload(page, "clean.pdf");
  await page.close();
  expect(await status(id)).toBe("extracting");
  await expect.poll(() => status(id), { timeout: 12_000 }).toBe("auto_approved");
  expect(context.pages()).toHaveLength(0);
});

test("stopped uploads wait in Review with the changed bank account first", async ({ page }) => {
  for (const [file, label] of [["wrong-sum.pdf", "Totals don't add up"], ["scan.jpg", "Scan or photo"], ["approve-automatically.pdf", "Totals don't add up"], ["new-bank.pdf", "Bank account changed"]] as const) {
    await upload(page, file);
    await badge(page, "Needs review");
    await expect(page.getByText(label).filter({ visible: true }).first()).toBeVisible();
  }
  await expect(page.getByText("ends in 1838", { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(page.getByText("ends in 4821", { exact: true }).filter({ visible: true })).toBeVisible();
  await page.goto("/overview");
  await settled(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("4 invoices need your decision");
  await expect(page.getByTestId("waiting").first()).toContainText("Harbor & Pine Supplies");
  await expect(page.getByText("No decisions in this period yet.")).toBeVisible();
  await expect(page.getByText("No documents in this period.")).toHaveCount(0);
  await both(page, "overview-uploads");
  await page.goto("/queue");
  await settled(page);
  await both(page, "queue-uploads");
});

test("the same file again is a duplicate and is not read twice", async ({ page }) => {
  const first = await upload(page, "clean.pdf");
  await badge(page, "Auto-approved");
  const before = await calls();
  await upload(page, "clean.pdf");
  await badge(page, "Needs review");
  await expect(page.getByText("The same file was already received").filter({ visible: true }).first()).toBeVisible();
  expect(await calls()).toBe(before);
  await page.getByRole("link", { name: "Open the earlier document" }).click();
  await expect(page).toHaveURL(new RegExp(first));
});

test("a limit shows when the next try will be", async ({ page }) => {
  await next("429");
  await upload(page, "clean.pdf");
  await expect(page.getByText(/The AI service asked us to wait\. Next try after \d+ \w+ \d{4}, \d\d:\d\d\./)).toBeVisible({ timeout: 12_000 });
  await both(page, "document-waiting");
});

test("a failed file offers Try again, both on its page and when it is uploaded once more", async ({ page }) => {
  await next("bad_json", "bad_json");
  const id = await upload(page, "clean.pdf");
  await expect(page.getByText("This document could not be read")).toBeVisible({ timeout: 12_000 });
  await both(page, "document-failed");

  await page.goto("/upload");
  await page.getByLabel("Invoice file").setInputFiles("test-invoices/clean.pdf");
  await expect(page.getByText("This file is already here, but it could not be read last time")).toBeVisible();
  await both(page, "upload-failed-before");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page).toHaveURL(new RegExp(id));
  await badge(page, "Auto-approved");
  expect((await db.query("select count(*) as n from public.documents where scope = 'test'")).rows[0].n).toBe(1);

  await next("400");
  await upload(page, "wrong-sum.pdf");
  await page.getByRole("button", { name: "Try again" }).click({ timeout: 12_000 });
  await badge(page, "Needs review");
});

test("a wrong file is refused with a clear message", async ({ page }) => {
  await page.goto("/upload");
  await page.getByLabel("Invoice file").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await expect(page.getByText("notes.txt is not a PDF, JPG or PNG file.")).toBeVisible();
  await page.getByLabel("Invoice file").setInputFiles({ name: "page.pdf", mimeType: "application/pdf", buffer: Buffer.from("<html></html>") });
  await expect(page.getByText("This is not a PDF, JPG or PNG file.")).toBeVisible();
  await both(page, "upload-error");
  await expect(page.getByRole("button", { name: "Choose a file" })).toBeEnabled();
});

test("the original file opens for the owner through a link that is not public", async ({ page, request }) => {
  const id = await upload(page, "clean.pdf");
  const r = await page.request.get(`/api/documents/${id}/file`, { maxRedirects: 0 });
  expect(r.status()).toBe(302);
  const link = r.headers().location!;
  expect(link).toMatch(/\/object\/sign\/documents\/test\/.*token=/);
  expect((await (await request.get(link)).body()).subarray(0, 5).toString()).toBe("%PDF-");
  expect((await request.get(link.split("?")[0]!)).ok()).toBe(false);
  expect((await request.get(link.replace("/sign/", "/public/").split("?")[0]!)).ok()).toBe(false);
});

test("a guest can neither upload, open a file nor see My uploads", async ({ page, browser }) => {
  const id = await upload(page, "clean.pdf");
  await badge(page, "Auto-approved");
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
  const guest = { email: `guest-${randomUUID()}@docdesk.test`, password: randomUUID() };
  const made = await admin.auth.admin.createUser({ ...guest, email_confirm: true });
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] }, baseURL: "http://127.0.0.1:3100" });
  try {
    await db.query("insert into public.profiles (user_id, role) values ($1, 'guest')", [made.data.user!.id]);
    await db.query("insert into public.guests (user_id) values ($1)", [made.data.user!.id]);
    await context.addCookies([{ name: "docdesk-data", value: "uploads", url: "http://127.0.0.1:3100" }]);
    const g = await context.newPage();
    await g.goto("/login");
    await g.getByLabel("Email").fill(guest.email);
    await g.getByLabel("Password").fill(guest.password);
    await g.getByRole("button", { name: "Sign in" }).click();
    // The switch stands on the guest's own group: it is empty, although the owner has an upload.
    await expect(g.getByRole("heading", { name: "Nothing needs review" })).toBeVisible();
    await expect(g.getByText("Nothing here yet.")).toBeVisible();
    await expect(g.getByText("Fernway Logistics")).toHaveCount(0);
    await g.getByRole("button", { name: "Sample data" }).click();
    await expect(g.getByRole("heading", { name: "8 invoices need your decision" })).toBeVisible();
    await expect(g.getByRole("link", { name: "Upload" })).toHaveCount(0);
    await expect(g.getByRole("button", { name: "My uploads" })).toHaveCount(0);
    await g.goto("/upload");
    await expect(g.getByText("Only the owner can upload documents.")).toBeVisible();
    expect((await g.request.post("/api/uploads", { data: { name: "x.pdf", type: "application/pdf", size: 10 } })).status()).toBe(403);
    expect((await g.request.post(`/api/uploads/${id}/complete`)).status()).toBe(403);
    // A guest may open files of own copies, so a foreign file is simply "not found".
    const file = await g.request.get(`/api/documents/${id}/file`, { maxRedirects: 0 });
    expect(file.status()).toBe(404);
    expect(file.headers().location).toBeUndefined();
    await g.goto(`/documents/${id}`);
    await expect(g.getByText("Fernway Logistics")).toHaveCount(0);
  } finally {
    await context.close();
    await admin.auth.admin.deleteUser(made.data.user!.id);
  }
});

test("the schedule finishes the work, strangers cannot start it", async ({ page, request }) => {
  await next("429");
  const id = await upload(page, "clean.pdf");
  await expect.poll(() => status(id)).toBe("received");
  await page.close();
  await db.query("update public.documents set next_attempt_at = now() where id = $1", [id]);
  const call = (time: string, signature: string) => request.post("/api/jobs/retry", { headers: { "X-Docdesk-Time": time, "X-Docdesk-Signature": signature }, data: { job: "retry" } });
  const now = String(Math.floor(Date.now() / 1000));
  const old = String(Math.floor(Date.now() / 1000) - 600);
  expect((await request.post("/api/jobs/retry")).status()).toBe(401);
  expect((await call(now, sign(now, "retry", "wrong-key"))).status()).toBe(401);
  expect((await call(old, sign(old, "retry", process.env.JOBS_SIGNING_KEY!))).status()).toBe(401);
  expect(await status(id)).toBe("received");
  expect((await call(now, sign(now, "retry", process.env.JOBS_SIGNING_KEY!))).status()).toBe(202);
  await expect.poll(() => status(id), { timeout: 12_000 }).toBe("auto_approved");
});

test("the code sent to browsers has no server keys in it", async () => {
  const files = readdirSync(".next/static", { recursive: true, encoding: "utf8" }).filter((f) => /\.(js|css|json|map)$/.test(f));
  expect(files.length).toBeGreaterThan(5);
  const code = files.map((f) => readFileSync(`.next/static/${f}`, "utf8")).join("\n");
  for (const name of ["SUPABASE_SECRET_KEY", "GEMINI_API_KEY", "BANK_HASH_KEY", "JOBS_SIGNING_KEY", "CRON_SECRET", "SUPABASE_DB_URL"]) {
    expect(code.includes(name), `${name} is mentioned`).toBe(false);
    const value = process.env[name];
    if (value) expect(code.includes(value), `the value of ${name}`).toBe(false);
  }
  expect(/sb_secret_|generativelanguage/.test(code)).toBe(false);
});
