// Draws the invoices for the measurement of time and locks them with their right answers. Refuses to draw them again.
//   npm run timing:draw
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { draw } from "./benchmark-draw.ts";
import type { Drawing } from "./benchmark-set.ts";
import { TIMED } from "./timing-set.ts";

const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
if (existsSync("benchmark/timing-lock.json")) throw new Error("These invoices are locked.");
mkdirSync("benchmark/timing", { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({ viewport: { width: 860, height: 1000 }, deviceScaleFactor: 1.5 });
  for (const d of TIMED) await draw(page, d as unknown as Drawing, `benchmark/timing/${d.file}`);
} finally { await browser.close(); }
const truth = `${JSON.stringify(TIMED.map(({ position, file, kind, expected_reason, truth }) => ({ position, file, kind, expected_reason, truth })), null, 1)}\n`;
writeFileSync("benchmark/timing-truth.json", truth);
writeFileSync("benchmark/timing-lock.json", `${JSON.stringify({ truth: sha(truth), files: Object.fromEntries(TIMED.map((d) => [d.file, sha(readFileSync(`benchmark/timing/${d.file}`))])) }, null, 1)}\n`);
console.log(`Drawn and locked: ${TIMED.length}`);
