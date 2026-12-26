import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, type Page } from "@playwright/test";

// axe-core already comes with the lint rules; it is not a dependency of the site.
const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
type Found = { id: string; nodes: { target: unknown[]; failureSummary?: string }[] };
type Axe = { run: (context: unknown, options: unknown) => Promise<{ violations: Found[]; passes: Found[] }> };

/** WCAG 2.2 A and AA, contrast included. */
export async function check(page: Page, name: string) {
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
