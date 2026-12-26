import { describe, expect, it } from "vitest";
import { parsePeriod, parseQueue, queueHref } from "@/lib/filters";
import { MAX_BLOCKS, fitsBlocks, spell } from "@/components/overview/outcomes";
import { day, duration, headline, last4, moment, money } from "@/lib/format";
import { safeNext } from "@/lib/safe-next";

describe("address filters", () => {
  it("falls back to safe values on nonsense", () => {
    expect(parsePeriod({ days: "12" })).toBe(30);
    expect(parsePeriod({ days: "90" })).toBe(90);
    expect(parseQueue({ tab: "x", reason: "'; drop", days: "-1", day: "2026-02-31", page: "0", sort: "id" })).toEqual({
      tab: "review", q: "", reason: null, days: null, day: null, decided: false, sort: null, page: 1,
    });
  });
  it("survives a round trip through the address", () => {
    const f = parseQueue({ tab: "all", q: " A&B ", reason: "duplicate", days: "30", day: "2026-12-01", decided: "1", sort: "time", page: "2" });
    expect(parseQueue(Object.fromEntries(new URL(queueHref(f), "http://x").searchParams))).toEqual(f);
    expect(f.q).toBe("A&B");
  });
  it("drops date filters on the Review tab", () => {
    expect(queueHref({ tab: "review", days: 30, day: "2026-12-01", decided: true })).toBe("/queue?tab=review");
  });
});

describe("text on screen", () => {
  it("always shows a currency", () => {
    expect(money(10400, "EUR")).toBe("10,400.00 EUR");
    expect(money(5, null)).toContain("no currency");
    expect(money(null, null)).toBe("—");
  });
  it("shortens durations", () => {
    expect([0, 59, 60, 3600, 12000, 86400, 187200, null].map(duration)).toEqual(["0s", "59s", "1m", "1h", "3h 20m", "1d", "2d 4h", "—"]);
  });
  it("shows dates without shifting them", () => {
    expect(day("2026-12-25")).toBe("25 Dec 2026");
    expect(moment("2026-12-25T11:00:00Z", "Asia/Bangkok")).toBe("25 Dec 2026, 18:00");
  });
});

describe("overview", () => {
  it("counts invoices in the headline", () => {
    expect([0, 1, 2, 8].map(headline)).toEqual(["Nothing needs review", "1 invoice needs your decision", "2 invoices need your decision", "8 invoices need your decision"]);
  });
  it("takes only the last four characters of an account", () => {
    expect(["TEST-0000-1809", "DE89 3704 0044 0532 01 30", "gb-12ab", "3308", "12", "", null].map(last4)).toEqual(["1809", "0130", "12AB", "3308", null, null, null]);
  });
  it("uses blocks only for short periods without busy days", () => {
    const row = (auto_approved: number, failed = 0) => ({ day: "2026-12-25", auto_approved, reviewed: 0, rejected: 0, failed });
    expect(fitsBlocks(30, [row(0), row(MAX_BLOCKS - 1, 1)])).toBe(true);
    expect(fitsBlocks(7, [row(1), row(MAX_BLOCKS, 1)])).toBe(false);
    expect(fitsBlocks(90, [row(1)])).toBe(false);
    expect(spell(row(3, 1))).toBe("3 auto-approved, 1 failed");
  });
});

describe("return address after sign-in", () => {
  it.each(["https://evil.test", "//evil.test", "/\\evil.test", "/a\\b", "/login?next=/x", undefined, ["/x"]])("refuses %s", (v) => {
    expect(safeNext(v)).toBe("/overview");
  });
  it("keeps pages of this site", () => expect(safeNext("/queue?tab=all")).toBe("/queue?tab=all"));
});
