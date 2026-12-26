import { test, expect } from "@playwright/test";

test("the workspace reflows without global horizontal overflow across viewport classes", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Your finances,/ })).toBeVisible();

  const widths = [320, 360, 390, 430, 560, 640, 768, 850, 1024, 1365, 1920, 2560];
  const failures = [];

  for (const width of widths) {
    await page.setViewportSize({ width, height: Math.max(640, Math.round(width * 0.72)) });
    await page.waitForTimeout(40);
    const metrics = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth
    }));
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

test("the saved extra-large setting reaches a 200 percent root text scale", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("spantial.readability-size.v1", "xlarge");
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Your finances,/ })).toBeVisible();

  const rootSize = await page.evaluate(() => Number.parseFloat(getComputedStyle(document.documentElement).fontSize));
  expect(rootSize).toBeGreaterThanOrEqual(30);
});
