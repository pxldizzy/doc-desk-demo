import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, test, type Page } from "@playwright/test";
import { settled, shot, simulate } from "./helpers";

// axe-core already comes with the lint rules; it is not a dependency of the site.
const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
type Found = { id: string; nodes: { target: unknown[]; failureSummary?: string }[] };
type Axe = { run: (context: unknown, options: unknown) => Promise<{ violations: Found[]; passes: Found[] }> };

/** WCAG 2.2 A and AA, contrast included. */
async function check(page: Page, name: string) {
  await page.evaluate(AXE);
  const { violations, contrastChecked } = await page.evaluate(async () => {
    const r = await (window as unknown as { axe: Axe }).axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] });
    return {
      violations: r.violations.flatMap((v) => v.nodes.map((n) => ({ rule: v.id, target: n.target.join(" "), why: n.failureSummary ?? "", chart: Boolean(document.querySelector(String(n.target[0]))?.closest("[data-testid=per-day-chart]")) }))),
      contrastChecked: r.passes.find((p) => p.id === "color-contrast")?.nodes.length ?? 0,
    };
  });
  expect(contrastChecked, name).toBeGreaterThan(3);
  // Day columns are narrow on phones. WCAG allows that because "Show as table" has a full-size link for each day.
  expect(violations.filter((v) => !(v.rule === "target-size" && v.chart)), name).toEqual([]);
}

test("accessibility and contrast on every screen", async ({ page }) => {
  for (const path of ["/overview", "/overview?days=7", "/overview?days=90", "/queue", "/queue?tab=all&days=90&decided=1&sort=time", "/queue?tab=all&q=zzz", "/documents/not-an-id"]) {
    await page.goto(path);
    await settled(page);
    await check(page, path);
  }
  await page.goto("/overview");
  await settled(page);
  await page.getByText("Show as table").click();
  const heights = await page.locator("details tbody a").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).filter((r) => r.height < 24 || r.width < 24).length);
  expect(heights).toBe(0);
  await check(page, "table open");
  await page.getByRole("link", { name: "Review this invoice" }).click();
  await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
  await settled(page);
  await check(page, "document");
  await simulate(page, "error:all");
  await page.goto("/overview");
  await expect(page.getByRole("button", { name: "Retry" }).first()).toBeVisible();
  await check(page, "errors");
});

test("login: accessibility, contrast and look", async ({ browser }, info) => {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] }, viewport: info.project.use.viewport, baseURL: info.project.use.baseURL });
  const page = await context.newPage();
  await page.goto("/login");
  await check(page, "login");
  await shot(page, `login-${info.project.name}`);
  await context.close();
});

test("only buttons move, briefly, and not at all with reduced motion", async ({ page }) => {
  const moving = () => page.evaluate(() => [...document.querySelectorAll("body *")].flatMap((e) => {
    const s = getComputedStyle(e);
    const longest = Math.max(...s.transitionDuration.split(",").map(parseFloat));
    const animated = s.animationName !== "none";
    return longest > 0 || animated ? [{ button: e.matches("button, a[class*='group/button']"), longest, animated }] : [];
  }));
  for (const path of ["/overview", "/queue?tab=all"]) {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(path);
    await settled(page);
    const normal = await moving();
    expect(normal.length).toBeGreaterThan(0);
    expect(normal.filter((m) => !m.button || m.animated || m.longest > 0.2)).toEqual([]);
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await moving()).toEqual([]);
  }
});
