// Builds the 60 fictional documents. Pure and repeatable: same input, same output.
import { createHash, createHmac } from "node:crypto";

export const SAMPLE_NOW = new Date("2026-12-25T18:00:00+07:00");
export const TIMEZONE = "Asia/Bangkok";
export const HIGH_AMOUNT_LIMITS: Record<string, number> = { EUR: 15000, USD: 15000, GBP: 12000 };

export const CHECK_CODES = [
  "bank_changed", "duplicate", "not_invoice", "sum_mismatch", "possible_duplicate", "missing_field",
  "quote_not_found", "bad_date", "high_amount", "new_supplier", "no_text_layer",
] as const;
export type CheckCode = (typeof CHECK_CODES)[number];
export type Status =
  | "received" | "extracting" | "needs_review" | "auto_approved" | "approved" | "rejected" | "failed";

type Supplier = {
  id: string; name: string; taxId: string; bank: string; currency: string; taxRate: number;
  prefix: string; items: [string, number][];
};
export type Check = { code: CheckCode; result: "pass" | "fail" | "skipped"; message: string | null; relatedId: string | null };
export type SampleDoc = {
  id: string; status: Status; source: "upload" | "email"; fileName: string; fileHash: string;
  supplierId: string | null; reason: CheckCode | null; receivedAt: Date; outcomeAt: Date | null;
  rejectReason: string | null; errorMessage: string | null; checks: Check[];
  invoice: null | {
    number: string | null; issueDate: string; dueDate: string; currency: string;
    subtotal: number; tax: number; total: number; bank: string;
    lines: { description: string; quantity: number; unitPrice: number; amount: number }[];
  };
};

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const uuid = (s: string) => {
  const h = sha(`doc-desk-sample:${s}`);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
export const bankHash = (account: string, key: string) =>
  createHmac("sha256", key).update(account.replace(/[^0-9A-Z]/gi, "").toUpperCase()).digest("hex");

const supplier = (
  name: string, taxId: string, last4: string, currency: string, taxRate: number, prefix: string,
  items: [string, number][],
): Supplier => ({ id: uuid(name), name, taxId, bank: `TEST-0000-${last4}`, currency, taxRate, prefix, items });

export const SUPPLIERS: Supplier[] = [
  supplier("Harbor & Pine Supplies", "TEST-TAX-1001", "4821", "EUR", 20, "HP", [["Packing boxes, 40 cm", 1.85], ["Kraft paper roll", 14.2], ["Pallet wrap", 9.75]]),
  supplier("Lumen Office Goods", "TEST-TAX-1002", "7730", "EUR", 20, "LOG", [["Copy paper, 5 reams", 24.9], ["LED desk lamp", 38.5], ["Filing folders, 50 pcs", 16.4]]),
  supplier("Cobalt Print Works", "TEST-TAX-1003", "1956", "GBP", 20, "CPW", [["Product leaflets, 500 pcs", 86], ["Business cards, 200 pcs", 32.5], ["Shipping labels", 21.3]]),
  supplier("Fernway Logistics", "TEST-TAX-1004", "3308", "USD", 8, "FL", [["Regional delivery", 145], ["Warehouse handling, hour", 42], ["Fuel surcharge", 18.6]]),
  supplier("Tallgrass Cleaning", "TEST-TAX-1005", "6412", "USD", 8, "TG", [["Office cleaning, visit", 95], ["Window cleaning", 160], ["Cleaning supplies", 27.4]]),
  supplier("Orchard Street Catering", "TEST-TAX-1006", "9075", "GBP", 20, "OSC", [["Team lunch, person", 13.5], ["Coffee service, day", 48], ["Delivery fee", 12]]),
  supplier("Brightwell Repairs", "TEST-TAX-1007", "2249", "EUR", 20, "BR", [["Door lock replacement", 118], ["Technician call-out", 65], ["Spare parts", 34.9]]),
];

type Spec = {
  day: number; status: Status; reason?: CheckCode; supplier?: number; key?: string;
  sameAs?: string; hours?: number; reject?: string; time?: [number, number];
};
const AUTO_DAYS = [
  76, 74, 71, 69, 66, 64, 61, 58, 56, 54, 50, 48, 46, 43, 41, 38, 36, 33,
  28, 27, 25, 24, 22, 20, 18, 16, 14, 12, 11, 9, 6, 4, 2, 1,
];
const SPECS: Spec[] = [
  ...[88, 87, 85, 84, 82, 80].map((day, i): Spec => ({ day, status: "approved", reason: "new_supplier", supplier: i, hours: 2 + i * 1.7 })),
  ...AUTO_DAYS.map((day, i): Spec => ({ day, status: "auto_approved", supplier: i % 6, key: `auto-${day}` })),
  { day: 52, status: "approved", reason: "high_amount", supplier: 3, hours: 5.5 },
  { day: 40, status: "approved", reason: "bad_date", supplier: 1, hours: 21 },
  { day: 21, status: "approved", reason: "sum_mismatch", supplier: 4, hours: 3.2 },
  { day: 9, status: "approved", reason: "no_text_layer", supplier: 2, hours: 1.1 },
  { day: 60, status: "rejected", reason: "duplicate", sameAs: "auto-61", hours: 1.5, reject: "Already received the day before" },
  { day: 35, status: "rejected", reason: "bank_changed", supplier: 1, hours: 26, reject: "Supplier did not confirm the new account" },
  { day: 17, status: "rejected", reason: "not_invoice", hours: 0.6, reject: "Delivery note, not an invoice" },
  { day: 5, status: "rejected", reason: "sum_mismatch", supplier: 5, hours: 4.4, reject: "Supplier will send a corrected invoice" },
  { day: 44, status: "failed" },
  { day: 3, status: "failed" },
  { day: 3, status: "needs_review", reason: "bank_changed", supplier: 3, time: [15, 20] },
  { day: 1, status: "needs_review", reason: "bank_changed", supplier: 0, time: [11, 5] },
  { day: 4, status: "needs_review", reason: "sum_mismatch", supplier: 1, time: [10, 12] },
  { day: 2, status: "needs_review", reason: "sum_mismatch", supplier: 2, time: [16, 45] },
  { day: 1, status: "needs_review", reason: "new_supplier", supplier: 6, time: [14, 30] },
  { day: 2, status: "needs_review", reason: "no_text_layer", supplier: 4, time: [9, 40] },
  { day: 0, status: "needs_review", reason: "possible_duplicate", sameAs: "auto-1", time: [10, 25] },
  { day: 3, status: "needs_review", reason: "missing_field", supplier: 5, time: [12, 15] },
  { day: 0, status: "extracting", time: [17, 58] },
  { day: 0, status: "received", time: [17, 59] },
];

const iso = (d: Date) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400_000);
const round2 = (n: number) => Math.round(n * 100) / 100;
export const money = (n: number, currency: string) =>
  `${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;

export function buildSample(): SampleDoc[] {
  let seed = 20261225;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const int = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
  const byKey = new Map<string, SampleDoc>();

  return [...SPECS].sort((a, b) => b.day - a.day).map((spec, index) => {
    const twin = spec.sameAs ? byKey.get(spec.sameAs) : undefined;
    if (spec.sameAs && !twin) throw new Error(`Sample ${spec.sameAs} must come earlier`);
    const s = twin ? SUPPLIERS.find((x) => x.id === twin.supplierId)! : spec.supplier === undefined ? null : SUPPLIERS[spec.supplier]!;
    const [h, m] = spec.time ?? [int(8, 16), int(0, 59)];
    const receivedAt = new Date(`${iso(addDays(SAMPLE_NOW, -spec.day))}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+07:00`);
    const seconds = spec.hours ? spec.hours * 3600 : int(8, 41);
    const decided = ["auto_approved", "approved", "rejected", "failed"].includes(spec.status);
    const id = uuid(`document-${index}`);

    let invoice: SampleDoc["invoice"] = null;
    if (s) {
      let lines = s.items.map(([description, unitPrice]) => {
        const quantity = int(2, 24);
        return { description, quantity, unitPrice, amount: round2(quantity * unitPrice) };
      });
      if (spec.reason === "high_amount") lines = [{ description: "Annual freight contract", quantity: 12, unitPrice: 1480, amount: 17760 }];
      const main = spec.reason === "sum_mismatch" && spec.status === "needs_review" && spec.supplier === 1;
      if (main) lines = [{ description: "Office furniture set", quantity: 8, unitPrice: 1300, amount: 10400 }];
      let subtotal = round2(lines.reduce((a, l) => a + l.amount, 0));
      if (spec.reason === "sum_mismatch") subtotal = round2(subtotal + (main ? 300 : 45));
      const tax = round2((subtotal * s.taxRate) / 100);
      const issue = addDays(receivedAt, -int(1, 4));
      invoice = {
        number: spec.reason === "missing_field" ? null : `${s.prefix}-2026-${String(110 + index * 3)}`,
        issueDate: spec.reason === "bad_date" ? "2025-11-02" : iso(issue),
        dueDate: iso(addDays(issue, 30)), currency: s.currency, subtotal, tax, total: round2(subtotal + tax),
        bank: spec.reason === "bank_changed" ? `TEST-0000-${int(1100, 1899)}` : s.bank, lines,
      };
      if (twin?.invoice) invoice = { ...twin.invoice, number: spec.reason === "duplicate" ? twin.invoice.number : invoice.number };
    }

    const message = (): string => {
      const i = invoice;
      const lineSum = i ? round2(i.lines.reduce((a, l) => a + l.amount, 0)) : 0;
      switch (spec.reason) {
        case "bank_changed": return `Bank account ends in ${i!.bank.slice(-4)}, but earlier invoices from ${s!.name} used ${s!.bank.slice(-4)}`;
        case "duplicate": return `Same file and number as an earlier invoice, ${i!.number}`;
        case "not_invoice": return "This looks like a delivery note, not an invoice";
        case "sum_mismatch": return `Lines add up to ${money(lineSum, i!.currency)}, but the invoice says ${money(i!.subtotal, i!.currency)}`;
        case "possible_duplicate": return `Same supplier, date and total as ${twin!.invoice!.number}, but a different number`;
        case "missing_field": return "Invoice number is missing";
        case "bad_date": return "Invoice date 2 Nov 2025 is more than a year old";
        case "high_amount": return `Total ${money(i!.total, i!.currency)} is above the limit of ${money(HIGH_AMOUNT_LIMITS[i!.currency]!, i!.currency)}`;
        case "new_supplier": return `First invoice from ${s!.name}`;
        case "no_text_layer": return "This is a scan, so quotes cannot be compared with the text";
        default: throw new Error(`No message for ${spec.reason}`);
      }
    };
    const skipped = (code: CheckCode) =>
      (spec.reason === "not_invoice" && code !== "not_invoice") ||
      (spec.reason === "new_supplier" && code === "bank_changed") ||
      (spec.reason === "no_text_layer" && code === "quote_not_found");
    const checked = !["received", "extracting", "failed"].includes(spec.status);
    const checks: Check[] = !checked ? [] : CHECK_CODES.map((code) => {
      const fail = code === spec.reason;
      return { code, result: fail ? "fail" : skipped(code) ? "skipped" : "pass", message: fail ? message() : null, relatedId: fail && twin ? twin.id : null };
    });

    const scan = spec.reason === "no_text_layer";
    const base = invoice?.number ?? (spec.reason === "not_invoice" ? "delivery-note" : s ? `${s.prefix.toLowerCase()}-invoice` : `incoming-${index + 1}`);
    const doc: SampleDoc = {
      id, status: spec.status, source: rand() < 0.45 ? "email" : "upload",
      fileName: `${base}.${scan ? "jpg" : "pdf"}`,
      fileHash: spec.reason === "duplicate" ? twin!.fileHash : sha(`file-${index}`),
      supplierId: s?.id ?? null, reason: spec.reason ?? null, receivedAt,
      outcomeAt: decided ? new Date(receivedAt.getTime() + Math.round(seconds) * 1000) : null,
      rejectReason: spec.reject ?? null,
      errorMessage: spec.status === "failed" ? "The AI answer did not match the expected format twice" : null,
      checks, invoice,
    };
    if (spec.key) byKey.set(spec.key, doc);
    return doc;
  });
}
