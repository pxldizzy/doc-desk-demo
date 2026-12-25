import { describe, expect, it } from "vitest";
import { parsePeriod, parseQueue, queueHref } from "@/lib/filters";
import { day, duration, moment, money } from "@/lib/format";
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

describe("return address after sign-in", () => {
  it.each(["https://evil.test", "//evil.test", "/\\evil.test", "/a\\b", "/login?next=/x", undefined, ["/x"]])("refuses %s", (v) => {
    expect(safeNext(v)).toBe("/overview");
  });
  it("keeps pages of this site", () => expect(safeNext("/queue?tab=all")).toBe("/queue?tab=all"));
});
