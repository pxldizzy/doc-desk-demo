import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { DEMO, demoPath } from "@/lib/demo";
import { Extraction } from "@/lib/invoice/schema";
import { readAnswer } from "./gemini";

/** Fictional files that come with the site. Anything outside these folders is not opened. */
const ALLOWED = /^(?:test-invoices|benchmark\/(?:tuning|final|second))\/[a-z0-9-]+\.(?:pdf|jpg)$/;
const at = (...parts: string[]) => join(/* turbopackIgnore: true */ process.cwd(), ...parts);

export async function sharedFile(path: string): Promise<Uint8Array> {
  if (!ALLOWED.test(path)) throw new Error("this is not a shared file");
  return new Uint8Array(await readFile(at(path)));
}
/** The answer the real Gemini gave for a demo invoice. A guest never makes a request to the AI. */
export async function recordedAnswer(path: string | null): Promise<Extraction | null> {
  const demo = DEMO.find((d) => demoPath(d.file) === path);
  if (!demo) return null;
  const { text } = readAnswer(JSON.parse(await readFile(at("tests/fixtures/ai", `${demo.name}.json`), "utf8")));
  return Extraction.parse(JSON.parse(text ?? ""));
}
