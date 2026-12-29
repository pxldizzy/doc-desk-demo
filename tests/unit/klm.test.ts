import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COPY_FIELD, T, byHand, invoices, keys, middle, time } from "../../scripts/klm-estimate";

const README = readFileSync("README.md", "utf8");
type Result = { requests: number; median_seconds: number; longest_seconds: number; sent_to_a_person: number; invoices: { seconds: number; status: string; requests: unknown[] }[] };
const result = JSON.parse(readFileSync("benchmark/doc-desk-time.json", "utf8")) as Result;

describe("the estimate of typing by hand", () => {
  it("uses the operator times of Kieras, 1993", () => expect(T).toEqual({ K: 0.28, P: 1.1, B: 0.1, H: 0.4, M: 1.2 }));
  it("counts keys, with Shift as a key of its own", () => {
    expect(keys("740.88")).toBe(6);
    expect(keys("EUR")).toBe(4);
    expect(keys("HP-2026-701")).toBe(12);
    expect(keys("Harbor & Pine")).toBe(16);
  });
  it("a copied field is one look, three moves, two drags or clicks and two shortcuts", () => expect(time(COPY_FIELD)).toBeCloseTo(1.2 + 3 * 1.1 + 4 * 0.1 + 4 * 0.28));
  it("a longer invoice takes longer, only by its lines", () => {
    const [a] = invoices();
    if (!a!.truth.is_invoice) throw new Error();
    const more = { ...a!, truth: { ...a!.truth, lines: [...a!.truth.lines, { description: "x", quantity: 1, unit_price: 5, amount: 5 }] } };
    expect(time(byHand(more, "type")) - time(byHand(a!, "type"))).toBeCloseTo(1.2 + 5 * 0.28);
  });
});
describe("README", () => {
  it("shows the measured time as it was saved", () => {
    const seconds = result.invoices.map((i) => i.seconds);
    expect(seconds.length).toBe(10);
    expect(result.median_seconds).toBeCloseTo(middle(seconds), 1);
    expect(result.longest_seconds).toBe(Math.max(...seconds));
    expect(result.requests).toBe(result.invoices.flatMap((i) => i.requests).length);
    expect(result.requests).toBeLessThanOrEqual(17);
    expect(README).toContain(`${result.median_seconds} seconds`);
    expect(README).toContain(`${result.sent_to_a_person} of 10`);
  });
  it("shows the estimate as an estimate, without a percentage of time saved", () => {
    const typed = Math.round(middle(invoices().map((r) => time(byHand(r, "type")))));
    const copied = Math.round(middle(invoices().filter((r) => r.kind !== "scan").map((r) => time(byHand(r, "copy")))));
    const rows = README.split("\n").filter((l) => l.includes(`${typed} seconds`) || l.includes(`${copied} seconds`));
    expect(rows.length).toBeGreaterThan(0);
    for (const l of rows) expect(l).toContain("estimate, not measured with a person");
    expect(README).not.toMatch(/\d+(\.\d+)?% (faster|less time|of the time)|(saves?|saving) \d+/i);
  });
  it("has every picture and file it points to", () => {
    for (const [, path] of README.matchAll(/\]\((?!https?:|#)([^)]+)\)/g)) expect(() => readFileSync(path!), path).not.toThrow();
  });
});
