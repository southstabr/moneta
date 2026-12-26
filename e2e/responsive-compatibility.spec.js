import { test, expect } from "@playwright/test";

test("the workspace reflows without global horizontal overflow across viewport classes", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Your finances,/ })).toBeVisible();

  const widths = [320, 360, 390, 430, 560, 640, 768, 850, 1024, 1365, 1920, 2560];
  const failures = [];

  for (const width of widths) {
    await page.setViewportSize({ width, height: Math.max(640, Math.round(width * 0.72)) });
    await page.waitForTimeout(40);
    const metrics = await page.evaluate(() => {
      const viewport = document.documentElement.clientWidth;
      const offenders = [...document.querySelectorAll("body *")].map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          tag: element.tagName,
          id: element.id,
          className: typeof element.className === "string" ? element.className : "",
          left: Math.round(rect.left),
          right: Math.round(rect.right),
          width: Math.round(rect.width),
          text: (element.textContent || "").trim().slice(0, 48)
        };
      }).filter((element) => element.left < -1 || element.right > viewport + 1)
        .sort((a, b) => b.right - a.right).slice(0, 8);
      return {
        viewport,
        document: document.documentElement.scrollWidth,
        body: document.body.scrollWidth,
        offenders
      };
    });
    if (metrics.document > metrics.viewport + 1 || metrics.body > metrics.viewport + 1) {
      failures.push({ width, ...metrics });
    }
  }

  expect(failures, "horizontal overflow at one or more viewport widths").toEqual([]);
});

test("browser zoom-equivalent viewport widths remain usable from 80 to 200 percent", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Your finances,/ })).toBeVisible();

  const zoomLevels = [80, 90, 100, 110, 125, 150, 175, 200];
  const failures = [];

  for (const zoom of zoomLevels) {
    const width = Math.floor(1365 * 100 / zoom);
    const height = Math.floor(900 * 100 / zoom);
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(40);

    const metrics = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth
    }));
    if (metrics.document > metrics.viewport + 1 || metrics.body > metrics.viewport + 1) {
      failures.push({ zoom, width, ...metrics });
    }
  }

  expect(failures, "zoom-equivalent viewport widths caused horizontal overflow").toEqual([]);
});

test("text size can be enlarged to 200 percent and the choice persists", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Your finances,/ })).toBeVisible();
  await expect(page.locator("#text-size-up")).toBeVisible();

  await page.locator("#text-size-up").click();
  await page.locator("#text-size-up").click();
  await expect(page.locator("html")).toHaveAttribute("data-text-size", "xlarge");
  await expect(page.locator("[data-text-size-label]")).toHaveText("200%");

  const sizing = await page.evaluate(() => ({
    rootSize: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
    textSize: document.documentElement.dataset.textSize,
    scale: getComputedStyle(document.documentElement).fontSize
  }));
  expect(sizing.textSize).toBe("xlarge");
  expect(sizing.rootSize, JSON.stringify(sizing)).toBeGreaterThanOrEqual(30);

  const overflow = await page.evaluate(() => {
    const viewport = document.documentElement.clientWidth;
    const offenders = [...document.querySelectorAll("body *")].map((element) => {
      const rect = element.getBoundingClientRect();
      return {
        tag: element.tagName,
        id: element.id,
        className: typeof element.className === "string" ? element.className : "",
        left: Math.round(rect.left),
        right: Math.round(rect.right),
        width: Math.round(rect.width),
        text: (element.textContent || "").trim().slice(0, 64)
      };
    }).filter((element) => element.left < -1 || element.right > viewport + 1)
      .sort((a, b) => b.right - a.right).slice(0, 12);
    return {
      viewport,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
      offenders
    };
  });
  expect(overflow.document, JSON.stringify(overflow)).toBeLessThanOrEqual(overflow.viewport + 1);
  expect(overflow.body).toBeLessThanOrEqual(overflow.viewport + 1);

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-text-size", "xlarge");
  await expect(page.locator("[data-text-size-label]")).toHaveText("200%");
});
