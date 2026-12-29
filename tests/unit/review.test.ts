import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HEADER, textCell, toCsv, type ExportRow } from "@/lib/csv";
import { pdfPages } from "@/lib/pipeline/file";
import { quoteInText, quotePieces } from "@/lib/invoice/quotes";
import { EMPTY_INVOICE, corrected, difference, fieldsToLookAt, typedAmount, typedField, typedLine } from "@/lib/invoice/review";

const line = (description: string, amount: number) => ({ description, quantity: 1, unit_price: amount, amount });

describe("what a person types", () => {
  it("reads usual ways of writing amounts and asks when there are two meanings", () => {
    for (const text of ["1807.27", "1,807.27", "1.807,27", "1 807,27", " 1807,27 "]) expect(typedAmount(text), text).toEqual({ value: 1807.27 });
    expect(typedAmount("")).toEqual({ value: null });
    expect(typedAmount("-5.00")).toEqual({ value: -5 });
    for (const text of ["1,234", "1.234", "12 apples 3", "1807.275", "99999999999"]) expect(typedAmount(text), text).toHaveProperty("problem");
  });
  it("reads dates, currency and text", () => {
    expect(typedField("issue_date", "2026-12-03")).toEqual({ value: "2026-12-03" });
    expect(typedField("due_date", "2026-02-30")).toHaveProperty("problem");
    expect(typedField("currency", " usd ")).toEqual({ value: "USD" });
    expect(typedField("supplier", "  Harbor   & Pine ")).toEqual({ value: "Harbor & Pine" });
    expect(typedLine({ description: "Box", quantity: "1.125", unit_price: "", amount: "1" })).toHaveProperty("problem");
  });
});

describe("what was changed", () => {
  const before = { ...EMPTY_INVOICE, supplier_name: "A", total: 10, lines: [line("a", 1), line("b", 2), line("c", 3)] };
  it("names only the changed fields and lines", () => {
    expect(difference(before, { ...before, total: 12.5, supplier_name: null })).toEqual([{ field: "supplier", line: null, old: "A", new: null }, { field: "total", line: null, old: "10", new: "12.5" }]);
    expect(difference(before, { ...before, lines: before.lines.slice(1) })).toEqual([{ field: "line", line: 1, old: "a: 1 × 1 = 1.00", new: null }]);
    expect(difference(before, { ...before, lines: [before.lines[0]!, line("b", 5), before.lines[2]!] })).toEqual([{ field: "line", line: 2, old: "b: 1 × 2 = 2.00", new: "b: 1 × 5 = 5.00" }]);
    expect(difference(before, structuredClone(before))).toEqual([]);
  });
  it("returning to the AI value is not a correction any more", () => {
    const ai = { supplier: "A", total: 10, lines: before.lines };
    expect([...corrected({ ...before, total: 11 }, ai).fields]).toEqual(["total"]);
    expect([...corrected(before, ai).fields]).toEqual([]);
    expect(corrected({ ...before, lines: [before.lines[2]!, line("x", 1)] }, ai).lines).toEqual([2, null]);
  });
  it("shows the fields a failed check is about", () => {
    const fail = (code: "quote_not_found" | "bad_date" | "sum_mismatch", message: string) => fieldsToLookAt([{ code, message, result: "fail" }], before);
    expect([...fail("quote_not_found", "Tax ID, Total and Line 2: this text is not in the document")]).toEqual(["tax_id", "total", "lines"]);
    expect([...fail("bad_date", "Due date “x” could not be read")]).toEqual(["due_date"]);
    expect([...fail("sum_mismatch", "")]).toContain("lines");
    const full = { ...before, invoice_number: "A-1", issue_date: "2026-12-01", currency: "EUR" };
    const missing = (message: string) => [...fieldsToLookAt([{ code: "missing_field", message, result: "fail" }], full)];
    expect(missing("Bank account was not found, but earlier invoices from X had one")).toEqual(["bank_account"]);
    expect(missing("Something is missing")).toEqual([]);
  });
});

describe("where a quote stands", () => {
  it("finds the pieces of the page, also when the quote is split", () => {
    expect(quotePieces(["Invoice", "Total 1,807.27", "USD"], "Total\n1,807.27 USD")).toEqual([{ piece: 1, from: 0, to: 1 }, { piece: 2, from: 0, to: 1 }]);
    expect(quotePieces(["Sum 10 Total 20"], "Total 20")).toEqual([{ piece: 0, from: 7 / 15, to: 1 }]);
    expect(quotePieces(["1,807.27"], "807.27")).toEqual([]);
  });
  it("still finds every quote of the recorded answers", async () => {
    const text = (await pdfPages(new Uint8Array(readFileSync("test-invoices/clean.pdf")))).join("\n");
    expect(quoteInText("Total 1,807.27 USD", text)).toBe(true);
  });
});

describe("CSV", () => {
  const row: ExportRow = { id: "id-1", supplier: "Müller; \"Söhne\", Büro", tax_id: "00123", invoice_number: "=1+1", issue_date: "2026-12-22", due_date: null, currency: "EUR", subtotal: 1500, tax: -5, total: 1807.27,
    bank_last4: "0012", status: "approved", failed_checks: ["sum_mismatch", "bank_changed"], corrected: ["total", "line"], received_at: "2026-12-22T10:05:00Z", decided_at: "2026-12-22T11:00:00Z", file_name: "a.pdf" };
  it("text can never start a formula", () => {
    for (const bad of ["=1+1", "+1", "-1", "@SUM(A1)", "\t=1", "\r\n=1", " =1", "＝1", "'=1", "\u200b=1", "\"=1"]) expect(textCell(bad).startsWith("\"\t"), JSON.stringify(bad)).toBe(true);
    expect(textCell("a\";=1+1")).toBe("\"a\"\";=1+1\"");
    expect(textCell("a\n=1+1")).toBe("\"a =1+1\"");
  });
  it("numbers of invoices stay as written", () => {
    for (const code of ["00123", "1-2", "3/4", "1E5", "12345678901234567", "MAR-26", "5 дек"]) expect(textCell(code), code).toBe(`"\t${code}"`);
    for (const plain of ["FL-2026-301", "Fernway Logistics", "TEST-TAX-1004", "March & Sons"]) expect(textCell(plain), plain).toBe(`"${plain}"`);
  });
  it.each([["ru", ";", "1807,27", "-5,00"], ["en", ",", "1807.27", "-5.00"]] as const)("%s Excel", (format, separator, total, tax) => {
    const csv = toCsv([row], format, "My uploads", "UTC");
    expect(csv.startsWith("\uFEFF\"Supplier\"")).toBe(true);
    const [head, body, end] = csv.split("\r\n");
    expect([head!.split(separator).length, end]).toEqual([HEADER.length, ""]);
    expect(body).toBe([`"Müller; ""Söhne"", Büro"`, `"\t00123"`, `"\t=1+1"`, "2026-12-22", "", `"EUR"`, `1500${format === "ru" ? "," : "."}00`, tax, total, `"\t0012"`, `"Approved"`,
      `"Totals don't add up, Bank account changed"`, `"Total, Lines"`, "2026-12-22 10:05", "2026-12-22 11:00", `"a.pdf"`, `"My uploads"`, `"id-1"`].join(separator));
  });
});
