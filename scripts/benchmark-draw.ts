// Draws the 20 synthetic invoices of the second measurement from their right answers and locks them.
//   npm run benchmark:draw                 writes benchmark/second, benchmark/second-truth.json and benchmark/second-lock.json
//   npm run benchmark:draw -- --specimen <folder>   every layout with throwaway data, to look at the design without opening the final set
// Refuses to draw a set again once it is locked. The first 30 were drawn by an earlier version of this program and stay as they are.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium, type Page } from "@playwright/test";
import { pdfPages } from "../src/lib/pipeline/file.ts";
import type { Extraction } from "../src/lib/invoice/schema.ts";
import { SECOND_DRAWINGS } from "./benchmark-second.ts";
import { DRAWINGS, type DateStyle, type Drawing, type Style } from "./benchmark-set.ts";

const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const MARK: Record<Style, [string, string]> = { en: [",", "."], eu: [".", ","], space: ["\u00a0", ","], swiss: ["'", "."] };
const print = (n: number, style: Style, digits = 2) => {
  const [whole, part] = Math.abs(n).toFixed(digits).split(".") as [string, string | undefined];
  return `${whole.replace(/\B(?=(\d{3})+$)/g, MARK[style][0])}${part ? MARK[style][1] + part : ""}`;
};
const SIGN: Record<string, string> = { EUR: "€", GBP: "£", USD: "$" };
const date = (iso: string, style: DateStyle) => {
  const [y, m, d] = iso.split("-") as [string, string, string];
  const at = new Date(`${iso}T00:00:00Z`);
  switch (style) {
    case "iso": return iso;
    case "dots": return `${d}.${m}.${y}`;
    case "slash": return `${d}/${m}/${y}`;
    case "short": return at.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
    case "long": return at.toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  }
};

const EN = { invoice: "Invoice", number: "Invoice number", issued: "Date", due: "Due date", tax: "Tax ID", to: "Bill to", item: "Description", qty: "Quantity", price: "Unit price", amount: "Amount", sub: "Subtotal", vat: "Tax", total: "Total", bank: "Bank account", terms: "Terms", carried: "Carried forward", page: "Page" };
const WORDS = {
  classic: EN, long: EN,
  boxed: { ...EN, number: "Invoice no.", issued: "Issued", due: "Pay by", qty: "Qty", price: "Price", sub: "Net amount", vat: "VAT", total: "Amount due", bank: "Pay to account" },
  sidebar: { ...EN, number: "No.", issued: "Issue date", due: "Payment due", tax: "VAT no.", item: "Item", qty: "Units", price: "Rate", sub: "Net", vat: "VAT", total: "Total to pay", bank: "Account" },
  "summary-first": { ...EN, number: "Reference", issued: "Date of issue", due: "Due", qty: "Qty", price: "Each", amount: "Line total", sub: "Before tax", vat: "Sales tax", total: "Balance due", bank: "Remit to" },
  german: { ...EN, invoice: "Rechnung", number: "Rechnungsnummer", issued: "Rechnungsdatum", due: "Fällig am", tax: "USt-IdNr.", to: "Rechnung an", item: "Bezeichnung", qty: "Menge", price: "Einzelpreis", amount: "Betrag", sub: "Nettobetrag", vat: "MwSt.", total: "Gesamtbetrag", bank: "Bankverbindung", carried: "Übertrag", page: "Seite" },
  french: { ...EN, invoice: "Facture", number: "Facture n°", issued: "Date de facture", due: "Échéance", tax: "N° TVA", to: "Facturé à", item: "Désignation", qty: "Qté", price: "Prix unitaire", amount: "Montant", sub: "Total HT", vat: "TVA", total: "Total TTC", bank: "Compte à créditer" },
  band: { ...EN, number: "Document", issued: "Raised on", due: "Settle by", tax: "Registration", item: "Service or product", qty: "Count", price: "Per unit", amount: "Sum", sub: "Sum before tax", vat: "Tax", total: "Amount payable", bank: "Wire funds to" },
};

type T = Extract<Drawing["truth"], { is_invoice: true }>;
/** A quotation has no invoice values in its truth, so what it shows is made up here. */
const printed = (d: Drawing): T => (d.truth.is_invoice ? d.truth : {
  is_invoice: true, supplier: "Cobalt Print Works", tax_id: "TEST-TAX-1003", invoice_number: "CPW-Q-77", issue_date: "2026-12-22", due_date: null, currency: "GBP", subtotal: 602.6, tax: 120.52, total: 723.12, bank_account: null,
  lines: [{ description: "Product leaflets, 500 pcs", quantity: 5, unit_price: 86, amount: 430 }, { description: "Business cards, 200 pcs", quantity: 4, unit_price: 32.5, amount: 130 }, { description: "Shipping labels", quantity: 2, unit_price: 21.3, amount: 42.6 }],
});

/** The page and the texts that must be found in it afterwards. */
function build(d: Drawing) {
  const t = printed(d);
  const { layout, numbers, picture } = d.look;
  const w = WORDS[layout];
  const quote = d.look.heading;
  const n = (v: number, digits?: number) => print(v, numbers, digits);
  const m = (v: number) => (d.look.sign ? `${SIGN[t.currency!]}${n(v)}` : `${n(v)} ${t.currency}`);
  const texts: string[] = [];
  const say = (v: string) => { texts.push(v); return v; };
  const issued = say(date(t.issue_date!, d.look.dates));
  const meta = [
    t.invoice_number && [quote ? "Quotation no." : w.number, say(t.invoice_number)], [quote ? "Date" : w.issued, issued],
    t.due_date && [w.due, say(date(t.due_date, d.look.dates))], d.look.terms && !quote && [w.terms, d.look.terms],
  ].filter((r): r is [string, string] => Boolean(r));
  const supplier = say(t.supplier!);
  const tax = t.tax_id && `${w.tax}: ${say(t.tax_id)}`;
  const sums: [string, string][] = [[w.sub, say(m(t.subtotal!))], [`${w.vat} ${d.taxRate}%`, say(m(t.tax!))], [w.total, say(m(t.total!))]];
  const bank = t.bank_account && `${w.bank}: <span style="white-space:nowrap">${say(t.bank_account)}</span>`;
  const row = (l: T["lines"][number]) => `<tr><td>${say(l.description)}</td><td>${say(n(l.quantity, 0))}</td><td>${say(n(l.unit_price))}</td><td>${say(n(l.amount))}</td></tr>`;
  const head = `<thead><tr><th>${w.item}</th><th>${w.qty}</th><th>${w.price}</th><th>${w.amount}</th></tr></thead>`;
  const table = (rows: string) => `<table class="items">${head}<tbody>${rows}</tbody></table>`;
  const metaRows = meta.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("");
  const sumTable = `<table class="sum">${sums.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("")}</table>`;
  const title = quote ?? w.invoice;
  const to = `<div class="to">${w.to}: Northfield Studio (fictional company)</div>`;
  const end = `${d.look.copy ? "<p>Copy sent again on request</p>" : ""}${quote ? "<p>This is an offer, not an invoice. Nothing has to be paid. Valid for 30 days.</p>" : ""}${d.look.note ? `<p>${say(d.look.note)}</p>` : ""}<p class="fine">Fictional document for measuring Doc Desk.</p>`;

  let body: string;
  if (layout === "sidebar") {
    body = `<div class="side"><aside><h1>${supplier}</h1>${tax ? `<p>${tax}</p>` : ""}<table class="meta stack">${meta.map(([a, b]) => `<tr><td>${a}<br><b>${b}</b></td></tr>`).join("")}</table>${bank ? `<p>${bank}</p>` : ""}</aside>
      <div><h2>${title}</h2>${to}${table(t.lines.map(row).join(""))}${sumTable}${end}</div></div>`;
  } else if (layout === "boxed") {
    body = `<h1 class="center">${title}</h1><div class="boxes"><div>${supplier}<br>${tax || ""}</div><div><table class="meta">${metaRows}</table></div></div>${to}${table(t.lines.map(row).join(""))}${sumTable}<div class="pay">${bank || ""}</div>${end}`;
  } else if (layout === "summary-first") {
    body = `<h2>${title}</h2><div class="hero">${sumTable}<table class="meta">${metaRows}</table></div>${bank ? `<div>${bank}</div>` : ""}${to}${table(t.lines.map(row).join(""))}<div class="foot">${supplier}${tax ? ` · ${tax}` : ""}</div>${end}`;
  } else if (layout === "french") {
    body = `<div class="top"><div><h2>${title}</h2><table class="meta">${metaRows}</table></div><div class="right"><h1>${supplier}</h1>${tax || ""}</div></div>${to}${table(t.lines.map(row).join(""))}<div class="top"><div>${bank || ""}</div>${sumTable}</div>${end}`;
  } else if (layout === "band") {
    // Labels stand above the values, and who to pay is only in the last lines of the last page.
    body = `<div class="band"><b>${title}</b><span>${supplier}</span></div><table class="cells"><tr>${meta.map(([a, b]) => `<td>${a}<br><b>${b}</b></td>`).join("")}</tr></table>${to}${table(t.lines.map(row).join(""))}${sumTable}<div class="cols"><div>${supplier}</div><div>${tax || ""}</div><div>${bank || ""}</div></div>${end}`;
  } else if (layout === "german") {
    // Every page ends and starts with the running total: a row that is not an item.
    const per = [16, 24, 24];
    const pages: string[] = [];
    for (let at = 0, p = 0; at < t.lines.length; at += per[p++]!) {
      const part = t.lines.slice(at, at + per[p]!);
      const sum = (k: number) => n(t.lines.slice(0, k).reduce((x, l) => x + l.amount, 0));
      const last = at + part.length >= t.lines.length;
      const carried = (k: number) => `<tr class="carry"><td>${w.carried}</td><td></td><td></td><td>${sum(k)}</td></tr>`;
      pages.push(`<section>${p === 0 ? `<div class="top"><div><h1>${supplier}</h1>${tax || ""}</div><table class="meta">${metaRows}</table></div>${to}` : ""}
        <h2>${title}, ${w.page} ${p + 1}</h2>${table(`${p ? carried(at) : ""}${part.map(row).join("")}${last ? "" : carried(at + part.length)}`)}${last ? `${sumTable}<div>${bank}</div>${end}` : ""}</section>`);
    }
    body = pages.join("");
  } else {
    body = `<div class="top"><div><h1>${supplier}</h1>${tax || ""}</div><div><h1>${title}</h1><table class="meta">${metaRows}</table></div></div>${to}${table(t.lines.map(row).join(""))}${sumTable}<div>${bank || ""}</div>${end}`;
  }
  const paper = picture === "tilt" ? "body{transform:rotate(1.9deg);margin:44px 46px;background:#f5f2e9;filter:contrast(.85) blur(.35px)}"
    : picture === "shadow" ? "body{transform:rotate(-1.1deg);margin:40px 44px;background:#efeade;filter:contrast(.8)} html::after{content:'';position:fixed;inset:0;background:linear-gradient(115deg,#0000 35%,#0007 95%)}"
    : picture === "noise" ? "body{transform:rotate(.7deg);margin:36px 42px;background:#eee;filter:grayscale(1) contrast(.75) blur(.55px)} html::after{content:'';position:fixed;inset:0;opacity:.35;background:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='400'%3E%3Cfilter id='n'%3E%3CfeTurbulence baseFrequency='.8'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='400' height='400' filter='url(%23n)'/%3E%3C/svg%3E\")}" : "";
  const html = `<!doctype html><meta charset="utf-8"><title>Document</title><style>
    @page{size:A4;margin:${picture ? 0 : "14mm"}} ${picture ? "html{background:#cfcabf}" : ""}
    body{font:13px/1.45 ${layout === "german" ? "Georgia,serif" : layout === "boxed" ? "'Courier New',monospace" : layout === "sidebar" ? "Verdana,sans-serif" : layout === "french" ? "'Trebuchet MS',sans-serif" : layout === "band" ? "Calibri,sans-serif" : "Arial,sans-serif"};color:#1a1d2b;margin:0;${picture ? "padding:44px;width:680px;" : ""}}
    ${layout === "sidebar" ? "body{font-size:11.5px}" : ""}
    h1{font-size:22px;margin:0 0 4px} h2{font-size:17px;margin:14px 0 6px} .center{text-align:center} .top,.boxes,.hero{display:flex;justify-content:space-between;gap:28px;margin-bottom:18px} .boxes>div{border:1px solid #333;padding:10px;flex:1}
    table{border-collapse:collapse} .items{width:100%;margin:16px 0} .items th,.items td{padding:6px 5px;border-bottom:1px solid #ccd;text-align:right} .items th:first-child,.items td:first-child{text-align:left} .items tr{break-inside:avoid}
    .meta td{padding:1px 0} .meta td+td{padding-left:14px;font-weight:bold} .stack td{padding:6px 0} .sum td{padding:4px 6px} .sum td+td{text-align:right} .items+.sum{margin-left:auto;width:290px} .sum tr:last-child{font-weight:bold}
    .side{display:grid;grid-template-columns:180px 1fr;gap:26px} aside{background:#eef0f6;padding:14px} aside h1{font-size:17px} section+section{break-before:page} .carry td{font-style:italic} .right{text-align:right} .band{display:flex;justify-content:space-between;background:#26324d;color:#fff;padding:14px;font-size:18px;-webkit-print-color-adjust:exact} .cells{margin:12px 0} .cells td{padding-right:36px} .cols{display:grid;grid-template-columns:1fr 1fr 1fr;gap:20px;margin-top:22px;border-top:2px solid #26324d;padding-top:8px;font-size:12px} .foot,.fine{color:#555;margin-top:14px} ${paper}</style><body>${body}</body>`;
  return { html, texts };
}

/** The answer of an AI that makes no mistakes. For tests only: it never counts as a measurement. */
export function perfectAnswer(d: Drawing): Extraction {
  const t = printed(d);
  const { numbers, sign } = d.look;
  const f = (value: string | null) => ({ value, quote: value, page: value ? 1 : null });
  const n = (v: number, digits?: number) => print(v, numbers, digits);
  const m = (v: number) => f(sign ? `${SIGN[t.currency!]}${n(v)}` : `${n(v)} ${t.currency}`);
  return {
    is_invoice: d.truth.is_invoice, document_kind: d.truth.is_invoice ? "invoice" : "quotation",
    supplier: f(t.supplier), tax_id: f(t.tax_id), invoice_number: f(t.invoice_number), issue_date: f(date(t.issue_date!, d.look.dates)), due_date: f(t.due_date && date(t.due_date, d.look.dates)),
    currency: f(sign ? SIGN[t.currency!]! : t.currency), subtotal: m(t.subtotal!), tax: m(t.tax!), total: m(t.total!), bank_account: f(t.bank_account),
    lines: t.lines.map((l) => { const v = { description: l.description, quantity: n(l.quantity, 0), unit_price: n(l.unit_price), amount: n(l.amount) }; return { ...v, quote: Object.values(v).join(" "), page: 1 }; }),
  };
}

export async function draw(page: Page, d: Drawing, path: string) {
  const { html, texts } = build(d);
  await page.setContent(html);
  const squeeze = (s: string) => s.normalize("NFKC").replace(/\s+/g, " ");
  if (d.look.picture) {
    // A picture has no text to search, so the page is checked before it is photographed: everything is there and nothing sticks out.
    const seen = await page.evaluate(() => ({ text: document.body.innerText, wide: document.body.scrollWidth > document.body.clientWidth }));
    const lost = texts.filter((t) => !squeeze(seen.text).includes(squeeze(t)));
    if (lost.length || seen.wide) throw new Error(`${d.file}: ${lost.length} texts are missing${seen.wide ? ", the page is too wide" : ""}`);
    await page.screenshot({ path, type: "jpeg", quality: d.look.picture === "noise" ? 45 : 62, fullPage: true });
    return;
  }
  await page.pdf({ path, preferCSSPageSize: true, printBackground: true });
  const pages = await pdfPages(new Uint8Array(readFileSync(path)));
  const text = squeeze(pages.join(" "));
  const lost = texts.filter((t) => !text.includes(squeeze(t)));
  if (lost.length || pages.length !== d.look.pages) throw new Error(`${d.file}: ${lost.length} texts are missing, ${pages.length} pages instead of ${d.look.pages}`);
}

async function main() {
  const at = process.argv.indexOf("--specimen");
  const browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 860, height: 1000 }, deviceScaleFactor: 1.5 });
  try {
    if (at > 0) {
      const folder = process.argv[at + 1]!;
      mkdirSync(folder, { recursive: true });
      // The layouts and pictures of the final set, filled with an invoice from the tuning set.
      const [short, long] = [DRAWINGS.find((d) => d.part === "tuning" && d.position === 1)!, DRAWINGS.find((d) => d.part === "tuning" && d.position === 6)!];
      for (const [name, base, look] of [["summary-first", long, { layout: "summary-first", pages: 2 }], ["german", long, { layout: "german", pages: 2 }], ["noise", short, { picture: "noise" }], ["shadow-sidebar", short, { picture: "shadow", layout: "sidebar" }], ["french", short, { layout: "french" }], ["band", long, { layout: "band", pages: 2 }], ["noise-sidebar", short, { picture: "noise", layout: "sidebar" }], ["tilt-boxed", short, { picture: "tilt", layout: "boxed" }]] as const) {
        const d = { ...base, file: name, look: { ...base.look, ...look } } as Drawing;
        await draw(page, d, `${folder}/${name}.${d.look.picture ? "jpg" : "pdf"}`);
      }
      console.log(`8 specimens in ${folder}`);
    } else {
      if (existsSync("benchmark/second-lock.json")) throw new Error("This set is locked. A new measurement needs 20 new documents, not a new drawing of these.");
      mkdirSync("benchmark/second", { recursive: true });
      for (const d of SECOND_DRAWINGS) await draw(page, d, `benchmark/second/${d.file}`);
      const truth = `${JSON.stringify(SECOND_DRAWINGS.map(({ look, taxRate, ...item }) => { void look; void taxRate; return item; }), null, 1)}\n`;
      writeFileSync("benchmark/second-truth.json", truth);
      const final = Object.fromEntries(SECOND_DRAWINGS.map((d) => [d.file, sha(readFileSync(`benchmark/second/${d.file}`))]));
      writeFileSync("benchmark/second-lock.json", `${JSON.stringify({ truth: sha(truth), final, request: null, measured_on: null }, null, 1)}\n`);
      console.log(`Drawn and locked: ${Object.keys(final).length}`);
    }
  } finally { await browser.close(); }
}
if (import.meta.main) await main();
