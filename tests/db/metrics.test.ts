import { describe, expect, it } from "vitest";
import type pg from "pg";
import { actAs, newUser, sandbox } from "./helpers";

// Recounts every figure in plain TypeScript from the raw table, sharing no SQL with the app.
type Raw = { id: string; status: string; primary_reason: string | null; received_at: Date; decided_at: Date | null; failed_at: Date | null };
const DECIDED = ["auto_approved", "approved", "rejected"];

async function raw(db: pg.Client) {
  const docs: Raw[] = (await db.query("select id, status, primary_reason, received_at, decided_at, failed_at from documents where scope='sample'")).rows;
  const { timezone, sample_now } = (await db.query("select timezone, sample_now from app_settings")).rows[0];
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(d);
  const daysAgo = (n: number) => day(new Date(sample_now.getTime() - n * 86400_000));
  return { docs, day, daysAgo, now: sample_now as Date };
}
const median = (xs: number[]) => {
  const s = xs.toSorted((a, b) => a - b);
  const m = s.length >> 1;
  return s.length === 0 ? null : s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

describe.each([7, 30, 90])("numbers for %i days", (days) => {
  it("processed, no-touch, median and comparison", () => sandbox(async (db) => {
    const { docs, day, daysAgo } = await raw(db);
    const inside = docs.filter((d) => d.decided_at && day(d.decided_at) >= daysAgo(days - 1));
    const before = docs.filter((d) => d.decided_at && day(d.decided_at) >= daysAgo(days * 2 - 1) && day(d.decided_at) < daysAgo(days - 1));
    const got = (await db.query("select * from overview_period('sample', $1)", [days])).rows[0];
    expect(inside.length).toBeGreaterThan(0);
    expect(got).toEqual({
      processed: inside.length,
      no_touch: inside.filter((d) => d.status === "auto_approved").length,
      median_seconds: median(inside.map((d) => (d.decided_at!.getTime() - d.received_at.getTime()) / 1000)),
      previous_processed: before.length,
      has_previous: docs.some((d) => day(d.received_at) <= daysAgo(days * 2 - 1)),
    });
  }));

  it("chart columns, and each column equals the rows behind it", () => sandbox(async (db) => {
    const { docs, day, daysAgo } = await raw(db);
    const rows = (await db.query("select * from overview_per_day('sample', $1)", [days])).rows;
    expect(rows).toHaveLength(days);
    expect([rows[0].day, rows.at(-1).day]).toEqual([daysAgo(days - 1), daysAgo(0)]);
    for (const r of rows) {
      const own = docs.filter((d) => { const o = d.decided_at ?? d.failed_at; return o && day(o) === r.day; });
      const n = (s: string) => own.filter((d) => d.status === s).length;
      expect([r.auto_approved, r.reviewed, r.rejected, r.failed], r.day).toEqual([n("auto_approved"), n("approved"), n("rejected"), n("failed")]);
      const behind = (await db.query("select count(*) as n from queue_documents('sample', p_day => $1)", [r.day])).rows[0].n;
      expect(behind, r.day).toBe(own.length);
    }
  }));

  it("card numbers equal the rows opened by a click", () => sandbox(async (db) => {
    const card = (await db.query("select * from overview_period('sample', $1)", [days])).rows[0];
    const rows = (await db.query("select status from queue_documents('sample', p_days => $1, p_decided_only => true)", [days])).rows;
    expect(rows).toHaveLength(card.processed);
    expect(rows.filter((r) => r.status === "auto_approved")).toHaveLength(card.no_touch);
    expect(rows.every((r) => DECIDED.includes(r.status))).toBe(true);
  }));
});

describe("numbers for right now", () => {
  it("waiting, oldest age and reasons", () => sandbox(async (db) => {
    const { docs, now } = await raw(db);
    const waiting = docs.filter((d) => d.status === "needs_review");
    const got = (await db.query("select * from overview_waiting('sample')")).rows[0];
    expect(got.waiting).toBe(waiting.length);
    expect(got.oldest_age_seconds).toBe(Math.max(...waiting.map((d) => (now.getTime() - d.received_at.getTime()) / 1000)));
    const reasons = (await db.query("select * from overview_reasons('sample')")).rows;
    expect(reasons.reduce((a, r) => a + r.documents, 0)).toBe(waiting.length);
    for (const r of reasons) {
      expect(r.documents).toBe(waiting.filter((d) => d.primary_reason === r.reason).length);
      const counts = (await db.query("select * from queue_counts('sample', p_reason => $1)", [r.reason])).rows[0];
      expect(counts.review).toBe(r.documents);
    }
  }));

  it("tab counters equal the rows in each tab, with filters too", () => sandbox(async (db) => {
    for (const args of ["", ", p_search => 'harbor'", ", p_search => 'hp-2026'", ", p_search => '%'", ", p_reason => 'sum_mismatch'", ", p_days => 30"]) {
      const c = (await db.query(`select * from queue_counts('sample'${args})`)).rows[0];
      const rows = (await db.query(`select status from queue_documents('sample'${args})`)).rows;
      const n = (s: string) => rows.filter((r) => r.status === s).length;
      expect([c.auto_approved, c.approved, c.rejected, c.failed, c.all_documents], args).toEqual([n("auto_approved"), n("approved"), n("rejected"), n("failed"), rows.length]);
      if (!args.includes("p_days")) expect(c.review, args).toBe(n("needs_review"));
      if (args.includes("'%'")) expect(rows).toHaveLength(0);
    }
  }));

  // My uploads may hold real invoices, so its numbers are compared with a separate count of that scope alone.
  it("scopes never mix", () => sandbox(async (db) => {
    const p = (await db.query("select * from overview_period('live', 30)")).rows[0];
    const own = (await db.query(`select count(*) filter (where decided_at >= period_start('live', 30) and status in ('approved', 'auto_approved', 'rejected')) as processed,
      count(*) filter (where status = 'needs_review') as waiting from documents where scope = 'live'`)).rows[0];
    const w = (await db.query("select * from overview_waiting('live')")).rows[0];
    expect({ processed: p.processed, waiting: w.waiting }).toEqual(own);
  }));

  it("an empty scope gives zeros", () => sandbox(async (db) => {
    await actAs(db, await newUser(db, "guest")); // a guest sees nothing of My uploads
    const p = (await db.query("select * from overview_period('live', 30)")).rows[0];
    expect(p).toEqual({ processed: 0, no_touch: 0, median_seconds: null, previous_processed: 0, has_previous: false });
    expect((await db.query("select * from overview_waiting('live')")).rows[0]).toEqual({ waiting: 0, oldest_age_seconds: null });
  }));
});
