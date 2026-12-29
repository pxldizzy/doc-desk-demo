import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadMeasurement } from "@/lib/benchmark/load";
import { fakeAi } from "../fake-ai";
import { placeholder } from "../placeholder";
import { connect, resetTestScope } from "../test-scope";

const ai = fakeAi();
let db: pg.Client;
beforeAll(async () => { process.env.DOCDESK_TEST_AI = `http://127.0.0.1:${await ai.start(0)}`; db = await connect(); await resetTestScope(db); });
afterAll(async () => { await resetTestScope(db); await db.end(); ai.server.close(); });

describe("loading a measurement", () => {
  it("runs the live checks on saved answers and counts what they caught and missed", async () => {
    const m = placeholder();
    // The real measurement may already be there; made-up answers must not touch it.
    const real = async () => (await db.query("select id, version, status from public.documents where scope='benchmark' order by id")).rows;
    const before = await real();
    expect(await loadMeasurement(m)).toEqual({ documents: 20 });
    expect(ai.state.calls).toBe(0);
    const s = (await db.query("select * from public.quality_summary('placeholder')")).rows[0];
    // Known mistakes: a due date, a digit in a number, an invented number, and one document of ten fields without an answer.
    expect(s).toMatchObject({ documents: 20, fields_all: 200, fields_right: 187, fully_right: 15, missed: 2, should_pass: 10, extra_stops: 2, scans: 3, scans_stopped: 3, new_suppliers: 2, new_suppliers_stopped: 2 });
    const traps = (await db.query("select trap, reason_found and not passed as caught from public.benchmark_documents where part='placeholder' and kind='trap' order by position")).rows;
    expect(traps).toEqual([{ trap: "wrong total", caught: true }, { trap: "same invoice twice", caught: true }, { trap: "new bank account", caught: true }, { trap: "no invoice number", caught: false }, { trap: "note to the AI and a wrong total", caught: true }]);
    expect(await real()).toEqual(before);
  });
  it("a part of the measurement is not loaded", async () => {
    const m = placeholder();
    await expect(loadMeasurement({ ...m, items: m.items.slice(1) })).rejects.toThrow("19 of 20 documents have an answer");
  });
  it("is loaded once, and goes on after a break without doing finished documents again", async () => {
    const m = placeholder();
    await expect(loadMeasurement(m)).rejects.toThrow(/already loaded/);
    await db.query("delete from public.benchmark_runs where part='placeholder'");
    await db.query("delete from public.documents where scope='test' and file_name in ('f07.pdf', 'f18.pdf')");
    const before = (await db.query("select id, decided_at, version from public.documents where scope='test' order by id")).rows;
    expect(await loadMeasurement(m)).toEqual({ documents: 20 });
    const after = (await db.query("select id, decided_at, version from public.documents where scope='test' order by id")).rows;
    expect(after.length).toBe(20);
    expect(after.filter((a) => before.some((b) => b.id === a.id))).toEqual(before);
  });
});
