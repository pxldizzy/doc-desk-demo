import { expect, test } from "@playwright/test";
import { settled } from "./helpers";

test("words are clearly apart at every size", async ({ page }) => {
  for (const path of ["/overview", "/overview?days=90", "/queue?tab=all", "/upload"]) {
    await page.goto(path);
    await settled(page);
    const { tight, gaps } = await page.evaluate(() => {
      const all = [...document.querySelectorAll<HTMLElement>("body *")].filter((e) => e.getClientRects().length && [...e.childNodes].some((n) => n.nodeType === 3 && /\S \S/.test(n.textContent!)));
      const gaps = all.map((e) => {
        const node = [...e.childNodes].find((n) => n.nodeType === 3 && /\S \S/.test(n.textContent!))!;
        const at = node.textContent!.search(/\S \S/) + 1;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + 1);
        return { text: node.textContent!, em: range.getBoundingClientRect().width / parseFloat(getComputedStyle(e).fontSize) };
      });
      return { tight: all.filter((e) => parseFloat(getComputedStyle(e).letterSpacing) < 0).map((e) => e.textContent), gaps };
    });
    expect(tight, path).toEqual([]);
    expect(gaps.length, path).toBeGreaterThan(path === "/upload" ? 5 : 10);
    // A space at a line break has no width of its own.
    expect(gaps.filter((g) => g.em > 0 && g.em < 0.25), path).toEqual([]);
  }
});

test("rows, last column and the tab line end at the same edge", async ({ page }) => {
  for (const path of ["/overview", "/queue", "/queue?tab=all"]) {
    await page.goto(path);
    await settled(page);
    const { edges, line, body } = await page.evaluate(() => {
      const box = (e: Element) => { const r = e.getBoundingClientRect(); return [r.left, r.right]; };
      const shown = (e: Element) => e.getClientRects().length > 0;
      const edges = [...document.querySelectorAll("main table[data-slot=table] tr")].filter(shown).map((tr) => {
        const range = document.createRange();
        range.selectNodeContents(tr.lastElementChild!);
        return Math.abs(range.getBoundingClientRect().right - tr.getBoundingClientRect().right);
      });
      const nav = document.querySelector("nav[aria-label='Queue tabs']");
      const body = [...document.querySelectorAll("main table[data-slot=table], main ul[aria-label$=documents]")].find(shown)!;
      return { edges, line: nav && box(nav), body: box(body) };
    });
    if (page.viewportSize()!.width > 768) expect(edges.length, path).toBeGreaterThan(5);
    expect(edges.filter((d) => d > 1), path).toEqual([]);
    if (path.startsWith("/queue")) for (const i of [0, 1]) expect(Math.abs(line![i]! - body[i]!), path).toBeLessThanOrEqual(1);
  }
});
