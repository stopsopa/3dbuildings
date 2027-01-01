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
  await expect.poll(() => canvas.evaluate((element: HTMLCanvasElement) => element.width)).toBe(388);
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
  await page.getByTestId("view-raw").click();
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
  const code = page.getByTestId("embed-code").locator(".ace_text-layer");
  await expect(code).toContainText('data-load="viewer"></script>');
  await expect(code).toContainText("<dollhouse-viewer");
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

test("tour-05: two rooms drawn with a real mouse, everything to try ticks", async ({ page }, info) => {
  await page.goto("/tour/05");
  const plan = page.getByTestId("plan");
  await expect(plan).toBeVisible();
  const box = await plan.boundingBox();
  if (!box) {
    throw new Error("plan has no size");
  }
  // positions as shares of the plan: an empty one always shows the same area
  const drag = async (from: [number, number], to: [number, number]) => {
    await page.mouse.move(box.x + from[0] * box.width, box.y + from[1] * box.height);
    await page.mouse.down();
    await page.mouse.move(box.x + to[0] * box.width, box.y + to[1] * box.height, { steps: 6 });
    await page.mouse.up();
  };
  const done = (name: string) => expect(page.getByTestId(`try-${name}`)).toHaveClass("done");
  const rooms = page.getByTestId("rooms").locator("li");

  await expect(page.getByTestId("tool-finish")).toBeHidden();
  await page.getByTestId("tool-rectangle").click();
  await drag([0.2, 0.3], [0.5, 0.6]);
  await expect(rooms).toHaveCount(1);
  await page.keyboard.press("Shift+R");
  await drag([0.5, 0.3], [0.8, 0.6]);
  await expect(rooms).toHaveCount(2);
  await done("draw");
  await expect(page.getByTestId("viewer-canvas")).toHaveAttribute("aria-label", /2 rooms/);

  await drag([0.5, 0.6], [0.65, 0.75]);
  await done("move");
  // brought back only roughly, it finds its old place by itself
  await drag([0.65, 0.75], [0.51, 0.61]);
  await expect(page.getByTestId("rooms").locator("li")).toHaveCount(2);
  await done("back");
  await expect(page.getByTestId("snap-hint")).toContainText("to switch snapping off");
  await page.keyboard.down("Alt");
  await expect(page.getByTestId("snap-hint")).toHaveText("Snapping is off");
  await drag([0.5, 0.6], [0.51, 0.61]);
  await page.keyboard.up("Alt");
  await expect(page.getByTestId("snap-hint")).toContainText("to switch snapping off");
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");
  await done("undo");

  await page.mouse.click(box.x + 0.2 * box.width, box.y + 0.45 * box.height);
  await page.getByTestId("wall-kind").selectOption("low");
  await page.mouse.click(box.x + 0.8 * box.width, box.y + 0.45 * box.height);
  await page.getByTestId("wall-kind").selectOption("none");
  await done("kinds");

  await page.getByTestId("level-add").click();
  await page.keyboard.press("Shift+R");
  await drag([0.2, 0.3], [0.5, 0.6]);
  await done("floor");
  await expect(page.getByTestId("house-caption")).toHaveText("First floor – Room 3");
  await page.screenshot({ path: info.outputPath("two-floors.png") });
  await page.getByTestId("levels").locator("li").last().click();
  await expect(page.getByTestId("house-caption")).toHaveText("Ground floor");

  await page.getByTestId("tool-rectangle").click();
  await page.keyboard.down("Alt");
  await drag([0.2, 0.8], [0.216, 0.95]);
  await page.keyboard.up("Alt");
  await done("problem");
  await expect(page.getByTestId("editor-problems")).toHaveText("1 problem");

  // its tooltip stands on the left, the next field stays visible
  await page.getByTestId("room-height").hover();
  const tip = await page.locator(".dh-tip:popover-open").boundingBox();
  const hovered = await page.getByTestId("room-height").boundingBox();
  expect((tip?.x ?? 0) + (tip?.width ?? 0)).toBeLessThanOrEqual(hovered?.x ?? 0);

  // number fields are changed by dragging
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  const thickness = page.getByTestId("house-exterior");
  const field = await thickness.boundingBox();
  if (!field) {
    throw new Error("field has no size");
  }
  await page.mouse.move(field.x + 30, field.y + field.height / 2);
  await page.mouse.down();
  await page.mouse.move(field.x + 90, field.y + field.height / 2, { steps: 12 });
  await page.mouse.up();
  // 60 pixels, 5 for each centimetre, a few are used up before the drag starts
  const dragged = Number(await thickness.inputValue());
  expect(dragged).toBeGreaterThanOrEqual(0.39);
  expect(dragged).toBeLessThanOrEqual(0.42);

  await expect(page.getByTestId("editor-status")).toHaveAttribute("data-state", "saved");
  await page.reload();
  await expect(rooms).toHaveCount(3);
  await page.getByTestId("tour-reset").click();
  await page.keyboard.press("Enter");
  await expect(rooms).toHaveCount(0);
});

test("pages use the whole width of the window", async ({ page }) => {
  await page.setViewportSize({ width: 1900, height: 900 });
  for (const url of ["/tour/02", "/tour/05", "/viewer?project=example-cottage"]) {
    await page.goto(url);
    const main = await page.locator("main").boundingBox();
    expect(main?.width, url).toBe(1900);
  }
});

/** not compared with anything: pictures of whole pages in the report, for looking */
for (const [name, url] of [
  ["projects", "/"],
  ["editor", "/editor?project=example-family-house"],
  ["tuner", "/tuner?project=example-family-house"],
  ["viewer", "/viewer?project=example-semi-detached"],
  ["tour-02", "/tour/02"],
  ["tour-04", "/tour/04"],
  ["tour-05", "/tour/05"],
] as const) {
  test(`page for looking: ${name}`, async ({ page }, info) => {
    await page.goto(url);
    if (name === "projects" || name === "tour-04") {
      const pictures = page.locator(".dh-picture");
      await expect(page.getByTestId("project:example-cottage")).toBeVisible();
      const loaded = (list: Element[]) => list.every((picture) => (picture as HTMLImageElement).naturalWidth > 0);
      await expect.poll(() => pictures.evaluateAll(loaded)).toBe(true);
    } else {
      await expectHouse(page);
    }
    const path = info.outputPath(`${name}.png`);
    await page.screenshot({ path, fullPage: true });
    if (name === "tour-02") {
      await page.getByTestId("embed-code").scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("tour-02-code.png") });
    }
    await info.attach(name, { path, contentType: "image/png" });
  });
}
