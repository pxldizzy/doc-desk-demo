import type { Measured } from "../src/lib/benchmark/load.ts";
import { perfectAnswer } from "../scripts/benchmark-draw.ts";
import { CHECKED_AS_OF, DRAWINGS } from "../scripts/benchmark-set.ts";
import { SUPPLIERS } from "../scripts/sample-data.ts";

/**
 * Made-up answers for tests of the Quality screen: perfect ones with six known mistakes.
 * They live in the scope "test" and never appear on the real screen.
 */
export function placeholder(): Measured {
  const items = DRAWINGS.filter((d) => d.part === "final").map((d) => {
    const { look, taxRate, ...item } = d;
    void look; void taxRate;
    let answer: Measured["items"][number]["answer"] = perfectAnswer(d);
    const x = answer;
    if (d.file === "f02.pdf") x.due_date = { value: null, quote: null, page: null };          // passes, but one field is wrong: a missed error
    if (d.file === "f05.pdf") x.supplier = { ...x.supplier, quote: "not in the document" };    // right value, stopped for nothing: an extra stop
    if (d.file === "f10.pdf") x.lines = x.lines.slice(0, -1);                                  // a lost line stops it
    if (d.file === "f14.jpg") x.invoice_number = { ...x.invoice_number, value: "LOG-2026-574" };
    if (d.file === "f19.pdf") x.invoice_number = { value: "TEST-TAX-1005", quote: "TEST-TAX-1005", page: 1 }; // an invented number: the trap is missed
    if (d.file === "f15.jpg") answer = null;                                                   // no usable answer
    return { item, answer };
  });
  return { part: "placeholder", round: 1, model: "made-up answers", fingerprint: "placeholder", measuredOn: CHECKED_AS_OF, checkedAsOf: CHECKED_AS_OF, suppliers: SUPPLIERS.slice(0, 6), items };
}
