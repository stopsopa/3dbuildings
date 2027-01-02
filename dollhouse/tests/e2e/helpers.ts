/*
 * Shared steps of e2e tests. Elements are found only by data-testid.
 */
import type { Locator, Page, TestInfo } from "@playwright/test";
import { expect, test as base } from "@playwright/test";

/** every test fails on an uncaught error or an error in the console, and on a request leaving the example app */
export const test = base.extend<{ watchPage: void }>({
  watchPage: [
    async ({ page, baseURL }, use) => {
      const troubles: string[] = [];
      page.on("pageerror", (error) => troubles.push(`uncaught: ${error.message}`));
      page.on("console", (message) => {
        // the browser reports refused requests by itself, tests which provoke one check the answer
        if (message.type() === "error" && !message.text().startsWith("Failed to load resource")) {
          troubles.push(`console: ${message.text()}`);
        }
      });
      page.on("request", (request) => {
        const url = request.url();
        // the plain example has a server of its own on this machine
        if (!url.startsWith(`${baseURL}/`) && !/^(?:(?:data|blob|about):|http:\/\/127\.0\.0\.1:)/.test(url)) {
          troubles.push(`request to the outside: ${url}`);
        }
      });
      await use();
      expect(troubles).toEqual([]);
    },
    { auto: true },
  ],
});

/** a house is on the screen: its picture is gone and the canvas is not one flat colour */
export async function expectHouse(page: Page): Promise<Locator> {
  const canvas = page.getByTestId("viewer-canvas");
  await expect(canvas).toHaveAttribute("aria-label", /3D view/);
  await expect(page.locator(".dh-poster")).toHaveCount(0);
  const colours = await canvas.evaluate(async (element: HTMLCanvasElement) => {
    // the drawing buffer is readable only in the frame it was drawn in
    element.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    element.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft" }));
    await new Promise(requestAnimationFrame);
    const copy = document.createElement("canvas");
    copy.width = element.width;
    copy.height = element.height;
    const context = copy.getContext("2d") as CanvasRenderingContext2D;
    context.drawImage(element, 0, 0);
    const { data } = context.getImageData(0, 0, copy.width, copy.height);
    const seen = new Set<number>();
    for (let index = 0; index < data.length; index += 4) {
      seen.add(((data[index] as number) << 16) | ((data[index + 1] as number) << 8) | (data[index + 2] as number));
    }
    return seen.size;
  });
  expect(colours).toBeGreaterThan(2);
  return canvas;
}

/**
 * Compares with an approved picture, made only in the e2e container ("xx e2e:shots:update").
 * Outside of the container pixels differ slightly, so the picture is only attached to the report.
 */
export async function expectPicture(target: Locator, name: string, info: TestInfo): Promise<void> {
  const compared = process.env["DOLLHOUSE_E2E_CONTAINER"] === "1";
  if (compared) {
    await expect(target).toHaveScreenshot(name, { maxDiffPixelRatio: 0.002 });
    return;
  }
  info.annotations.push({ type: "picture not compared", description: name });
  await info.attach(name, { body: await target.screenshot(), contentType: "image/png" });
}
