import { describe, expect, it } from "vitest";
import { parseDate } from "@/lib/invoice/dates";
import { amountReadings, parseAmount, showsAmount } from "@/lib/invoice/numbers";
import { quoteInText, valueInQuote } from "@/lib/invoice/quotes";

describe("amounts", () => {
  it.each(["1,807.27", "1.807,27", "1 807,27", "1\u00a0807,27", "1\u202f807.27", "1'807.27", "1807.27", "1807,27", "€1,807.27", "1 807,27 EUR", "USD 1,807.27"])(
    "reads %s as 1807.27", (text) => expect(parseAmount(text)).toBe(1807.27));
  it.each([["740,00", 740], ["12", 12], ["1,234,567", 1234567], ["1.234.567,8", 1234567.8], ["0.125", 0.125], ["(45.00)", -45], ["-45,00", -45]])(
    "reads %s", (text, n) => expect(parseAmount(text)).toBe(n));
  it("keeps both meanings of 1.500", () => expect(amountReadings("1.500")).toEqual([1500, 1.5]));
  it.each(["", "abc", "12 34", "1,80,27", "1.807.27", "10-20"])("does not guess %j", (text) => expect(parseAmount(text)).toBeNull());
});

describe("dates", () => {
  it.each(["2026-12-19", "19 Dec 2026", "19 December 2026", "December 19, 2026", "Dec 19 2026", "19.12.2026", "19/12/2026", "12/19/2026", "Saturday, 19 December 2026"])(
    "reads %s", (text) => expect(parseDate(text)).toEqual({ iso: "2026-12-19" }));
  it("does not choose between day and month", () => expect(parseDate("03/04/2026")).toEqual({ problem: "ambiguous" }));
  it("accepts equal day and month", () => expect(parseDate("04/04/2026")).toEqual({ iso: "2026-04-04" }));
  it.each(["31 Feb 2026", "2026-13-01", "soon", "19 Dez 2026"])("does not read %s", (text) => expect(parseDate(text)).toEqual({ problem: "unreadable" }));
});

describe("quotes", () => {
  const text = "Harbor & Pine\nSupplies\nInvoice number: FL-2026-257\nSubtotal 1.807,27 EUR\nTax   361,45\nEUR\nTotal 2 168,72 EUR";
  it.each(["Harbor & Pine Supplies", "Tax 361,45 EUR", "Subtotal  1.807,27  EUR", "harbor & pine supplies"])(
    "ignores line breaks and spaces: %s", (q) => expect(quoteInText(q, text)).toBe(true));
  it.each(["1,807.27", "1.807,27", "1 807,27", "1807.27"])(
    "ignores the way a number is written: %s", (n) => {
      for (const printed of ["1,807.27", "1.807,27", "1 807,27", "1\u00a0807,27"]) expect(quoteInText(`Subtotal ${n} EUR`, `Subtotal ${printed}\nEUR`)).toBe(true);
    });
  it.each(["Subtotal 1,807.28 EUR", "Subtotal 1,807.2 EUR", "Subtotal 807,27 EUR", "Subtotal 11,807.27 EUR", "Total 168,72 EUR", "Subtotal 18.07 EUR", "Total 2 168,72 USD"])(
    "does not forgive a different value: %s", (q) => expect(quoteInText(q, text)).toBe(false));
  it.each(["807,27", "168,72", "2026-25", "FL-2026-25"])("does not take a piece of a longer number: %s", (q) => expect(quoteInText(q, text)).toBe(false));
  it("does not take a number out of another one", () => {
    expect(showsAmount("Total 1,807.27", 807.27)).toBe(false);
    expect(showsAmount("Total 1 807,27", 807.27)).toBe(false);
    expect(showsAmount("Total 1 807,27", 1807.27)).toBe(true);
  });
  it("separates columns of a table row", () => {
    expect(showsAmount("Regional delivery 9 145.00 1,305.00", 145, { loose: true })).toBe(true);
    expect(showsAmount("Regional delivery 9 145.00 1,305.00", 9, { loose: true })).toBe(true);
    expect(showsAmount("Regional delivery 9 145.00 1,305.00", 305, { loose: true })).toBe(false);
  });
  it("compares codes as a whole", () => {
    expect(valueInQuote("FL-2026-257", "Invoice number: FL-2026-257")).toBe(true);
    expect(valueInQuote("FL-2026-25", "Invoice number: FL-2026-257")).toBe(false);
    expect(valueInQuote("€", "Total €2,168.72")).toBe(true);
  });
});
