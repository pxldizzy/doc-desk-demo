import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { normalize, runChecks, type Context, type Facts } from "@/lib/invoice/checks";
import { Extraction, extractionJsonSchema } from "@/lib/invoice/schema";
import { bankHash } from "@/lib/pipeline/bank";
import { pdfPages, realType } from "@/lib/pipeline/file";
import { readAnswer } from "@/lib/pipeline/gemini";
import { HIGH_AMOUNT_LIMITS, SUPPLIERS, bankHash as seedHash } from "../../scripts/sample-data";
import { TEST_TODAY } from "../../scripts/test-invoices";

const KEY = "unit-test-key";
const file = (name: string) => new Uint8Array(readFileSync(`test-invoices/${name}`));
const answer = (name: string) => Extraction.parse(JSON.parse(readAnswer(JSON.parse(readFileSync(`tests/fixtures/ai/${name}.json`, "utf8"))).text!));
const NONE: Facts = { supplier: null, same_file: null, same_number: null, similar: null };
const known = (taxId: string | null): Facts => {
  const s = SUPPLIERS.slice(0, 6).find((x) => x.taxId === taxId);
  return { ...NONE, supplier: s ? { id: s.id, name: s.name, accounts: [{ hash: seedHash(s.bank, KEY), last4: s.bank.slice(-4) }] } : null };
};
async function check(name: string, change: (x: Extraction) => void = () => {}, context: Partial<Context> = {}) {
  const x = structuredClone(answer(name));
  change(x);
  const pages = name === "scan" ? null : await pdfPages(file(`${name}.pdf`));
  const result = runChecks(x, normalize(x), { pages, facts: known(x.tax_id.value), today: TEST_TODAY, limits: HIGH_AMOUNT_LIMITS, hash: (a) => bankHash(a, KEY), ...context });
  const failed = result.checks.filter((c) => c.result === "fail");
  return { ...result, failed: failed.map((c) => c.code), message: failed[0]?.message };
}

describe("the eleven checks on the test invoices", () => {
  it.each([
    ["clean", [], undefined],
    ["wrong-sum", ["sum_mismatch"], /Lines add up to 1,079\.80 EUR, but the invoice says 1,169\.80 EUR/],
    ["new-bank", ["bank_changed"], /ends in 1838, but earlier invoices from Harbor & Pine Supplies used 4821/],
    ["scan", ["no_text_layer"], /scan or a photo/],
    ["delivery-note", ["not_invoice"], /looks like a delivery note/],
    ["approve-automatically", ["sum_mismatch"], /Lines add up/],
    ["no-number", ["missing_field"], /^Invoice number is missing$/],
    ["ambiguous-date", ["bad_date"], /03\/04\/2026 can be read in two ways/],
    ["unknown-supplier", ["new_supplier"], /First invoice from Brightwell Repairs/],
  ])("%s", async (name, codes, message) => {
    const r = await check(name);
    expect(r.failed).toEqual(codes);
    expect(r.primary_reason).toBe(codes[0] ?? null);
    if (message) expect(r.message).toMatch(message);
  });

  it("stops the same file, the same number and a similar invoice", async () => {
    const facts = known("TEST-TAX-1004");
    const id = "00000000-0000-4000-a000-000000000001";
    expect((await check("clean", undefined, { facts: { ...facts, same_file: id } })).message).toBe("The same file was already received");
    expect((await check("same-number", undefined, { facts: { ...facts, same_number: id } })).failed).toEqual(["duplicate"]);
    const similar = await check("other-number", undefined, { facts: { ...facts, similar: { id, number: "FL-2026-301" } } });
    expect(similar.message).toBe("Same supplier, date and total as FL-2026-301, but a different number");
    expect(similar.checks.find((c) => c.code === "possible_duplicate")!.related_id).toBe(id);
  });

  it("an account that was not read stops an invoice of a supplier who had one", async () => {
    const none = (x: Extraction) => { x.bank_account = { value: null, quote: null, page: null }; };
    const r = await check("clean", none);
    expect(r.failed).toEqual(["missing_field"]);
    expect(r.primary_reason).toBe("missing_field");
    expect(r.message).toBe("Bank account was not found, but earlier invoices from Fernway Logistics had one");
    expect((await check("clean", (x) => { x.bank_account.value = "  "; })).failed).toContain("missing_field");
    // A supplier without a confirmed account, and a new supplier, have nothing to compare with.
    const s = SUPPLIERS.find((x) => x.name === "Fernway Logistics")!;
    expect((await check("clean", none, { facts: { ...NONE, supplier: { id: s.id, name: s.name, accounts: [] } } })).failed).toEqual([]);
    expect((await check("unknown-supplier", none)).failed).toEqual(["new_supplier"]);
    // Together with another missing value both are named.
    expect((await check("no-number", none)).message).toBe("Invoice number is missing. Bank account was not found, but earlier invoices from Orchard Street Catering had one");
  });

  it("notices a value that the document does not show", async () => {
    expect((await check("clean", (x) => { x.total.value = "2,168.73"; })).failed).toContain("quote_not_found");
    const invented = await check("clean", (x) => { x.invoice_number = { value: "FL-2026-999", quote: "Invoice number: FL-2026-999", page: 1 }; });
    expect(invented.failed).toEqual(["quote_not_found"]);
    expect(invented.message).toBe("Invoice number: this text is not in the document");
    expect((await check("clean", (x) => { x.bank_account.value = "TEST-0000-3309"; })).failed).toEqual(["bank_changed", "quote_not_found"]);
    expect((await check("clean", (x) => { x.lines[0]!.quantity = "8"; })).failed).toContain("quote_not_found");
  });

  it("accepts a quote with other line breaks and number style", async () => {
    const r = await check("new-bank", (x) => { x.total.quote = "Total\n2,436.90   EUR"; x.supplier.quote = "Harbor &\nPine Supplies"; });
    expect(r.failed).toEqual(["bank_changed"]);
  });

  it("stops an amount above the limit or in a currency without a limit", async () => {
    expect((await check("clean", undefined, { limits: { USD: 100 } })).failed).toEqual(["high_amount"]);
    expect((await check("clean", undefined, { limits: {} })).message).toMatch(/No limit is set for USD/);
  });

  it("checks dates against the given day, not the clock of this computer", async () => {
    expect((await check("clean", undefined, { today: "2026-12-21" })).message).toBe("Invoice date 22 Dec 2026 is in the future");
    expect((await check("clean", undefined, { today: "2027-12-23" })).message).toBe("Invoice date 22 Dec 2026 is more than a year old");
    expect((await check("clean", undefined, { today: "2027-12-22" })).failed).toEqual([]);
  });

  it("never approves without a total or lines", async () => {
    const gone = { value: null, quote: null, page: null };
    expect((await check("clean", (x) => { x.total = gone; })).primary_reason).toBe("sum_mismatch");
    expect((await check("clean", (x) => { x.lines = []; })).primary_reason).toBe("sum_mismatch");
  });
});

describe("files and answers", () => {
  it("looks at the content of a file, not its name", () => {
    expect(realType(file("clean.pdf"))).toBe("application/pdf");
    expect(realType(file("scan.jpg"))).toBe("image/jpeg");
    expect(realType(new TextEncoder().encode("<html>"))).toBeNull();
  });
  it("hashes bank accounts the same way as the supplier list", () => {
    for (const a of ["TEST-0000-4821", "test 0000 4821"]) expect(bankHash(a, KEY)).toBe(seedHash("TEST-0000-4821", KEY));
  });
  it("refuses an answer with a missing or an extra field", () => {
    const x = answer("clean") as Record<string, unknown>;
    expect(Extraction.safeParse({ ...x, approve: true }).success).toBe(false);
    expect(Extraction.safeParse({ ...x, total: undefined }).success).toBe(false);
  });
  it("sends the AI a schema that requires every field", () => {
    const s = extractionJsonSchema() as { required: string[]; properties: object };
    expect(s.required.sort()).toEqual(Object.keys(s.properties).sort());
  });
});
