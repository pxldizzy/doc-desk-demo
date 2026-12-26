import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cloudTarget, dbConfig } from "../../scripts/db-connection";

const ref = "abcdefghijklmnopqrst";
const api = `https://${ref}.supabase.co`;
const pooler = (user = `postgres.${ref}`, port = 5432) => `postgresql://${user}:pw@aws-1-ap-southeast-1.pooler.supabase.com:${port}/postgres`;

describe("cloud connection", () => {
  it("reads the project and region from the settings", () => {
    expect(cloudTarget(api, pooler())).toEqual({ ref, region: "ap-southeast-1" });
  });
  it("refuses two different projects, the direct string and the transaction pooler", () => {
    expect(() => cloudTarget(api, pooler("postgres.zzzzzzzzzzzzzzzzzzzz"))).toThrow(/different projects/);
    expect(() => cloudTarget(api, `postgresql://postgres:pw@db.${ref}.supabase.co:5432/postgres`)).toThrow(/Session pooler/);
    expect(() => cloudTarget(api, pooler(undefined, 6543))).toThrow(/Session pooler/);
  });
  it("never connects to the cloud without a certificate", () => {
    expect(() => dbConfig(pooler(), "")).toThrow(/certificate/);
    expect(dbConfig("postgresql://postgres:pw@127.0.0.1:54322/postgres")).not.toHaveProperty("ssl");
  });
  it("keeps Vercel functions in Singapore, next to the database", () => {
    expect(JSON.parse(readFileSync("vercel.json", "utf8")).regions).toEqual(["sin1"]);
  });
});
