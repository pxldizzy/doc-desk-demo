import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/keep-alive/route";
import { config } from "@/proxy";

const SECRET = "unit-test-value";
const call = (authorization?: string) =>
  GET(new Request("http://localhost/api/keep-alive", { headers: authorization ? { authorization } : {} }));
const network = vi.fn();

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://db.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "public-key");
  vi.stubEnv("CRON_SECRET", SECRET);
  vi.stubGlobal("fetch", network);
  network.mockImplementation(async () => Response.json("2026-12-26T01:00:00+00:00"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  network.mockReset();
});

describe("keep-alive", () => {
  it("asks the database once when Vercel calls with the secret", async () => {
    const response = await call(`Bearer ${SECRET}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, databaseTime: "2026-12-26T01:00:00+00:00" });
    expect(network).toHaveBeenCalledOnce();
    expect(String(network.mock.calls[0]?.[0])).toBe("http://db.test/rest/v1/rpc/keep_alive");
  });

  it("refuses strangers and a missing secret without touching the database", async () => {
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "");
    expect((await call("Bearer ")).status).toBe(401);
    expect(network).not.toHaveBeenCalled();
  });

  it("reports a failure when the database does not answer", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    network.mockImplementation(async () => Response.json({ code: "X", message: "down" }, { status: 400 }));
    expect((await call(`Bearer ${SECRET}`)).status).toBe(502);
  });

  it("runs several times a day, each entry once a day as the free plan requires", () => {
    const { crons } = JSON.parse(readFileSync("vercel.json", "utf8")) as { crons: { path: string; schedule: string }[] };
    expect(crons.length).toBeGreaterThanOrEqual(3);
    for (const c of crons) {
      expect(c.path).toBe("/api/keep-alive");
      expect(c.schedule).toMatch(/^\d+ \d+ \* \* \*$/);
    }
  });

  it("the sign-in redirect skips only this address and the signed job", () => {
    const guarded = new RegExp(`^${config.matcher[0]}$`);
    expect(guarded.test("/api/keep-alive")).toBe(false);
    expect(guarded.test("/api/jobs/retry")).toBe(false);
    for (const path of ["/overview", "/queue", "/upload", "/api/keep-alive/x", "/api/other", "/api/jobs/retry/x", "/api/jobs", "/api/uploads", "/api/documents/1/file"]) expect(guarded.test(path), path).toBe(true);
  });
});
