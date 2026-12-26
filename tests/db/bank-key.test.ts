import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type pg from "pg";
import { normalize, runChecks, type Facts } from "@/lib/invoice/checks";
import { Extraction } from "@/lib/invoice/schema";
import { bankHash } from "@/lib/pipeline/bank";
import { readAnswer } from "@/lib/pipeline/gemini";
import { HIGH_AMOUNT_LIMITS, SUPPLIERS } from "../../scripts/sample-data";
import { KNOWN, confirmKey } from "../../scripts/seed-live";
import { sandbox } from "./helpers";

const key = process.env.BANK_HASH_KEY!;
const STOP = /BANK_HASH_KEY is not the key/;
const answer = readAnswer(JSON.parse(readFileSync("tests/fixtures/ai/clean.json", "utf8"))).text!;

/** What the site would say about the bank account of an invoice from this supplier. A recorded answer is used, not the AI. */
async function bankCheck(db: pg.Client, document: string, s: (typeof SUPPLIERS)[number], bank: string) {
  const x = Extraction.parse(JSON.parse(answer));
  x.supplier.value = s.name; x.tax_id.value = s.taxId; x.bank_account.value = bank;
  const invoice = normalize(x)!;
  const facts = (await db.query("select invoice_facts($1,$2,$3,$4,$5,$6,$7) as f",
    [document, invoice.supplier_name, invoice.supplier_tax_id, invoice.invoice_number, invoice.issue_date, invoice.total, invoice.currency])).rows[0].f as Facts;
  const { checks, primary_reason } = runChecks(x, invoice, { pages: null, today: "2026-12-28", limits: HIGH_AMOUNT_LIMITS, hash: (a) => bankHash(a, key), facts });
  return { bank: checks.find((c) => c.code === "bank_changed")!.result, supplier: checks.find((c) => c.code === "new_supplier")!.result, reason: primary_reason };
}

describe("bank account key", () => {
  it.each([["sample", SUPPLIERS], ["live", KNOWN]] as const)("%s: the old account is known, another one is bank_changed", (scope, suppliers) => sandbox(async (db) => {
    let id = randomUUID() as string;
    if (scope === "sample") id = (await db.query("select id from documents where scope = 'sample' limit 1")).rows[0].id;
    else await db.query("insert into documents (id, scope, source, file_name, file_hash, file_path) values ($1,'live','upload','x.pdf',$2,$2)", [id, id]);
    expect((await db.query("select count(*) as n from suppliers where scope = $1", [scope])).rows[0].n).toBe(suppliers.length);
    for (const s of suppliers) {
      expect(await bankCheck(db, id, s, s.bank), s.name).toMatchObject({ bank: "pass", supplier: "pass" });
      expect(await bankCheck(db, id, s, "TEST-0000-1838"), s.name).toMatchObject({ bank: "fail", supplier: "pass", reason: "bank_changed" });
    }
  }));

  it("every sample invoice still gives the bank result that is shown", () => sandbox(async (db) => {
    const { rows } = await db.query(`select i.bank_account, s.bank_hash, b.result from documents d join invoices i on i.document_id = d.id
      join suppliers s on s.id = d.supplier_id join checks b on b.document_id = d.id and b.code = 'bank_changed'
      where d.scope = 'sample' and b.result <> 'skipped' and i.bank_account is not null`);
    expect(rows.length).toBeGreaterThan(40);
    expect(rows.filter((r) => (bankHash(r.bank_account, key) === r.bank_hash) !== (r.result === "pass"))).toEqual([]);
    expect(rows.some((r) => r.result === "fail")).toBe(true);
  }));

  it("the loading scripts accept only the key this database was prepared with", () => sandbox(async (db) => {
    await confirmKey(db, key);
    await expect(confirmKey(db, "another")).rejects.toThrow(STOP);
    await db.query("update app_settings set bank_key_check = null");
    await expect(confirmKey(db, "another"), "no control value, but the suppliers do not fit").rejects.toThrow(STOP);
    expect((await db.query("select bank_key_check from app_settings")).rows[0].bank_key_check).toBeNull();
    await confirmKey(db, key);
    expect((await db.query("select bank_key_check is not null as set from app_settings")).rows[0].set).toBe(true);
  }));

  it.skipIf(process.env.DOCDESK_CLOUD).each(["seed-live", "seed-sample"])("%s stops with a clear message", (script) => {
    const run = spawnSync(process.execPath, [`scripts/${script}.ts`], { encoding: "utf8", env: { ...process.env, BANK_HASH_KEY: "another" } });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toMatch(STOP);
  });
});
