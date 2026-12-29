// An estimate, not measured with a person: how long the same 10 fields and the check of the sum take by hand.
//   npm run klm
// Method: Keystroke-Level Model (Card, Moran and Newell, 1980). Operator times and rules: David Kieras,
// "Using the Keystroke-Level Model to Estimate Execution Times", University of Michigan, 1993.
// https://www.cs.umd.edu/~golbeck/INST631/KSM.pdf
import { readFileSync } from "node:fs";
import { FIELDS, type Right } from "./timing-score.ts";

/** Seconds. K is the value recommended there for most users, 40 words a minute. */
export const T = { K: 0.28, P: 1.1, B: 0.1, H: 0.4, M: 1.2 } as const;
type Operators = Record<keyof typeof T, number>;
const ops = (o: Partial<Operators>): Operators => ({ K: 0, P: 0, B: 0, H: 0, M: 0, ...o });
const sum = (...all: Operators[]) => all.reduce((a, b) => ops({ K: a.K + b.K, P: a.P + b.P, B: a.B + b.B, H: a.H + b.H, M: a.M + b.M }), ops({}));
export const time = (o: Operators) => (Object.keys(T) as (keyof typeof T)[]).reduce((s, k) => s + o[k] * T[k], 0);

/** Keys, not characters: Shift counts once for every run of capitals and once for &. */
export const keys = (text: string) => text.length + (text.match(/[A-Z&]+/g)?.length ?? 0);
const text = (v: string | number | null) => (typeof v === "number" ? v.toFixed(2) : v ?? "");

/** Find the value, drag over it, Ctrl+C, click the field, Ctrl+V. */
export const COPY_FIELD = ops({ M: 1, P: 3, B: 4, K: 4 });
export function byHand(r: Right, way: "copy" | "type"): Operators {
  if (!r.truth.is_invoice) throw new Error("Only invoices");
  const t = r.truth;
  const start = ops({ M: 1 });
  const fields = way === "copy" ? sum(...FIELDS.map(() => COPY_FIELD))
    // Click the first field, hands to the keyboard, then for each one: find the value, type it, Tab.
    : sum(ops({ P: 1, B: 2, H: 1 }), ...FIELDS.map((f) => ops({ M: 1, K: keys(text(t[f])) + 1 })));
  // An open calculator: click it, hands to the keyboard, each line amount with + or Enter, compare with the subtotal.
  const check = sum(ops({ M: 1, P: 1, B: 2, H: way === "copy" ? 1 : 2 }), ...t.lines.map((l) => ops({ M: 1, K: text(l.amount).length + 1 })), ops({ M: 1 }));
  return sum(start, fields, check);
}
export const middle = (all: number[]) => { const s = all.toSorted((a, b) => a - b), h = s.length / 2; return s.length % 2 ? s[Math.floor(h)]! : (s[h - 1]! + s[h]!) / 2; };
export const invoices = () => (JSON.parse(readFileSync("benchmark/timing-truth.json", "utf8")) as Right[]).filter((r) => r.position > 0);

if (import.meta.main) {
  console.log("Estimate, not measured with a person. Keystroke-Level Model.");
  const show = (o: Operators) => `${o.M}M + ${o.P}P + ${o.B}B + ${o.H}H + ${o.K}K = ${time(o).toFixed(1)}s`;
  for (const r of invoices()) console.log(`${r.position} ${r.kind}\n   typed:  ${show(byHand(r, "type"))}\n   copied: ${r.kind === "scan" ? "a picture has no text to copy" : show(byHand(r, "copy"))}`);
  const typed = invoices().map((r) => time(byHand(r, "type")));
  const copied = invoices().filter((r) => r.kind !== "scan").map((r) => time(byHand(r, "copy")));
  console.log(`Middle value: ${middle(typed).toFixed(1)}s typed (10 invoices), ${middle(copied).toFixed(1)}s copied (9 PDFs)`);
}
