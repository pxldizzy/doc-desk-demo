import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import type pg from "pg";
import { connect, resetTestScope } from "../test-scope";
import { check } from "./axe";
import { expectNoOverflow, settled, shot } from "./helpers";

test.describe.configure({ mode: "default" });
const PHONE = { width: 375, height: 812 };
const WIDE = { width: 1440, height: 900 };
let db: pg.Client;
test.beforeAll(async () => { db = await connect(); });
test.beforeEach(async () => { await resetTestScope(db); });
test.afterAll(async () => { await resetTestScope(db); await db.end(); });

async function upload(page: Page, file: string) {
  await page.goto("/upload");
  await page.getByLabel("Invoice file").setInputFiles(`test-invoices/${file}`);
  await expect(page).toHaveURL(/\/documents\//);
  const id = page.url().split("/").pop()!;
  await expect.poll(() => status(id), { timeout: 12_000 }).toMatch(/needs_review|auto_approved/);
  return id;
}
const status = async (id: string) => (await db.query("select status from public.documents where id = $1", [id])).rows[0]?.status;
const approvals = async (id: string) => (await db.query("select count(*) as n from public.events where document_id = $1 and to_status = 'approved'", [id])).rows[0].n;
const viewer = (page: Page) => page.getByRole("region", { name: "Original document" });
/** The page is ready for keys once the document itself is drawn. */
async function show(page: Page, id: string) {
  await page.goto(`/documents/${id}`);
  await drawn(page);
}
const drawn = (page: Page) => expect(page.locator("section[aria-label=\"Original document\"]").locator("canvas, img")).toHaveCount(1);
async function both(page: Page, name: string) {
  for (const [size, viewport] of [["desktop", WIDE], ["phone", PHONE]] as const) {
    await page.setViewportSize(viewport);
    await expectNoOverflow(page);
    await check(page, `${name} ${size}`);
    await page.screenshot({ path: `test-results/shots/${name}-${size}.png`, fullPage: size === "phone" });
  }
  await page.setViewportSize(WIDE);
}

test("a wrong total: see the quote, correct it, approve, return", async ({ page }) => {
  const id = await upload(page, "wrong-sum.pdf");
  const next = await upload(page, "scan.jpg");
  await show(page, id);
  await expect(page.getByText("1 of 2")).toBeVisible();
  await expect(page.getByRole("region", { name: "Needs attention" })).toContainText("Subtotal");
  await both(page, "review");

  await page.getByTestId("field-subtotal").getByRole("button", { name: /page 1/ }).click();
  await expect(viewer(page).getByTestId("mark").first()).toBeVisible();
  // The mark lies on dark ink, not on empty paper.
  const ink = await page.evaluate(() => {
    const canvas = document.querySelector("canvas")!;
    const [c, m] = [canvas.getBoundingClientRect(), document.querySelector("[data-testid=mark]")!.getBoundingClientRect()];
    const k = canvas.width / c.width;
    const { data } = canvas.getContext("2d")!.getImageData((m.x - c.x) * k, (m.y - c.y) * k, m.width * k, m.height * k);
    return data.filter((v, i) => i % 4 === 0 && v < 128).length;
  });
  expect(ink).toBeGreaterThan(20);
  await shot(page, "review-quote-desktop");

  await page.getByTestId("field-subtotal").getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Subtotal", { exact: true }).fill("1,234");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("field-subtotal").getByRole("alert")).toContainText("This can mean 1234 or 1.234");
  await expect(page.getByLabel("Subtotal", { exact: true })).toHaveValue("1,234");
  await both(page, "review-edit");
  await page.getByLabel("Subtotal", { exact: true }).fill("1079.80");
  await page.getByLabel("Subtotal", { exact: true }).press("Enter");
  await expect(page.getByTestId("field-subtotal")).toContainText("Corrected by you");
  await expect(page.getByTestId("field-subtotal")).toContainText("AI read: 1,169.80 EUR");
  await expect(page.getByTestId("field-subtotal").getByRole("button", { name: "Edit" })).toBeFocused();
  await expect(page.getByText(/Subtotal and tax add up to/).filter({ visible: true }).first()).toBeVisible();

  const tax = (await db.query("select tax from public.invoices where document_id = $1", [id])).rows[0].tax ?? 0;
  await page.getByTestId("field-total").getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Total", { exact: true }).fill((1079.8 + tax).toFixed(2));
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("All checks pass now. The decision is yours.").filter({ visible: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Corrected fields" })).toContainText("Corrected by you");
  await expect(page.getByText("Needs attention")).toHaveCount(0);
  await page.getByText("History", { exact: true }).click();
  await expect(page.getByText("Subtotal: 1,169.80 → 1,079.80")).toBeVisible();
  await both(page, "review-corrected");

  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page).toHaveURL(new RegExp(`${next}\\?after=${id}`));
  await expect(page.getByText("1 of 1")).toBeVisible();
  expect(await status(id)).toBe("approved");
  await drawn(page);
  await both(page, "review-next");
  await page.getByRole("button", { name: "Return to review" }).click();
  await expect(page).toHaveURL(new RegExp(`/documents/${id}$`));
  expect(await status(id)).toBe("needs_review");
  await page.getByText("History", { exact: true }).click();
  await expect(page.getByText("Returned to review")).toBeVisible();
  await expect(page.getByText("Approved", { exact: true })).toBeVisible();
});

test("a new bank account needs a tick of its own", async ({ page }) => {
  const id = await upload(page, "new-bank.pdf");
  await show(page, id);
  await page.getByRole("button", { name: "Approve" }).click();
  const dialog = page.getByRole("dialog", { name: "The bank account is new" });
  await expect(dialog).toContainText("ends in 4821");
  await expect(dialog).toContainText("ends in 1838");
  await expect(dialog.getByRole("button", { name: "Approve" })).toBeDisabled();
  await both(page, "review-bank");
  await dialog.getByLabel("I confirmed this account with the supplier").check();
  await dialog.getByRole("button", { name: "Approve" }).click();
  await expect(page).toHaveURL(/\/queue\?tab=review&after=/);
  await expect(page.getByText("Nothing needs review.")).toBeVisible();
  await settled(page);
  await both(page, "queue-after-last");
  await page.goto(`/documents/${id}`);
  await expect(page.getByText("The new bank account was confirmed with the supplier")).toBeVisible();
  await expect(page.getByText("Approved with failed checks: Bank account changed")).toBeVisible();
});

test("keys work in the Russian layout, rest in fields and dialogs, and can be switched off", async ({ page }) => {
  const [first, second] = [await upload(page, "wrong-sum.pdf"), await upload(page, "approve-automatically.pdf")];
  await show(page, first);
  const key = (code: string, more: KeyboardEventInit = {}) => page.evaluate(([c, m]) => {
    const letter = { KeyA: "ф", KeyR: "к", KeyJ: "о", KeyK: "л" }[c as string];
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { code: c as string, key: letter, bubbles: true, cancelable: true, ...(m as object) }));
  }, [code, more] as const);
  const dialog = page.getByRole("dialog");

  for (const more of [{ repeat: true }, { ctrlKey: true }, { altKey: true }, { metaKey: true }]) await key("KeyA", more);
  await expect(dialog).toHaveCount(0);
  await expect(async () => { await key("KeyJ"); await expect(page).toHaveURL(new RegExp(second), { timeout: 1500 }); }).toPass();
  await drawn(page);
  await expect(async () => { await key("KeyK"); await expect(page).toHaveURL(new RegExp(first), { timeout: 1500 }); }).toPass();
  await drawn(page);

  // A only asks. Nothing is decided until Enter.
  await expect(async () => { await key("KeyA"); await expect(dialog).toBeVisible({ timeout: 300 }); }).toPass();
  await expect(dialog).toContainText("Approve this invoice?");
  await expect(dialog).toContainText("Totals don't add up");
  await both(page, "review-confirm");
  await key("KeyR");
  await expect(page.getByRole("dialog", { name: "Reject this invoice?" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(await status(first)).toBe("needs_review");

  await page.getByTestId("field-total").getByRole("button", { name: "Edit" }).click();
  await page.keyboard.press("a");
  await page.keyboard.press("r");
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Save or cancel the correction first.").filter({ visible: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: "Keyboard shortcuts" }).click();
  await check(page, "shortcuts");
  await shot(page, "review-shortcuts-desktop");
  await page.getByLabel("Use keyboard shortcuts in this browser").uncheck();
  await page.getByRole("button", { name: "Done" }).click();
  await key("KeyA");
  await key("KeyJ");
  await page.waitForTimeout(300);
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(first));
  await page.reload();
  await drawn(page);
  await key("KeyA");
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Keyboard shortcuts" }).click();
  await page.getByLabel("Use keyboard shortcuts in this browser").check();
  await page.getByRole("button", { name: "Done" }).click();

  await key("KeyR");
  await expect(page.getByRole("dialog", { name: "Reject this invoice?" })).toBeVisible();
  await both(page, "review-reject");
  await page.getByLabel("Reason", { exact: true }).selectOption("Another reason");
  await page.getByLabel("Your reason").fill("Test only");
  await page.getByRole("dialog").getByRole("button", { name: "Reject" }).click();
  await expect(page).toHaveURL(new RegExp(second));
  await expect(page.getByText("Rejected:")).toBeVisible();
  await drawn(page);
  await expect(async () => { await key("KeyA"); await expect(dialog).toBeVisible({ timeout: 300 }); }).toPass();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/queue/);
  expect(await approvals(second)).toBe(1);
});

test("two tabs: the second one is told, and nothing is decided twice", async ({ page, context }) => {
  const id = await upload(page, "wrong-sum.pdf");
  await show(page, id);
  const other = await context.newPage();
  await show(other, id);
  await page.getByRole("button", { name: "Approve" }).dblclick();
  await expect(page).toHaveURL(/\/queue/);
  await other.getByRole("button", { name: "Reject" }).click();
  await other.getByLabel("Reason", { exact: true }).selectOption("Duplicate invoice");
  await other.getByRole("dialog").getByRole("button", { name: "Reject" }).click();
  await expect(other.getByRole("alert").filter({ hasText: /Already approved at \d\d:\d\d/ })).toBeVisible();
  expect([await status(id), await approvals(id)]).toEqual(["approved", 1]);
  await other.keyboard.press("Escape");
});

test("a lost answer: the same press again decides once", async ({ page }) => {
  const id = await upload(page, "wrong-sum.pdf");
  await show(page, id);
  let lost = 0;
  await page.route(`**/documents/${id}`, async (route) => {
    if (route.request().method() !== "POST" || lost++) return route.continue();
    await route.fetch(); // the server did the work, the answer never came
    await route.abort();
  });
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("No answer from the site. Press again")).toBeVisible();
  expect(await status(id)).toBe("approved");
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page).toHaveURL(/\/queue/);
  expect(await approvals(id)).toBe(1);
});

test("the document cannot be opened: the fields still work, Load again helps", async ({ page }) => {
  const id = await upload(page, "wrong-sum.pdf");
  let tries = 0;
  await page.route("**/api/documents/*/file", (route) => (++tries <= 2 ? route.fulfill({ status: 404, body: "" }) : route.continue()));
  await page.goto(`/documents/${id}`);
  await expect(page.getByText("The document could not be opened.")).toBeVisible();
  expect(tries).toBe(2); // a new link was asked for once by itself
  await expect(page.getByRole("button", { name: "Approve" })).toBeEnabled();
  await both(page, "review-no-file");
  await page.getByRole("button", { name: "Load again" }).click();
  await drawn(page);
});

test("a lost bank account is named first and the invoice can still be approved", async ({ page }) => {
  const id = await upload(page, "wrong-sum.pdf");
  await show(page, id);
  const tax = (await db.query("select tax from public.invoices where document_id = $1", [id])).rows[0].tax ?? 0;
  for (const [name, label, value] of [["subtotal", "Subtotal", "1079.80"], ["total", "Total", (1079.8 + tax).toFixed(2)]] as const) {
    await page.getByTestId(`field-${name}`).getByRole("button", { name: "Edit" }).click();
    await page.getByLabel(label, { exact: true }).fill(value);
    await page.getByLabel(label, { exact: true }).press("Enter");
    await expect(page.getByTestId(`field-${name}`)).toContainText("Corrected by you");
  }
  // An answer without the account, as in the first measurement: a person empties the field.
  const bank = page.getByTestId("field-bank_account");
  await page.getByText(/^Looks fine/).click();
  await bank.getByRole("button", { name: "Edit" }).click();
  await bank.getByRole("textbox").fill("");
  await bank.getByRole("textbox").press("Enter");
  await expect(page.getByText(/Bank account was not found, but earlier invoices from .+ had one/).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole("region", { name: "Needs attention" }).getByTestId("field-bank_account")).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await both(page, "review-lost-bank");
  await page.getByRole("button", { name: "Approve" }).click();
  await expect.poll(() => status(id)).toBe("approved");
});

test("a missing number, a photo and something that is not an invoice", async ({ page }) => {
  const number = await upload(page, "no-number.pdf");
  await show(page, number);
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Fill in first: Invoice number." })).toBeVisible();
  await both(page, "review-missing");

  const scan = await upload(page, "scan.jpg");
  await show(page, scan);
  await expect(page.getByRole("region", { name: "Needs attention" })).toContainText("Bank account");
  await page.getByRole("button", { name: "Zoom in" }).click();
  await both(page, "review-scan");

  const note = await upload(page, "delivery-note.pdf");
  await show(page, note);
  await both(page, "review-not-invoice");
  await page.getByRole("button", { name: "It is an invoice" }).click();
  await expect(page.getByTestId("field-supplier")).toBeAttached();
  await page.getByTestId("field-lines").getByRole("button", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Add a line" }).click();
  await both(page, "review-lines");
});

test("375 px: a quote opens the Document tab, the buttons cover nothing", async ({ page }) => {
  const id = await upload(page, "wrong-sum.pdf");
  await page.setViewportSize(PHONE);
  await show(page, id);
  await page.getByTestId("field-total").getByRole("button", { name: /page 1/ }).click();
  await expect(page.getByRole("button", { name: "Document", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(viewer(page).getByTestId("mark").first()).toBeVisible();
  await expectNoOverflow(page);
  await shot(page, "review-document-phone");
  await page.getByRole("button", { name: "Fields", exact: true }).click();
  const small = await page.locator("main a:visible, main button:visible, main summary:visible").evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 40).map((e) => e.textContent));
  expect(small).toEqual([]);
  // Whatever takes the focus is not hidden behind the buttons at the bottom.
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    const hidden = await page.evaluate(() => {
      const [e, bar] = [document.activeElement!, document.querySelector("[data-testid=decision]")!];
      return e !== document.body && !bar.contains(e) && e.closest("main") !== null && e.getBoundingClientRect().bottom > bar.getBoundingClientRect().top + 1 ? e.textContent : null;
    });
    expect(hidden).toBeNull();
  }
});

test("CSV: approved invoices of this group only, with the filters, safe for Excel", async ({ page }) => {
  await upload(page, "clean.pdf");
  const id = await upload(page, "wrong-sum.pdf");
  await db.query("update public.invoices set invoice_number = '=HYPERLINK(\"x\")' where document_id = $1", [id]);
  await show(page, id);
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page).toHaveURL(/\/queue/);
  await expect(page.getByText(/^Export /)).toHaveCount(0);
  await page.goto("/queue?tab=all");
  await settled(page);
  await page.getByText("Export 2 approved invoices").click();
  await both(page, "queue-export");
  const file = async (name: string) => {
    const wait = page.waitForEvent("download");
    await page.getByRole("link", { name }).click();
    const d = await wait;
    expect(d.suggestedFilename()).toMatch(/^doc-desk-my-uploads-\d{4}-\d\d-\d\d\.csv$/);
    return readFileSync(await d.path(), "utf8");
  };
  const ru = await file("For Excel in Russian");
  expect(ru.charCodeAt(0)).toBe(0xfeff);
  expect(ru.trim().split("\r\n")).toHaveLength(3);
  expect(ru).toContain("1807,27");
  expect(ru).toContain("\"\t=HYPERLINK(\"\"x\"\")\"");
  expect(await file("For Excel in English")).toContain("1807.27");
  const filtered = await (await page.request.get("/api/export?tab=all&q=fernway&format=en")).text();
  expect(filtered.trim().split("\r\n")).toHaveLength(2);
  expect((await page.request.get("/api/export?tab=rejected&format=en")).status()).toBe(422);
});

test("without the owner nothing can be exported", async ({ playwright }) => {
  const stranger = await playwright.request.newContext({ baseURL: "http://127.0.0.1:3100", storageState: { cookies: [], origins: [] } });
  const r = await stranger.get("/api/export?tab=all&format=en", { maxRedirects: 0 });
  expect([302, 303, 307, 401]).toContain(r.status());
  expect(await r.text()).not.toContain("Supplier");
  await stranger.dispose();
});
