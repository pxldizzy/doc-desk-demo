// Makes the four pictures and the video of the README from the site on this computer, as a guest sees it.
//   npm run build && npm run demo:record        (or -- shots, or -- video)
// Nothing is sent to the AI: a guest gets recorded answers. The guest made here is removed at the end.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, statSync } from "node:fs";
import { chromium, type Locator, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import { dbConfig, isLocal } from "./db-connection.ts";

const SITE = "http://127.0.0.1:3200";
const SIZE = { width: 1280, height: 800 };
const BAR = 96; // the strip with the caption, below the page
const MAX_SECONDS = 90;
const only = process.argv[2];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
if (!isLocal(process.env.SUPABASE_DB_URL!) || !isLocal(process.env.NEXT_PUBLIC_SUPABASE_URL!)) throw new Error("Only with the local database");

const env: NodeJS.ProcessEnv = { ...process.env, GEMINI_API_KEY: "" };
delete env.DOCDESK_TEST;
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", "3200", "-H", "127.0.0.1"], { env, stdio: ["ignore", "ignore", "inherit"] });
const browser = await chromium.launch({ channel: "chrome" });
const guests: string[] = [];
const settled = async (page: Page) => {
  await page.waitForLoadState("networkidle");
  await page.waitForFunction(() => !document.querySelector("div[hidden][id^='S:'], [role=status][aria-label^=Loading]"));
};
/** A guest of its own, only on this computer, so that filming does not use up the daily number of new guests. */
async function bringGuest(page: Page) {
  const login = { email: `guest-${randomUUID()}@docdesk.test`, password: randomBytes(24).toString("base64url") };
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
  const made = await admin.auth.admin.createUser({ ...login, email_confirm: true, app_metadata: { guest: true } });
  if (made.error) throw new Error(`createUser: ${made.error.code}`);
  guests.push(login.email);
  const opened = await admin.rpc("open_guest", { p_user: made.data.user.id });
  if (opened.error) throw new Error(`open_guest: ${opened.error.code}`);
  await page.context().addCookies([{ name: "docdesk-guest", value: encodeURIComponent(JSON.stringify(login)), url: SITE }]);
}
const sample = (page: Page, title: string) => page.getByTestId("demo-sample").filter({ hasText: title }).getByRole("button");

async function shots() {
  mkdirSync("docs", { recursive: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const take = async (name: string) => { await settled(page); await page.mouse.move(0, 0); await page.screenshot({ path: `docs/${name}.png` }); };
  await bringGuest(page);
  await page.goto(`${SITE}/login`);
  await page.getByRole("button", { name: "Open the demo" }).click();
  await page.waitForURL(/\/overview/);
  await take("overview");
  await page.goto(`${SITE}/queue?tab=all`);
  await take("queue");
  await page.goto(`${SITE}/overview`);
  await sample(page, "New bank account").click();
  await page.waitForURL(/\/documents\//);
  await page.locator("canvas").waitFor();
  await take("review");
  await page.goto(`${SITE}/quality`);
  await take("quality");
  await page.close();
}

type Frame = { at: number; data: string };
type Caption = { at: number; text: string };
async function video() {
  const page = await browser.newPage({ viewport: SIZE });
  // A visible pointer: a recording of a page does not have one.
  await page.addInitScript(() => {
    const put = () => {
      if (document.getElementById("demo-pointer")) return;
      const p = document.createElement("div");
      p.id = "demo-pointer";
      p.style.cssText = "position:fixed;left:0;top:0;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;background:rgb(52 71 200 / .35);border:2px solid rgb(52 71 200);z-index:2147483647;pointer-events:none;transition:scale .12s";
      const [x, y] = JSON.parse(sessionStorage.getItem("demo-pointer") ?? "[640,400]") as [number, number];
      p.style.translate = `${x}px ${y}px`;
      document.documentElement.append(p);
    };
    new MutationObserver(put).observe(document, { childList: true, subtree: true });
    const on = (type: string, f: (e: MouseEvent, p: HTMLElement) => void) => addEventListener(type, (e) => { const p = document.getElementById("demo-pointer"); if (p) f(e as MouseEvent, p); }, true);
    on("mousemove", (e, p) => { p.style.translate = `${e.clientX}px ${e.clientY}px`; sessionStorage.setItem("demo-pointer", JSON.stringify([e.clientX, e.clientY])); });
    on("mousedown", (_, p) => { p.style.scale = ".6"; });
    on("mouseup", (_, p) => { p.style.scale = "1"; });
  });
  const frames: Frame[] = [];
  const captions: Caption[] = [];
  const cdp = await page.context().newCDPSession(page);
  cdp.on("Page.screencastFrame", (f) => { frames.push({ at: Date.now(), data: f.data }); void cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }); });
  const say = async (text: string, seconds: number) => { captions.push({ at: Date.now(), text }); await sleep(seconds * 1000); };
  const point = async (l: Locator) => {
    await l.scrollIntoViewIfNeeded();
    const b = (await l.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 25 });
    await sleep(350);
  };
  const click = async (l: Locator) => { await point(l); await page.mouse.down(); await sleep(120); await page.mouse.up(); };
  const scroll = async (by: number) => { for (let i = 0; i < 20; i++) { await page.mouse.wheel(0, by / 20); await sleep(30); } };

  await bringGuest(page);
  await page.goto(`${SITE}/login`);
  await settled(page);
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: SIZE.width, maxHeight: SIZE.height });
  await say("Doc Desk reads supplier invoices and stops the ones that need a person. The company and all documents are fictional.", 6);
  captions.push({ at: Date.now(), text: "Anyone can open the demo without an account." });
  await click(page.getByRole("button", { name: "Open the demo" }));
  await page.waitForURL(/\/overview/);
  await settled(page);
  await sleep(2000);
  await say("Overview starts with the work: which invoices wait for a decision, and why.", 6);
  await scroll(520);
  await say("Below: how many went through without a person, and what stops the rest. This is sample data.", 6);
  await scroll(-900);
  captions.push({ at: Date.now(), text: "Try one: a known supplier whose bank account has changed." });
  await click(sample(page, "New bank account"));
  await page.waitForURL(/\/documents\//);
  await page.locator("canvas").waitFor();
  await settled(page);
  await sleep(2500);
  await say("The AI only reads. Code runs 11 checks and compares the account with the ones known before.", 7);
  await say("In the demo the AI response is a recorded one from Gemini. The checks run live.", 6);
  captions.push({ at: Date.now(), text: "A new bank account cannot be approved with one click." });
  await click(page.getByRole("button", { name: "Approve" }));
  const dialog = page.getByRole("dialog", { name: "The bank account is new" });
  await dialog.waitFor();
  await sleep(3500);
  await click(dialog.getByLabel("I confirmed this account with the supplier"));
  await sleep(600);
  await click(dialog.getByRole("button", { name: "Approve" }));
  await page.waitForURL(/\/queue/);
  await settled(page);
  await say("Approved, and written to the history. The decision can still be taken back.", 5);
  captions.push({ at: Date.now(), text: "Quality shows how well it works on invoices the AI request was not tuned on." });
  await click(page.getByRole("link", { name: "Quality" }));
  await page.waitForURL(/\/quality/);
  await settled(page);
  await sleep(5000);
  await say("20 synthetic invoices, no missed errors. Real invoices can be harder.", 6);
  await scroll(1400);
  await say("An earlier test did miss one error. It is shown too, with what was changed after it.", 7);
  await say("Next.js, Supabase and Gemini on free plans.", 5);
  await cdp.send("Page.stopScreencast");
  const end = Date.now();
  await page.close();
  const start = captions[0]!.at;
  if ((end - start) / 1000 > MAX_SECONDS) throw new Error(`The video is ${Math.round((end - start) / 1000)}s long, the limit is ${MAX_SECONDS}s`);

  // Chrome itself joins the frames and the captions into an MP4, in real time.
  const studio = await browser.newPage();
  await studio.route("http://studio.test/**", (r) => {
    const n = /frame\/(\d+)/.exec(r.request().url())?.[1];
    return n === undefined ? r.fulfill({ contentType: "text/html", body: "<canvas></canvas>" }) : r.fulfill({ contentType: "image/jpeg", body: Buffer.from(frames[Number(n)]!.data, "base64") });
  });
  await studio.goto("http://studio.test/");
  const [download] = await Promise.all([studio.waitForEvent("download", { timeout: 150_000 }), studio.evaluate(async ({ times, says, length, size, bar }) => {
    const canvas = document.querySelector("canvas")!;
    canvas.width = size.width; canvas.height = size.height + bar;
    const c = canvas.getContext("2d")!;
    const load = async (i: number) => createImageBitmap(await (await fetch(`/frame/${i}`)).blob());
    const first = await load(0);
    const type = "video/mp4;codecs=avc1.640028";
    if (!MediaRecorder.isTypeSupported(type)) throw new Error("This Chrome cannot write MP4");
    const recorder = new MediaRecorder(canvas.captureStream(25), { mimeType: type, videoBitsPerSecond: 900_000 });
    const parts: Blob[] = [];
    recorder.ondataavailable = (e) => parts.push(e.data);
    const words = (text: string) => {
      c.fillStyle = "#14183a"; c.fillRect(0, size.height, size.width, bar);
      c.fillStyle = "#fff"; c.font = "600 26px 'Segoe UI', sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
      const lines = [""];
      for (const w of text.split(" ")) { const next = `${lines.at(-1)} ${w}`.trim(); if (c.measureText(next).width > size.width - 80) lines.push(w); else lines[lines.length - 1] = next; }
      lines.forEach((l, i) => c.fillText(l, size.width / 2, size.height + bar / 2 + (i - (lines.length - 1) / 2) * 34));
    };
    let shown = 0, wanted = 0, picture = first, busy = false;
    c.drawImage(first, 0, 0, size.width, size.height); words(says[0]!.text);
    recorder.start(1000);
    const began = performance.now();
    await new Promise<void>((done) => {
      const timer = setInterval(() => {
        const t = performance.now() - began;
        while (wanted + 1 < times.length && times[wanted + 1]! <= t) wanted++;
        if (wanted !== shown && !busy) { busy = true; const n = wanted; void load(n).then((p) => { picture = p; shown = n; busy = false; }); }
        c.drawImage(picture, 0, 0, size.width, size.height);
        words(says.findLast((s) => s.at <= t)!.text);
        if (t >= length) { clearInterval(timer); done(); }
      }, 40);
    });
    await new Promise<void>((done) => { recorder.onstop = () => done(); recorder.stop(); });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(parts, { type: "video/mp4" })); a.download = "demo.mp4"; a.click();
  }, { times: frames.map((f) => f.at - start), says: captions.map((s) => ({ at: s.at - start, text: s.text })), length: end - start, size: SIZE, bar: BAR })]);
  mkdirSync("docs", { recursive: true });
  const size = statSync((await download.path())!).size;
  // The player in the README takes files up to 10 MB.
  if (size > 9_500_000) throw new Error(`The video is ${(size / 1e6).toFixed(1)} MB, the README takes up to 10 MB`);
  await download.saveAs("docs/demo.mp4");
  writeFileSync("docs/demo-captions.txt", `${captions.map((s) => { const t = Math.round((s.at - start) / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}  ${s.text}`; }).join("\n")}\n`);
  console.log(`Video: ${((end - start) / 1000).toFixed(1)}s, ${frames.length} frames`);
}

try {
  for (let i = 0; ; i++) { if (await fetch(`${SITE}/login`).then((r) => r.ok, () => false)) break; if (i > 60) throw new Error("The site did not start"); await sleep(500); }
  if (only !== "video") await shots();
  if (only !== "shots") await video();
} finally {
  await browser.close();
  server.kill();
  const db = new pg.Client(dbConfig(process.env.SUPABASE_DB_URL!));
  await db.connect();
  const ids = (await db.query("select id from auth.users where email = any($1)", [guests])).rows.map((r) => r.id);
  await db.query("delete from public.documents where guest_id = any($1)", [ids]);
  await db.query("delete from auth.users where id = any($1)", [ids]);
  await db.end();
}
