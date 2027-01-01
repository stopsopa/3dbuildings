/*
 * The walking skeleton in a real browser: what node cannot prove, that is real drawing, real gestures, and popovers.
 */
import { expect } from "@playwright/test";

import { expectHouse, expectPicture, test } from "./helpers.ts";

test("canary: one fixed scene", async ({ page }, info) => {
  await page.goto("/viewer?project=example-cottage");
  const canvas = await expectHouse(page);
  await expectPicture(canvas, "canary.png", info);
});

test("viewer: drag turns, wheel zooms, resizing keeps it filled", async ({ page }) => {
  await page.goto("/viewer?project=example-family-house");
  const canvas = await expectHouse(page);
  const before = await canvas.screenshot();
  const box = await canvas.boundingBox();
  if (!box) {
    throw new Error("canvas has no size");
  }
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.down();
  await page.mouse.move(middle.x + 150, middle.y + 30, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await canvas.screenshot()).equals(before)).toBe(false);
  const turned = await canvas.screenshot();
  await page.mouse.wheel(0, -400);
  await expect.poll(async () => (await canvas.screenshot()).equals(turned)).toBe(false);

  await page.getByTestId("viewer-frame").evaluate((frame) => {
    frame.style.width = "390px";
  });
  await expect.poll(() => canvas.evaluate((element: HTMLCanvasElement) => element.width)).toBe(390);
});

test("full loop: copy an example, edit, view, tune, switch, delete", async ({ page }) => {
  const key = "loop-house";
  await page.goto("/");
  await page.getByTestId("project-duplicate:example-cottage").click();
  await page.getByTestId("project-name").fill("Loop house");
  await expect(page.getByTestId("project-key")).toHaveValue(key);
  await page.getByTestId("project-form-submit").click();
  await expect(page).toHaveURL(`/editor?project=${key}`);

  // editor: real ace, a change is shown and saved
  await expectHouse(page);
  const json = page.getByTestId("editor-json");
  await expect(json.locator(".ace_text-layer")).toContainText('"rooms"');
  await expect(json.locator(".ace_line").first()).toBeInViewport();
  await json.evaluate((element: HTMLElement & { value: string }) => {
    const design = JSON.parse(element.value);
    design.rooms = design.rooms.slice(1);
    element.value = JSON.stringify(design, null, 2);
  });
  await json.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" ");
  await expect(page.getByTestId("editor-status")).toHaveAttribute("data-state", "waiting");

  // leaving at once must not lose it
  await page.getByTestId("tab-viewer").click();
  await expect(page).toHaveURL(`/viewer?project=${key}`);
  await expectHouse(page);
  await expect(page.getByTestId("viewer-canvas")).toHaveAttribute("aria-label", /2 rooms/);

  await page.goBack();
  await expect(page).toHaveURL(`/editor?project=${key}`);
  await expectHouse(page);

  // tuner by its shortcut
  await page.keyboard.press("Alt+2");
  await expect(page).toHaveURL(`/tuner?project=${key}`);
  const canvas = await expectHouse(page);
  await canvas.focus();
  await page.keyboard.press("ArrowRight");
  await page.getByTestId("tuner-use-view").click();
  await expect(page.getByTestId("tuner-azimuth")).toHaveValue("160");
  await expect(page.getByTestId("tuner-status")).toHaveAttribute("data-state", "saved");
  await page.reload();
  await expect(page.getByTestId("tuner-azimuth")).toHaveValue("160");

  // another house, the same tool
  await page.getByTestId("project-switch").click();
  await page.getByTestId("project-switch").fill("semi");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/tuner?project=example-semi-detached");

  // deleting needs both answers and the key
  await page.getByTestId("link-projects").click();
  await page.getByTestId(`project-delete:${key}`).click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("popconfirm")).toHaveCount(0);
  await page.getByTestId(`project-delete:${key}`).click();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("delete-confirm")).toBeDisabled();
  await page.getByTestId("delete-key").fill(key);
  await page.getByTestId("delete-confirm").click();
  await expect(page.getByTestId(`project:${key}`)).toHaveCount(0);
});

test("tooltip and shortcut are shown on hover", async ({ page }) => {
  await page.goto("/editor?project=example-cottage");
  await expectHouse(page);
  const save = page.getByTestId("editor-save");
  await save.hover();
  await expect(page.locator(".dh-tip:popover-open")).toContainText("Sends the last change");
  await expect(page.locator(".keybinding-tip:popover-open")).toHaveText(/S$/);
});

test("editor without a project shows the list", async ({ page }) => {
  await page.goto("/editor");
  await page.getByTestId("project-open:example-empty-plot").click();
  await expect(page).toHaveURL("/editor?project=example-empty-plot");
  await expect(page.getByTestId("editor-title")).toHaveText("Empty plot");
});

test("tour-02: things to try tick themselves", async ({ page }) => {
  await page.goto("/tour/02");
  const canvas = await expectHouse(page);
  await canvas.focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByTestId("try-turn")).toHaveClass("done");
  await page.keyboard.press("+");
  await expect(page.getByTestId("try-zoom")).toHaveClass("done");
  await page.getByTestId("viewer-frame").evaluate((frame) => {
    frame.style.height = "300px";
  });
  await expect(page.getByTestId("try-resize")).toHaveClass("done");
});

/** not compared with anything: pictures of whole pages in the report, for looking */
for (const [name, url] of [
  ["projects", "/"],
  ["editor", "/editor?project=example-family-house"],
  ["tuner", "/tuner?project=example-family-house"],
  ["viewer", "/viewer?project=example-semi-detached"],
  ["tour-02", "/tour/02"],
] as const) {
  test(`page for looking: ${name}`, async ({ page }, info) => {
    await page.goto(url);
    if (name === "projects") {
      const pictures = page.locator(".dh-picture");
      await expect(page.getByTestId("project:example-cottage")).toBeVisible();
      const loaded = (list: Element[]) => list.every((picture) => (picture as HTMLImageElement).naturalWidth > 0);
      await expect.poll(() => pictures.evaluateAll(loaded)).toBe(true);
    } else {
      await expectHouse(page);
    }
    const path = info.outputPath(`${name}.png`);
    await page.screenshot({ path });
    await info.attach(name, { path, contentType: "image/png" });
  });
}
