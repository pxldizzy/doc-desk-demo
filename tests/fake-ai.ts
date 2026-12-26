// Stands in for the Gemini service in tests: gives the recorded answer that belongs to the file it receives.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createServer, type Server } from "node:http";

export type Mode = "ok" | "429" | "429-day" | "500" | "400" | "bad_json" | "hang" | "slow";
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

export function fakeAi() {
  const answers = new Map(readdirSync("test-invoices").filter((f) => /\.(pdf|jpg)$/.test(f)).map((f) => [sha(readFileSync(`test-invoices/${f}`)), `tests/fixtures/ai/${f.replace(/\.\w+$/, ".json")}`]));
  const state = { calls: 0, next: [] as Mode[], lastBody: null as Record<string, unknown> | null };
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c)).on("end", async () => {
      const text = Buffer.concat(chunks).toString();
      const send = (status: number, body: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
      if (req.url === "/next") { state.next = JSON.parse(text) as Mode[]; return send(200, {}); }
      if (req.url === "/calls") return send(200, { calls: state.calls });
      const body = JSON.parse(text) as { input: { data?: string }[] };
      state.calls++;
      state.lastBody = body as Record<string, unknown>;
      const mode = state.next.shift() ?? "ok";
      if (mode === "hang") return;
      if (mode === "slow") await new Promise((r) => setTimeout(r, 2500));
      if (mode === "429") return send(429, { error: { code: 429, details: [{ retryDelay: "90s" }] } });
      if (mode === "429-day") return send(429, { error: { code: 429, message: "Quota exceeded: requests PerDay" } });
      if (mode === "500" || mode === "400") return send(Number(mode), { error: { code: Number(mode) } });
      if (mode === "bad_json") return send(200, { status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: '{"is_invoice": tru' }] }] });
      const file = answers.get(sha(Buffer.from(body.input[0]?.data ?? "", "base64")));
      return file && existsSync(file) ? send(200, JSON.parse(readFileSync(file, "utf8"))) : send(400, { error: { message: "no recorded answer for this file" } });
    });
  });
  return { state, server, start: (port: number) => new Promise<number>((ok) => server.listen(port, "127.0.0.1", () => ok((server.address() as { port: number }).port))) };
}
if (import.meta.main) await fakeAi().start(3199);
