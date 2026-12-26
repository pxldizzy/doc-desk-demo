import { describe, expect, it } from "vitest";
import { sandbox } from "./helpers";

describe("sample data", () => {
  it("has 60 documents with the agreed outcomes", () => sandbox(async (db) => {
    const { rows } = await db.query("select status, count(*) as n from documents where scope='sample' group by status");
    expect(Object.fromEntries(rows.map((r) => [r.status, r.n]))).toEqual({
      auto_approved: 34, approved: 10, rejected: 4, failed: 2, needs_review: 8, received: 1, extracting: 1,
    });
  }));

  it("lines, subtotal, tax and total agree except where the check says otherwise", () => sandbox(async (db) => {
    const { rows } = await db.query(`
      select d.id from documents d join invoices i on i.document_id=d.id
      join (select document_id, sum(amount) as s, bool_and(abs(quantity*unit_price-amount)<=0.01) as ok from line_items group by 1) l on l.document_id=d.id
      left join checks c on c.document_id=d.id and c.code='sum_mismatch'
      where d.scope='sample' and (not l.ok or abs(i.subtotal+i.tax-i.total)>0.01 or (abs(l.s-i.subtotal)>0.01) <> (c.result='fail'))`);
    expect(rows).toEqual([]);
  }));

  it("the main reason is the most important failed check", () => sandbox(async (db) => {
    const { rows } = await db.query(`
      select d.id from documents d left join lateral
        (select min(code) as top, count(*) as n from checks c where c.document_id=d.id and c.result='fail') f on true
      where d.scope='sample' and (d.primary_reason is distinct from f.top
        or (d.status in ('needs_review','auto_approved','approved','rejected') and (select count(*) from checks c where c.document_id=d.id)<>11))`);
    expect(rows).toEqual([]);
  }));

  it("bank, amount and supplier checks match the stored values", () => sandbox(async (db) => {
    const { rows } = await db.query(`
      select d.id from documents d join invoices i on i.document_id=d.id join suppliers s on s.id=d.supplier_id
      left join checks b on b.document_id=d.id and b.code='bank_changed'
      left join checks h on h.document_id=d.id and h.code='high_amount'
      where d.scope='sample' and ((right(i.bank_account,4)<>s.bank_last4) <> (b.result='fail')
        or (i.total > (select (high_amount_limits->>i.currency)::numeric from app_settings)) <> (h.result='fail')
        or (d.status='auto_approved' and not exists (select 1 from documents p where p.supplier_id=d.supplier_id and p.status='approved' and p.decided_at<d.received_at)))`);
    expect(rows).toEqual([]);
  }));

  it("every document's history ends in its current status and never runs backwards", () => sandbox(async (db) => {
    const { rows } = await db.query(`
      select d.id from documents d join lateral
        (select (array_agg(to_status order by id desc))[1] as last, (array_agg(from_status order by id))[1] as first_from,
          array_agg(created_at order by id) = array_agg(created_at order by created_at, id) as ordered from events e where e.document_id=d.id) h on true
      where d.scope='sample' and (h.last<>d.status or h.first_from is not null or not h.ordered)`);
    expect(rows).toEqual([]);
  }));
  it("bank endings shown side by side are the ones the check compared", () => sandbox(async (db) => {
    const { rows } = await db.query(`select c.message, right(i.bank_account, 4) as now, s.bank_last4 as before
      from documents d join suppliers s on s.id=d.supplier_id join invoices i on i.document_id=d.id
      join checks c on c.document_id=d.id and c.code='bank_changed'
      where d.scope='sample' and d.status='needs_review' and d.primary_reason='bank_changed'`);
    expect(rows.length).toBe(2);
    for (const r of rows) {
      expect(r.now).not.toBe(r.before);
      expect(r.message).toMatch(new RegExp(`ends in ${r.now},.* used ${r.before}$`));
    }
  }));
});
