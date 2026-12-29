// The 10 synthetic invoices for the measurement of time, and number 0 for practice. The right answers come first, the files are drawn from them.
import { make, type Company, type Drawing, type Spec } from "./benchmark-set.ts";

export type TimeKind = "clean" | "scan" | "new supplier" | "new bank account";
export type Timed = Omit<Drawing, "part" | "kind"> & { kind: TimeKind };

const NEW: Company = { name: "Pemberley Signage", taxId: "TEST-TAX-2005", bank: "TEST-0000-4469", currency: "GBP", taxRate: 20, items: [["Shop front sign", 184], ["Window lettering", 46.5], ["Fitting, hour", 38]] };
const SPECS: [TimeKind, Spec][] = [
  ["clean", { company: 1, number: "LOG-2026-700", ago: 10, q: [5, 3, 8], dates: "short" }],
  ["clean", { company: 0, number: "HP-2026-701", ago: 13, q: [140, 17, 12], numbers: "eu", dates: "dots" }],
  ["clean", { company: 1, number: "LOG-2026-702", ago: 9, q: [11, 4, 15], layout: "sidebar", dates: "short", rows: 5 }],
  ["scan", { kind: "scan", company: 2, number: "CPW-2026-703", ago: 15, q: [6, 14, 10], layout: "boxed", dates: "short", picture: "tilt" }],
  ["clean", { company: 3, number: "FL-2026-704", ago: 7, q: [9, 5, 13], layout: "boxed", dates: "long", due: 21 }],
  ["clean", { company: 4, number: "TG-2026-705", ago: 12, q: [8, 2, 5], layout: "band", dates: "long", rows: 6 }],
  ["clean", { company: 5, number: "OSC-2026-706", ago: 6, q: [26, 6, 4], layout: "french", numbers: "space", dates: "dots" }],
  ["new supplier", { company: NEW, number: "PS-10427", ago: 11, q: [2, 7, 5], dates: "short" }],
  ["clean", { company: 0, number: "HP-2026-708", ago: 16, q: [90, 28, 19], layout: "summary-first", numbers: "eu", dates: "short", rows: 4 }],
  ["new bank account", { company: 3, number: "FL-2026-709", ago: 8, q: [3, 16, 7], layout: "sidebar", dates: "iso", bank: "TEST-0000-6627", kind: "trap", trap: "new bank account" }],
  ["clean", { company: 2, number: "CPW-2026-710", ago: 14, q: [7, 18, 3], dates: "iso", rows: 8 }],
];
export const TIMED: Timed[] = SPECS.map(([kind, s], i) => {
  const { part, ...d } = make("second", i, s);
  void part;
  return { ...d, position: i, kind, file: `time-${String(i).padStart(2, "0")}.${s.picture ? "jpg" : "pdf"}` };
});
/** By hand, Doc Desk, Doc Desk, by hand: neither way always comes second, and there are five invoices between two looks at the same one. */
export const ORDER: ["hand" | "doc_desk", number][] = [
  ["hand", 0], ["doc_desk", 0],
  ...[1, 2, 3, 4, 5].map((n) => ["hand", n] as ["hand", number]), ...[6, 7, 8, 9, 10].map((n) => ["doc_desk", n] as ["doc_desk", number]),
  ...[1, 2, 3, 4, 5].map((n) => ["doc_desk", n] as ["doc_desk", number]), ...[6, 7, 8, 9, 10].map((n) => ["hand", n] as ["hand", number]),
];
