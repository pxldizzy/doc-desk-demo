import { expect, type Page } from "@playwright/test";

/** Nothing sticks out sideways, and no text is cut off unless it is meant to be. */
export async function expectNoOverflow(page: Page) {
  const bad = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const out: string[] = [];
    if (document.documentElement.scrollWidth > width) out.push(`page is ${document.documentElement.scrollWidth}px wide`);
    for (const el of document.querySelectorAll<HTMLElement>("main *")) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || el.closest(".overflow-x-auto, .overflow-auto, .sr-only, svg")) continue;
      if (r.right > width + 1 || r.left < -1) out.push(`${el.tagName} "${el.textContent?.slice(0, 30)}"`);
    }
    return out;
  });
  expect(bad).toEqual([]);
}
/** The server sends finished blocks hidden and then swaps them in for the placeholders. Waits for the swap. */
export async function settled(page: Page) {
  await expect(page.getByRole("status", { name: /^Loading/ })).toHaveCount(0);
  await expect(page.locator("div[hidden][id^='S:']")).toHaveCount(0);
}
export const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/shots/${name}.png`, fullPage: true });
export const simulate = (page: Page, value: string) =>
  page.context().addCookies([{ name: "docdesk-test", value, url: "http://127.0.0.1:3100" }]);
