/*
 * The walking skeleton in a real browser: what node cannot prove, that is real drawing, real gestures, and popovers.
 */
import { cpSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Locator } from "@playwright/test";
import { expect } from "@playwright/test";

import { prepareExample, serveExample } from "../../scripts/example.ts";
import { expectHouse, expectPicture, test } from "./helpers.ts";
import { buildScene } from "../../src/core/build.ts";
import type { Vec3 } from "../../src/core/parts.ts";
import type { Design } from "../../src/core/schema/types.ts";
import { resolveConfig } from "../../src/core/schema/config-layers.ts";
import { cameraFor, project, viewOf } from "../../src/viewer/camera.ts";

/** the plan is drawn again with every change: for a moment a thing on it can be gone */
async function boxOf(item: Locator) {
  let box: Awaited<ReturnType<Locator["boundingBox"]>> = null;
  await expect.poll(async () => (box = await item.boundingBox())).not.toBeNull();
  return box as unknown as { x: number; y: number; width: number; height: number };
}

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
  // the right button moves it, without a menu
  await page.mouse.down({ button: "right" });
  await page.mouse.move(middle.x + 40, middle.y - 60, { steps: 5 });
  await page.mouse.up({ button: "right" });
  await expect.poll(async () => (await canvas.screenshot()).equals(turned)).toBe(false);
  await page.mouse.wheel(0, -400);
  await expect.poll(async () => (await canvas.screenshot()).equals(turned)).toBe(false);

  await page.getByTestId("viewer-frame").evaluate((frame) => {
    frame.style.width = "390px";
  });
  await expect.poll(() => canvas.evaluate((element: HTMLCanvasElement) => element.width)).toBe(388);
});

test("full loop: copy an example, edit, view, tune, switch, delete", async ({ page }) => {
  // many page loads, each drawn by the processor
  test.slow();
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
    const [gone] = design.rooms.splice(0, 1);
    design.openings = design.openings.filter(
      (opening: { host: { roomId: string } }) => opening.host.roomId !== gone.id,
    );
    element.value = JSON.stringify(design, null, 2);
  });
  await json.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" ");
  // waiting for a second, or "Saved at ..." on a slow machine: the change was noticed
  await expect(page.getByTestId("editor-status")).not.toHaveText("Saved");

  // leaving at once must not lose it
  await page.getByTestId("tab-viewer").click();
  await expect(page).toHaveURL(`/viewer?project=${key}`);
  await expectHouse(page);
  await expect(page.getByTestId("viewer-canvas")).toHaveAttribute("aria-label", /1 room/);

  await page.goBack();
  await expect(page).toHaveURL(`/editor?project=${key}`);
  await expectHouse(page);

  // tuner by its shortcut
  await page.keyboard.press("Alt+2");
  await expect(page).toHaveURL(`/tuner?project=${key}`);
  const canvas = await expectHouse(page);
  await canvas.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("tuner-view-now")).toContainText("160.0°");
  await expect(page.getByTestId("tuner-status")).toHaveAttribute("data-state", /waiting|saving/);
  await expect(page.getByTestId("tuner-status")).toHaveAttribute("data-state", "saved");
  await page.reload();
  await expect(page.getByTestId("tuner-view-now")).toContainText("160.0°");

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

test("tooltip and shortcut are shown on hover", async ({ page }, info) => {
  await page.goto("/editor?project=example-cottage");
  await expectHouse(page);
  const save = page.getByTestId("editor-save");
  await save.hover();
  await expect(page.locator(".dh-tip:popover-open")).toContainText("Sends the last change");
  await page.screenshot({ path: info.outputPath("top-bar.png"), clip: { x: 640, y: 0, width: 640, height: 220 } });
  const key = page.locator(".keybinding-tip:popover-open");
  await expect(key).toHaveText(/S$/);
  const onTop = () =>
    key.evaluate((tip) => {
      const { x, y, width, height } = tip.getBoundingClientRect();
      return document.elementFromPoint(x + width / 2, y + height / 2) === tip;
    });
  await expect.poll(onTop).toBe(true);

  // also for a button which cannot be pressed now
  const redo = page.getByTestId("editor-redo");
  await expect(redo).toBeDisabled();
  await page.mouse.move(5, 5);
  await expect(page.locator(".dh-tip:popover-open")).toHaveCount(0);
  const box = await boxOf(redo);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 3 });
  await expect(page.locator(".dh-tip:popover-open")).toContainText("Does again what was undone");
  await expect.poll(onTop).toBe(true);
});

test("editor without a project shows the list", async ({ page }) => {
  await page.goto("/editor");
  await page.getByTestId("project-open:example-empty-plot").click();
  await expect(page).toHaveURL("/editor?project=example-empty-plot");
  await expect(page.getByTestId("editor-title")).toHaveText("Empty plot");
});

test("tour-04: Open leads to the editor, Open in tuner from a tour page to the tuner", async ({ page }) => {
  await page.goto("/tour/04");
  await expect(page.getByTestId("tour-next")).toHaveAttribute("href", "/tour/05");
  await page.getByTestId("tour-previous").click();
  await expect(page).toHaveURL("/tour/03");
  await expect(page.getByTestId("tour-previous")).toHaveAttribute("href", "/tour/02");
  await page.getByTestId("tour-next").click();
  await expect(page).toHaveURL("/tour/04");
  await page.getByTestId("project-open:example-cottage").click();
  await expect(page).toHaveURL("/editor?project=example-cottage");
  await expectHouse(page);
  // a house no other test changes at the same time
  await page.goto("/tour/12");
  const first = page.locator("#tool");
  await expect(first.getByTestId("viewer-canvas")).toHaveAttribute("aria-label", /3D view/);
  await first.getByTestId("editor-open-tuner").click();
  await expect(page).toHaveURL("/tuner?project=tour-12");
});

test("bar: previous and next project in the same tool, nothing at the ends", async ({ page }, info) => {
  await page.goto("/editor?project=example-empty-plot");
  await expect(page.getByTestId("plan")).toBeVisible();
  await page.screenshot({ path: info.outputPath("bar.png") });
  await page.getByTestId("project-next").click();
  await expect(page).toHaveURL("/editor?project=example-family-house");
  await page.goto("/tuner?project=example-empty-plot");
  await page.getByTestId("project-previous").click();
  await expect(page).toHaveURL("/tuner?project=example-cottage");
  await expect(page.getByTestId("project-previous")).toHaveAttribute("aria-disabled", "true");
  await page.goto("/viewer?project=example-cottage");
  await expect(page.getByTestId("project-next")).toHaveAttribute("href", "/viewer?project=example-empty-plot");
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
  // the longest one, every frame with its shadows is drawn by the processor
  test.slow();
  await page.goto("/tour/05");
  const plan = page.getByTestId("plan");
  await expect(plan).toBeVisible();
  await expect(page.locator('[data-testid="plan-room:room-1"]')).toBeVisible();
  const box = await boxOf(page.getByTestId("plan-room:room-1"));
  if (!box) {
    throw new Error("room has no size");
  }
  // positions in sizes of the room which is there: 0,0 = its upper left corner, 1,1 = its lower right one
  const drag = async (from: [number, number], to: [number, number]) => {
    await page.mouse.move(box.x + from[0] * box.width, box.y + from[1] * box.height);
    await page.mouse.down();
    await page.mouse.move(box.x + to[0] * box.width, box.y + to[1] * box.height, { steps: 6 });
    await page.mouse.up();
  };
  const done = (name: string) => expect(page.getByTestId(`try-${name}`)).toHaveClass("done");
  const rooms = page.getByTestId("rooms").locator("li");

  await expect(page.getByTestId("tool-finish")).toBeHidden();
  await expect(rooms).toHaveCount(1);
  await page.keyboard.press("Shift+R");
  await drag([1, 0], [1.8, 1]);
  await expect(rooms).toHaveCount(2);
  await done("draw");
  await expect(page.getByTestId("viewer-canvas")).toHaveAttribute("aria-label", /2 rooms/);

  await drag([1, 1], [1.45, 1.8]);
  await done("move");
  // brought back only roughly, it finds its old place by itself
  await page.mouse.move(box.x + 1.45 * box.width, box.y + 1.8 * box.height);
  await page.mouse.down();
  await page.mouse.move(box.x + 1.7 * box.width, box.y + 1.4 * box.height, { steps: 4 });
  await page.mouse.move(box.x + 1.47 * box.width, box.y + 1.83 * box.height, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByTestId("rooms").locator("li")).toHaveCount(2);
  await done("back");
  const height = async () => (await boxOf(page.getByTestId("plan-room:room-1"))).height;
  for (let count = 0; count < 2 && (await height()) > box.height + 1; count += 1) {
    await page.getByTestId("editor-undo").click();
    await page.waitForTimeout(200);
  }
  // both rooms are in line again, now only the corner goes away
  await page.keyboard.down("Shift");
  await drag([1, 1], [1.2, 1.5]);
  await page.keyboard.up("Shift");
  await page.screenshot({ path: info.outputPath("alone.png") });
  await page.getByTestId("editor-undo").click();
  await expect(page.getByTestId("snap-hint")).toContainText("no snapping");
  await page.keyboard.down("Alt");
  await expect(page.getByTestId("snap-hint")).toContainText("Snapping is off");
  await drag([1, 1], [1.08, 1.1]);
  await page.keyboard.up("Alt");
  await expect(page.getByTestId("snap-hint")).toContainText("no snapping");
  await page.keyboard.press("ControlOrMeta+z");
  await done("undo");

  await page.mouse.click(box.x, box.y + 0.5 * box.height);
  await expect(page.getByTestId("wall-kind:full")).toBeChecked();
  await page.getByTestId("wall-kind:low").check();
  await page.mouse.click(box.x + 1.8 * box.width, box.y + 0.5 * box.height);
  await expect(page.getByTestId("wall-kind:full")).toBeChecked();
  await page.getByTestId("wall-kind:none").check();
  await done("kinds");

  await page.getByTestId("level-add").click();
  await page.keyboard.press("Shift+R");
  await drag([0, 0], [1, 1]);
  await done("floor");
  await expect(page.getByTestId("house-caption")).toHaveText("First floor – Room 3");
  await page.screenshot({ path: info.outputPath("two-floors.png") });
  await page.getByTestId("levels").locator("li").last().click();
  await expect(page.getByTestId("house-caption")).toHaveText("Ground floor");

  await page.getByTestId("tool-rectangle").click();
  await page.keyboard.down("Alt");
  await drag([0, 2.2], [0.05, 3]);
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
  await expect(rooms).toHaveCount(1);
});

test("pages use the whole width of the window", async ({ page }) => {
  await page.setViewportSize({ width: 1900, height: 900 });
  for (const url of ["/tour/02", "/tour/05", "/viewer?project=example-cottage"]) {
    await page.goto(url);
    const main = await page.locator("main").boundingBox();
    expect(main?.width, url).toBe(1900);
  }
});

test("tour-06: door, windows, passage, brick", async ({ page }, info) => {
  await page.goto("/tour/06");
  await expectHouse(page);
  const plan = page.getByTestId("plan");
  const wall = async (room: string, side: "bottom" | "left" | "right", at: number) => {
    const area = await boxOf(page.getByTestId(`plan-room:${room}`));
    return side === "bottom"
      ? { x: area.x + at * area.width, y: area.y + area.height }
      : { x: area.x + (side === "left" ? 0 : area.width), y: area.y + at * area.height };
  };
  const clickAt = async ({ x, y }: { x: number; y: number }) => {
    await page.mouse.move(x, y);
    await page.mouse.click(x, y);
  };
  const done = (name: string) => expect(page.getByTestId(`try-${name}`)).toHaveClass("done");
  await expect(page.locator('[data-testid="plan-room:room-1"]')).toBeVisible();
  await plan.focus();

  await page.keyboard.press("d");
  await clickAt(await wall("room-1", "bottom", 0.5));
  await done("door");
  await page.getByTestId("opening-kind:door.sliding").check();
  await page.getByTestId("opening-frame:frame.aluminium-anthracite").check();
  await done("params");

  await page.keyboard.press("w");
  await clickAt(await wall("room-1", "left", 0.3));
  await done("window");
  await page.keyboard.press("w");
  // 1.2 m further on a wall of 4.5 m, roughly
  await clickAt(await wall("room-1", "left", 0.3 + 1.25 / 4.5));
  await done("joined");

  await page.keyboard.press("Shift+D");
  await clickAt(await wall("room-1", "right", 0.5));
  await done("passage");

  await clickAt(await wall("room-2", "bottom", 0.8));
  await page.getByTestId("wall-texture:secondary").check();
  await done("texture");
  await page.getByTestId("view-house").click();
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: info.outputPath("doors-and-windows.png") });
  await expect(page.getByTestId("wall-texture:secondary")).toBeChecked();
});

test("tour-07: stairs, railing, taking a floor off", async ({ page }, info) => {
  test.slow();
  await page.goto("/tour/07");
  const plan = page.getByTestId("plan");
  const done = (name: string) => expect(page.getByTestId(`try-${name}`)).toHaveClass("done");
  const inRoom = async (id: string, x: number, y: number) => {
    const area = await boxOf(page.getByTestId(`plan-room:${id}`));
    return [area.x + x * area.width, area.y + y * area.height] as const;
  };
  await expect(page.locator('[data-testid="plan-room:room-1"]')).toBeVisible();
  const [left, top] = await inRoom("room-1", 0, 0);
  const [right, bottom] = await inRoom("room-2", 1, 1);
  await page.getByTestId("level-add").click();
  await page.getByTestId("tool-rectangle").click();
  await page.mouse.move(left, top);
  await page.mouse.down();
  await page.mouse.move(right, bottom, { steps: 5 });
  await page.mouse.up();
  await done("floor");

  await page.getByTestId("levels").locator("li").last().click();
  await expect(page.locator('[data-testid="plan-room:room-1"]')).toBeVisible();
  await plan.focus();
  await page.keyboard.press("b");
  await page.keyboard.press("t");
  await page.mouse.click(...(await inRoom("room-1", 0.35, 0.5)));
  await done("stairs");
  await page.getByTestId("stairs-type:U").check();
  await done("shape");
  // a U comes back to where it starts: it needs space there, which it has
  await page.waitForTimeout(300);
  await expect(page.getByTestId("editor-findings").locator("li")).toHaveCount(0);

  // tooltip of what was just clicked covers a part of the plan
  await page.mouse.move(5, 5);
  await expect(page.locator(".dh-tip:popover-open")).toHaveCount(0);
  const heightBefore = (await plan.boundingBox())?.height;
  await plan.focus();
  await page.keyboard.press("Shift+B");
  await page.mouse.click(...(await inRoom("room-2", 0.3, 0.2)));
  await page.mouse.click(...(await inRoom("room-2", 0.3, 0.7)));
  await expect(page.getByTestId("tool-hints")).toContainText("end the railing");
  // other hints, the same place for the plan
  expect((await plan.boundingBox())?.height).toBe(heightBefore);
  await page.screenshot({ path: info.outputPath("hints.png") });
  await page.keyboard.press("Enter");
  await done("railing");
  await page.screenshot({ path: info.outputPath("stairs.png") });

  await page.getByTestId("levels").locator("li").first().click();
  await expect(page.getByTestId("house-caption")).toHaveText("First floor");
  await page.getByTestId("view-house").click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath("hole.png") });

  const viewer = page.getByTestId("viewer-frame");
  await viewer.scrollIntoViewIfNeeded();
  // the longest name makes the width, whatever is shown
  const width = (await boxOf(viewer.getByTestId("peel"))).width;
  await viewer.getByTestId("peel-off").click();
  await expect(viewer.getByTestId("peel-label")).toHaveText("First floor");
  expect((await boxOf(viewer.getByTestId("peel"))).width).toBe(width);
  await viewer.getByTestId("peel-off").click();
  await expect(viewer.getByTestId("peel-label")).toHaveText("Ground floor");
  expect((await boxOf(viewer.getByTestId("peel"))).width).toBe(width);
  await done("peel");
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1200);
  await viewer.screenshot({ path: info.outputPath("peeled.png") });
});

test("tour-08: roofs over rooms, hip, chimney, window, glass, porch, slope by hand", async ({ page }, info) => {
  test.slow();
  await page.goto("/tour/08");
  const plan = page.getByTestId("plan");
  const done = (name: string) => expect(page.getByTestId(`try-${name}`)).toHaveClass("done");
  const shot = async (name: string) => {
    await page.waitForTimeout(400);
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
  };
  /** place inside of something on the plan, from 0 to 1 in both directions */
  const inside = async (testId: string, x: number, y: number) => {
    const area = await boxOf(page.getByTestId(testId));
    return [area.x + x * area.width, area.y + y * area.height] as const;
  };
  await expectHouse(page);
  await shot("floor");
  await page.getByTestId("layer:roof").click();
  await plan.focus();
  await page.keyboard.press("a");
  await done("cover");
  await shot("covered");
  await page.getByTestId("roof-type:hip").check();
  await done("type");
  await plan.focus();
  await page.keyboard.press("t");
  await page.keyboard.press("t");

  const side = (await page
    .locator('[data-testid^="plan-roof:"].dh-selected')
    .nth(1)
    .getAttribute("data-testid")) as string;
  const back = (await page
    .locator('[data-testid^="plan-roof:"].dh-selected')
    .nth(3)
    .getAttribute("data-testid")) as string;
  await page.keyboard.press("c");
  await page.mouse.click(...(await inside(side, 0.5, 0.05)));
  await done("chimney");
  await page.getByTestId("chimney-smoke").check();
  await done("smoke");
  await plan.focus();
  await page.keyboard.press("Shift+W");
  await page.mouse.click(...(await inside(side, 0.6, 0.5)));
  await done("roof-window");
  await shot("on-it");
  await page.mouse.click(...(await inside(back, 0.5, 0.5)));
  await page.getByTestId("roof-side-glass").check();
  await done("glass");
  await shot("glass");
  const pipe = await boxOf(plan.locator(".dh-pipe").first());
  await page.mouse.move(pipe.x + pipe.width / 2, pipe.y + pipe.height / 2);
  await page.mouse.down();
  await page.mouse.move(pipe.x + 30, pipe.y + 30, { steps: 5 });
  await page.mouse.up();
  await done("pipe");
  await page.mouse.move(5, 5);
  await shot("pipe");

  await page.getByTestId("levels").locator("li").last().click();
  await page.getByTestId("tool-porch").click();
  const [left, bottom] = await inside("plan-room:room-1", 0.6, 1);
  await page.mouse.move(left, bottom);
  await page.mouse.down();
  await page.mouse.move(left + 90, bottom + 70, { steps: 5 });
  await page.mouse.up();
  await done("annex");
  await page.getByTestId("house-whole").click();
  await shot("porch");
  // tooltip of the last button is over the list
  await page.mouse.move(5, 5);

  await page.getByTestId("layer:roof").click();
  await plan.focus();
  await page.keyboard.press("Shift+O");
  const area = await plan.boundingBox();
  const [x, y] = [(area?.x ?? 0) + 30, (area?.y ?? 0) + 120];
  for (const [dx, dy] of [
    [0, 0],
    [0, 80],
    [60, 80],
  ] as const) {
    await page.mouse.click(x + dx, y + dy);
  }
  await page.keyboard.press("Enter");
  await done("plane");
  await page.getByTestId("view-house").click();
  await shot("whole");
});

test("tour-10: wallpaper, floor, sofa, picture, kitchen, cat, person, chimney", async ({ page }, info) => {
  test.slow();
  await page.goto("/tour/10");
  const plan = page.getByTestId("plan");
  const done = (name: string) => expect(page.getByTestId(`try-${name}`)).toHaveClass("done");
  const shot = async (name: string) => {
    await page.mouse.move(5, 5);
    await page.waitForTimeout(600);
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
  };
  await expectHouse(page);
  const living = await boxOf(page.getByTestId("plan-room:room-1"));
  const bedroom = await boxOf(page.getByTestId("plan-room:room-3"));
  const inside = (room: typeof living, x: number, y: number) =>
    [room.x + x * room.width, room.y + y * room.height] as const;
  const put = async (type: string, room: typeof living, x: number, y: number) => {
    await page.getByTestId(`furniture:${type}`).click();
    await page.mouse.move(...inside(room, x, y), { steps: 3 });
    await page.mouse.click(...inside(room, x, y));
  };
  await page.mouse.click(...inside(living, 0.75, 0.35));
  await page.getByTestId("finish-pattern:stripes").check();
  await page.getByTestId("finish-second-sage").click();
  await done("finish");
  await page.getByTestId("floor-type:carpet").check();
  await done("floors");
  await page.mouse.click(...inside(await boxOf(page.getByTestId("plan-room:room-2")), 0.5, 0.5));
  await page.getByTestId("floor-type:herringbone").check();
  await page.getByTestId("floor-direction:45").check();
  await done("floor-each");
  await shot("finishes");
  await page.getByTestId("floor-type:herringbone").scrollIntoViewIfNeeded();
  await shot("floors");
  await put("furniture.sofa", living, 0.78, 0.88);
  await done("sofa");
  await put("furniture.picture", living, 0.8, 0.96);
  await done("picture");
  await put("furniture.fireplace", living, 0.55, 0.06);
  await page.getByTestId("chimney-above").click();
  await done("fire");
  await page.getByTestId("levels").locator("li").last().click();
  await put("living.cat", bedroom, 0.5, 0.5);
  await done("cat");
  await put("furniture.bed", bedroom, 0.25, 0.6);
  await put("furniture.wardrobe", bedroom, 0.8, 0.9);
  await put("living.figure", bedroom, 0.6, 0.35);
  await done("person");
  // by its whole id: new things get random ones, which may begin the same way
  await page.getByTestId("plan-furniture:furniture-1").click();
  await page.getByTestId("param-length").fill("3.6");
  await done("kitchen");
  await page.getByTestId("view-house").click();
  await shot("house");
  await plan.waitFor({ state: "hidden" });
});

test("tour-11: icon clicked, hidden behind the house, put down, event renamed, heard by the page", async ({
  page,
}, info) => {
  test.slow();
  await page.goto("/tour/11");
  const visitor = page.locator("#visitor");
  const done = (name: string) => expect(page.getByTestId(`try-${name}`)).toHaveClass("done");
  const shot = async (name: string) => {
    await page.waitForTimeout(600);
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
  };
  // two houses on one page: the second one waits for the first
  await expect(visitor.getByTestId("viewer-canvas")).toBeVisible({ timeout: 45_000 });
  const phone = visitor.getByTestId("icon-icon-1");
  await expect(phone).toHaveAccessibleName("Arrange a visit");
  await expect(phone).toHaveAttribute("data-state", "shown");
  await phone.click();
  await expect(page.getByTestId("event-log")).toContainText("contact.open");
  await done("click");
  await shot("start");

  // half a turn: it is behind the house now
  const picture = await boxOf(visitor.getByTestId("viewer-canvas"));
  const middle = { x: picture.x + picture.width / 2, y: picture.y + 12 };
  await page.mouse.move(middle.x - picture.width / 3, middle.y);
  await page.mouse.down();
  await page.mouse.move(middle.x + picture.width / 3, middle.y, { steps: 8 });
  await page.mouse.up();
  await expect(phone).toHaveAttribute("data-state", "hidden");
  await done("behind");
  await visitor.getByTestId("peel-off").click();
  await done("inside");
  await shot("behind");

  await page.getByTestId("tool-icon").click();
  const living = await boxOf(page.getByTestId("plan-room:room-1"));
  await page.mouse.click(living.x + living.width * 0.4, living.y + living.height * 0.25);
  await done("icon");
  await page.getByTestId("icon-event").fill("hello.world");
  await page.keyboard.press("Enter");
  await done("event");
  const svg =
    '<svg viewBox="0 0 24 24"><path d="M3 21L12 3l9 18z" fill="#e33"/><circle cx="12" cy="15" r="3" fill="#33e"/></svg>';
  await page.getByTestId("icon-upload").click();
  await page.getByTestId("icon-new-svg").fill(svg);
  await page.getByTestId("icon-new-name").fill("Star");
  await expect(page.getByTestId("icon-new-name-error")).toContainText("is taken");
  await expect(page.getByTestId("icon-new-add")).toBeDisabled();
  await page.getByTestId("icon-new-name").fill("Our Logo");
  await shot("new-icon");
  await page.getByTestId("icon-new-add").click();
  await expect(page.getByTestId("icon-picture:library.our-logo.svg")).toBeChecked();
  await page.getByTestId("icon-color-purple").click();
  await page.getByTestId("icon-picture:info").scrollIntoViewIfNeeded();
  await shot("form");
  await page.getByTestId("icon-camera").check();
  await page.getByTestId("icon-camera-reach").fill("1.5");
  await page.getByTestId("icon-camera-reach").blur();
  // the dot has to come back into the plan with the shorter beam
  const planBox = await boxOf(page.getByTestId("plan"));
  await expect
    .poll(async () => ((await page.getByTestId("plan-camera-handle").boundingBox())?.y ?? 0) > planBox.y)
    .toBe(true);
  const handle = await boxOf(page.getByTestId("plan-camera-handle"));
  const grip = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
  await page.mouse.move(grip.x, grip.y);
  await page.mouse.down();
  await page.mouse.move(grip.x + 60, grip.y + 90, { steps: 5 });
  await shot("camera");
  await page.mouse.up();
  const heading = Number(await page.getByTestId("icon-camera-heading").inputValue());
  expect(heading).toBeGreaterThan(20);
  expect(heading).toBeLessThan(200);
  expect(Number(await page.getByTestId("icon-camera-reach").inputValue())).toBeGreaterThan(1.6);
  for (const field of ["reach", "heading", "tilt"]) {
    const isFine = (input: HTMLInputElement | SVGElement | HTMLElement) => (input as HTMLInputElement).validity.valid;
    expect(await page.getByTestId(`icon-camera-${field}`).evaluate(isFine), field).toBe(true);
  }
  await done("camera");
  await expect(visitor.locator(".dh-icon-shape")).toHaveCount(1);
  // the page of the visitor has loaded the house again, and stays as it was
  await expect(visitor.locator(".dh-icon")).toHaveCount(8);
  await expect(visitor.getByTestId("peel-label")).toHaveText("First floor");
  await visitor.getByTestId("peel-off").click();
  await visitor.evaluate((el: HTMLElement & { setView(view: object): void }) => el.setView({ elevationDeg: 80 }));
  // the small camera and its beam, from near
  await visitor.evaluate((el: HTMLElement & { setView(view: object): void }) =>
    el.setView({ elevationDeg: 40, distance: 0.34, targetOffset: [0, -0.5, 0] }),
  );
  await page.waitForTimeout(600);
  await visitor.screenshot({ path: info.outputPath("camera-near.png") });
  await visitor.evaluate((el: HTMLElement & { setView(view: object): void; setPeel(step: number): void }) => {
    el.setPeel(0);
    el.setView({ elevationDeg: 25, distance: 0.7, targetOffset: [0, 0, 0] });
  });
  await page.waitForTimeout(2500);
  await visitor.screenshot({ path: info.outputPath("camera-closed-house.png") });
  await visitor.evaluate((el: HTMLElement & { setPeel(step: number): void }) => el.setPeel(2));
  await page.waitForTimeout(1500);
  await visitor.evaluate((el: HTMLElement & { setView(view: object): void }) =>
    el.setView({ elevationDeg: 80, distance: 1, targetOffset: [0, 0, 0] }),
  );
  await visitor.getByRole("button", { name: "Living room", exact: true }).click();
  await expect(page.getByTestId("event-log")).toContainText("hello.world");

  await page.mouse.move(living.x + living.width * 0.4, living.y + living.height * 0.25);
  await page.mouse.down();
  await page.mouse.move(living.x + living.width * 0.5, living.y + living.height * 0.5, { steps: 4 });
  await page.mouse.up();
  await done("carry");
  await page.getByTestId("tool-cancel").click();
  await page.getByTestId("event-new").scrollIntoViewIfNeeded();
  await shot("events");
});

test("tour-14: turns by itself from where it was left", async ({ page }, info) => {
  test.slow();
  await page.goto("/tour/14");
  const canvas = await expectHouse(page);
  const done = (name: string) => expect(page.getByTestId(`try-${name}`)).toHaveClass("done");
  await page.getByTestId("tuner-tab-motion").click();
  await expect(page.getByTestId("tuner-spin-delay")).toBeHidden();
  await page.getByTestId("tuner-spin").check();
  await done("on");
  await page.getByTestId("tuner-spin-delay").fill("1");
  await done("delay");
  await page.getByTestId("tuner-spin-direction:cw").check();
  await done("way");
  await page.getByTestId("tuner-spin-speed").fill("30");
  await done("speed");
  const house = await boxOf(canvas);
  await page.mouse.move(house.x + 60, house.y + 20);
  await page.mouse.down();
  await page.mouse.move(house.x + 160, house.y + 60, { steps: 5 });
  await page.mouse.up();
  await done("stop");
  const view = () =>
    page
      .getByTestId("tuner-preview")
      .evaluate(() => document.querySelector("[data-testid=tuner-view-now]")?.textContent?.match(/[\d.]+(?=°)/g) ?? []);
  const left = await view();
  await page.waitForTimeout(3500);
  const later = await view();
  expect(later[0]).not.toBe(left[0]);
  expect(later[1]).toBe(left[1]);
  await page.screenshot({ path: info.outputPath("motion.png") });
});

test("tour-15: sun put by hand, fixed to the picture, brightness, colour", async ({ page }, info) => {
  test.slow();
  await page.goto("/tour/15");
  await expectHouse(page);
  const done = (name: string) => expect(page.getByTestId(`try-${name}`)).toHaveClass("done");
  const shot = async (name: string) => {
    await page.waitForTimeout(700);
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
  };
  await page.getByTestId("tuner-tab-light").click();
  const sky = await boxOf(page.getByTestId("sun-compass"));
  await page.mouse.click(sky.x + sky.width * 0.17, sky.y + sky.height * 0.55);
  await page.getByTestId("tuner-sky:auto").check();
  await page.mouse.move(5, 5);
  await expect(page.getByTestId("tuner-sky:auto")).toBeChecked();
  await done("sun");
  await shot("evening");
  await page.getByTestId("tuner-sun-relative:camera").check();
  await done("relative");
  await page.getByTestId("tuner-sun-turns").check();
  await page.getByTestId("tuner-sun-delay").fill("1");
  await done("day");
  const dot = page.getByTestId("sun-dot");
  const before = await dot.getAttribute("cx");
  await expect.poll(() => dot.getAttribute("cx"), { timeout: 20_000 }).not.toBe(before);
  await shot("in-the-picture");
  await page.getByTestId("tuner-sun-turns").uncheck();
  await page.getByTestId("tuner-sun-intensity").fill("4");
  await done("bright");
  await page.getByTestId("tuner-sun-color:own").check();
  await done("color");
  await page.getByTestId("tuner-glass:opaque").check();
  // far down in the tab, its name is still there
  await page.getByTestId("tuner-glass-tint").scrollIntoViewIfNeeded();
  await expect(page.getByTestId("tuner-tab-light")).toBeInViewport();
  await done("glass");
  await shot("glass");
});

test("tour-16: phone, turned, desktop, other values for narrow screens", async ({ page }, info) => {
  test.slow();
  await page.goto("/tour/16");
  await expectHouse(page);
  const done = (name: string) => expect(page.getByTestId(`try-${name}`)).toHaveClass("done");
  const canvas = page.getByTestId("viewer-canvas");
  const widthOf = () => canvas.evaluate((el) => el.clientWidth);
  const shot = async (name: string) => {
    await page.waitForTimeout(700);
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
  };
  await page.getByTestId("tuner-screen-phone").click();
  expect(await widthOf()).toBe(390);
  await shot("phone");
  await page.getByTestId("tuner-screen-turn").click();
  expect(await widthOf()).toBe(760);
  await page.getByTestId("tuner-screen-desktop").click();
  expect(await widthOf()).toBe(1920);
  await shot("desktop");
  await page.getByTestId("tuner-tab-screens").click();
  await page.getByTestId("tuner-width-add").click();
  expect(await widthOf()).toBe(600);
  await page.getByTestId("tuner-tab-view").click();
  const house = await boxOf(canvas);
  await page.mouse.move(house.x + house.width / 2, house.y + 20);
  await page.mouse.down();
  await page.mouse.move(house.x + house.width * 0.9, house.y + 20, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByTestId("tuner-view-now")).not.toContainText("140.0°");
  for (const name of ["phone", "rotate", "desktop", "narrow", "other"]) {
    await done(name);
  }
  await shot("narrow");
  await page.getByTestId("tuner-all-screens").click();
  await expect(page.getByTestId("tuner-view-now")).toContainText("140.0°");
});

test("tour-17: another style, other drawings, own light stays", async ({ page }, info) => {
  test.slow();
  await page.goto("/tour/17");
  await expectHouse(page);
  const done = (name: string) => expect(page.getByTestId(`try-${name}`)).toHaveClass("done");
  const shot = async (name: string) => {
    await page.mouse.move(5, 5);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
  };
  await page.getByTestId("tuner-tab-style").click();
  // the default house of this page may have been saved by hand in any style
  await page.getByTestId("tuner-style:generic").check({ force: true });
  await page.getByTestId("tuner-drawing:theme").check();
  await shot("generic");
  await page.getByTestId("tuner-style:blocks").check({ force: true });
  await done("style");
  await expect(page.getByTestId("viewer-canvas")).toHaveCSS("background-image", /linear-gradient/);
  await shot("blocks");
  await page.getByTestId("tuner-style:english-cottage").check({ force: true });
  await done("cottage");
  await shot("cottage");
  await page.getByTestId("tuner-style:blocks").check({ force: true });
  for (const drawing of ["pbr", "clay", "lines"]) {
    await page.getByTestId(`tuner-drawing:${drawing}`).check();
    await shot(`blocks-${drawing}`);
  }
  await done("drawing");
  // a pine which is shaken loses needles
  await page.getByTestId("tuner-drawing:theme").check();
  const house = await boxOf(page.getByTestId("viewer-canvas"));
  const tree = [house.x + house.width * 0.71, house.y + house.height * 0.68] as const;
  await page.mouse.move(...tree);
  await page.mouse.down();
  await page.mouse.move(tree[0] + 45, tree[1], { steps: 4 });
  await page.waitForTimeout(300);
  await page.mouse.up();
  await page.waitForTimeout(900);
  await page.screenshot({ path: info.outputPath("needles.png") });
  await page.getByTestId("tuner-drawing:lines").check();
  await page.getByTestId("tuner-style:generic").check({ force: true });
  await shot("generic-lines");
  await page.getByTestId("tuner-tab-light").click();
  await page.getByTestId("tuner-sky:auto").check();
  await done("behind");
});

test("tour-01, tour-03: list of pages, two houses and a mistake on one page", async ({ page }, info) => {
  await page.goto("/tour");
  await expect(page).toHaveURL("/tour/01");
  await expect(page.locator(".pages li")).toHaveCount(21);
  await expect(page.getByTestId("tour-previous")).toHaveAttribute("aria-disabled", "true");
  await page.screenshot({ path: info.outputPath("welcome.png") });
  await page.getByTestId("page:03").click();
  await expect(page).toHaveURL("/tour/03");
  await expect(page.getByTestId("viewer-canvas")).toHaveCount(2, { timeout: 30_000 });
  for (const name of ["first", "second", "broken"]) {
    await page.locator(`[data-ticks="${name}"]`).click();
    await expect(page.getByTestId(`try-${name}`)).toHaveClass("done");
  }
  await expect(page.locator('[data-ticks="broken"]')).toContainText(/no-such-house/);
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: info.outputPath("embedding.png") });
});

test("tour-18: every element in one house, plans and a change", async ({ page }, info) => {
  test.slow();
  await page.goto("/tour/18");
  await expectHouse(page);
  const done = (name: string) => expect(page.getByTestId(`try-${name}`)).toHaveClass("done");
  await page.getByTestId("layer:garden").click();
  await done("plans");
  await page.waitForTimeout(1500);
  await page.screenshot({ path: info.outputPath("garden.png") });
  await page.locator('[data-testid^="plan-prop:"]').first().click({ force: true });
  await page.keyboard.press("ArrowRight");
  await done("change");
});

test("tour-19, tour-20: weak and strong device, what is loaded for the first and the next house", async ({
  page,
}, info) => {
  test.slow();
  await page.goto("/tour/19");
  await expectHouse(page);
  const done = (name: string) => expect(page.getByTestId(`try-${name}`)).toHaveClass("done");
  const facts = page.getByTestId("quality-facts");
  await page.getByTestId("quality-device:high").check();
  await done("strong");
  await expect(facts).toContainText("everything");
  await page.screenshot({ path: info.outputPath("strong.png") });
  await page.getByTestId("quality-device:low").check();
  await done("weak");
  await expect(facts).toContainText("less sharp");
  await page.waitForTimeout(800);
  await page.screenshot({ path: info.outputPath("weak.png") });

  await page.goto("/tour/20");
  const totals = page.getByTestId("loaded").locator("table tr:last-child th:nth-child(2)");
  await expect(totals).toHaveCount(1, { timeout: 40_000 });
  await done("count");
  await page.getByTestId("loaded-another").click();
  await expect(totals).toHaveCount(2, { timeout: 40_000 });
  await done("another");
  const [next, first] = (await totals.allTextContents()).map((text) => Number.parseInt(text, 10)) as [number, number];
  expect(first).toBeGreaterThan(10);
  expect(next).toBeLessThan(first / 2);
  await page.screenshot({ path: info.outputPath("loaded.png") });
});

test("tour-21: verdict of every page as text for the chat", async ({ page }, info) => {
  await page.goto("/tour/21");
  await page.getByTestId("verdict-fine:02").check();
  await page.getByTestId("verdict-note:05").fill("walls too thick");
  await page.getByTestId("verdict-copy").click();
  await expect(page.getByTestId("verdict-text")).toHaveValue(/Fine: tour-02\nTo change:\n- tour-05 .*walls too thick/);
  for (const name of ["verdict", "copy"]) {
    await expect(page.getByTestId(`try-${name}`)).toHaveClass("done");
  }
  await page.screenshot({ path: info.outputPath("summary.png"), fullPage: true });
});

const STYLES = [
  "architectural-clay",
  "blocks",
  "blueprint",
  "english-cottage",
  "generic",
  "industrial",
  "low-poly",
  "mediterranean",
  "modern-minimalist",
  "scandinavian",
  "traditional-classic",
];

/** pictures for the list of styles, see scripts/thumbnails.ts */
test("styles: one picture of each", async ({ page }, info) => {
  test.slow();
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto("/viewer?project=example-family-house");
  await expectHouse(page);
  const viewer = page.locator("dollhouse-viewer");
  const answer = await page.request.get("/static/dollhouse/themes/index.json");
  const index = Object.keys((await answer.json()) as object);
  expect(index).toEqual(STYLES);
  for (const id of index) {
    await viewer.evaluate(
      (el: HTMLElement & { setConfig(config: object): void; setView(view: object): void }, style) => {
        el.setConfig({ theme: { id: style }, interior: { peel: { control: "none" } } });
        el.setView({ azimuthDeg: 145, elevationDeg: 24, distance: 0.6, targetOffset: [0, -0.1, 0] });
        el.querySelector<HTMLElement>(".dh-icons")?.style.setProperty("display", "none");
      },
      id,
    );
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(2000);
    await page.getByTestId("viewer-canvas").screenshot({ path: info.outputPath(`style-${id}.png`) });
  }
});

for (const style of STYLES.filter((id) => id !== "generic" && id !== "blocks")) {
  test(`style ${style}: every element, nothing is missing`, async ({ page }, info) => {
    test.slow();
    const canvas = page.getByTestId("viewer-canvas");
    for (const [project, azimuthDeg, distance] of [["tour-18", 130, 0.75]] as const) {
      await page.goto(`/viewer?project=${project}`);
      await expectHouse(page);
      await page.locator("dollhouse-viewer").evaluate(
        (el: HTMLElement & { setConfig(config: object): void; setView(view: object): void }, [id, azimuth, far]) => {
          el.setConfig({ theme: { id }, motion: { autoRotate: { enabled: false } } });
          el.setView({ azimuthDeg: azimuth, elevationDeg: 18, distance: far, targetOffset: [0, -0.1, 0] });
        },
        [style, azimuthDeg, distance] as const,
      );
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(1200);
      await canvas.screenshot({ path: info.outputPath(`${project}-${azimuthDeg}.png`) });
    }
    await expect(page.getByTestId("event-log")).not.toContainText("warning");
  });
}

test("inside of the family house, floor by floor", async ({ page }, info) => {
  await page.goto("/viewer?project=example-family-house");
  const canvas = await expectHouse(page);
  await page.waitForLoadState("networkidle");
  await canvas.focus();
  for (let count = 0; count < 3; count += 1) {
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("+");
    await page.keyboard.press("+");
  }
  for (const name of ["first-floor", "ground-floor"]) {
    await page.getByTestId("peel-off").click();
    await page.waitForTimeout(1500);
    await canvas.screenshot({ path: info.outputPath(`${name}.png`) });
  }
  await expect(page.getByTestId("event-log").locator("li", { hasText: "warning" })).toHaveCount(0);
});

test("tour-09: lawn, path, fence, tree, painted car, neighbour", async ({ page }, info) => {
  test.slow();
  await page.goto("/tour/09");
  const plan = page.getByTestId("plan");
  const done = (name: string) => expect(page.getByTestId(`try-${name}`)).toHaveClass("done");
  await expectHouse(page);
  await page.getByTestId("layer:garden").click();
  await plan.focus();
  const box = await boxOf(plan);
  /** place on the plan, from 0 to 1 in both directions */
  const at = (x: number, y: number) => [box.x + x * box.width, box.y + y * box.height] as const;
  const drag = async (from: readonly [number, number], to: readonly [number, number]) => {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to, { steps: 5 });
    await page.mouse.up();
  };
  await page.keyboard.press("g");
  await expect(page.getByTestId("material:ground.grass")).toHaveAttribute("aria-selected", "true");
  await page.mouse.move(...at(0.5, 0.5));
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath("materials.png") });
  // the same key again: the other shape, and back
  await page.keyboard.press("g");
  await expect(page.getByTestId("ground-draw:ground-shape")).toBeChecked();
  await page.getByTestId("ground-draw:ground").check();
  await expect(page.getByTestId("tool-ground")).toHaveAttribute("aria-pressed", "true");
  await drag(at(0.08, 0.06), at(0.94, 0.94));
  await done("ground");
  await page.keyboard.press("g");
  await drag(at(0.3, 0.75), at(0.42, 0.94));
  await done("path");
  await page.mouse.move(5, 5);
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath("selected-ground.png") });
  await plan.focus();
  await page.keyboard.press("f");
  await page.mouse.click(...at(0.08, 0.94));
  await page.mouse.click(...at(0.08, 0.06));
  await page.mouse.click(...at(0.9, 0.06));
  await page.keyboard.press("Enter");
  await done("fence");
  await page.waitForTimeout(500);
  await page.getByTestId("editor-preview").screenshot({ path: info.outputPath("selected-fence.png") });
  await page.getByTestId("fence-kind:fence.hedge").check();
  await expect(page.getByTestId("param-slim")).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath("hedge.png") });
  await page.getByTestId("thing:prop.shed").click();
  await page.mouse.click(...at(0.84, 0.16));
  await done("kinds");
  await page.getByTestId("thing:prop.tree").click();
  await page.mouse.click(...at(0.15, 0.85));
  await done("tree");
  // the same right in the picture of the house
  await page.getByTestId("thing:prop.car").click();
  const picture = await boxOf(page.getByTestId("editor-preview"));
  const inPicture = (x: number, y: number) => [picture.x + x * picture.width, picture.y + y * picture.height] as const;
  await page.mouse.move(...inPicture(0.4, 0.65), { steps: 3 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("placing.png") });
  await page.mouse.click(...inPicture(0.4, 0.65));
  await expect(page.getByTestId("house-caption")).toHaveText("Garden – car");
  await page.mouse.move(...inPicture(0.4, 0.64));
  await page.mouse.down();
  await page.mouse.move(...inPicture(0.45, 0.66), { steps: 6 });
  await page.mouse.up();
  await done("carry");
  await page.getByTestId("param-color").fill("#2f6f5a");
  await done("paint");
  await page.mouse.move(5, 5);
  await page.waitForTimeout(600);
  await page.screenshot({ path: info.outputPath("garden.png") });

  // on the plan: left wall of the house, then over the lawn behind it
  const house = await boxOf(plan.locator(".dh-house").first());
  await page.getByTestId("thing:hose.garden").click();
  // the plan is drawn again with every change: for a moment its parts are nowhere
  let lowest = 0;
  const measure = async () => {
    lowest = await plan
      .locator(".dh-house")
      .evaluateAll((walls) => Math.max(0, ...walls.map((wall) => wall.getBoundingClientRect().bottom)));
    return lowest;
  };
  await expect.poll(measure).toBeGreaterThan(house.y);
  await page.mouse.click(house.x + 60, lowest);
  await page.mouse.click(house.x + 75, lowest + 40);
  await page.mouse.click(house.x + 110, lowest + 50);
  await plan.focus();
  await page.keyboard.press("Enter");
  await done("hose");
  // one more point on the line, and away with it again
  const points = plan.locator(".dh-corner");
  await expect(points).toHaveCount(3);
  // on a busy machine the two clicks may be too far apart to be one double click
  await expect(async () => {
    await page.mouse.dblclick(house.x + 67, lowest + 20, { delay: 120 });
    await expect(points).toHaveCount(4, { timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await page.getByTestId("line-add").click();
  await expect(points).toHaveCount(5);
  await page.mouse.move(5, 5);
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("points.png") });
  await page.getByTestId("line-remove").click();
  await plan.focus();
  await expect(points).toHaveCount(4);
  await page.getByTestId("thing:prop.bicycle").click();
  await page.mouse.click(house.x + 130, lowest + 6);
  await done("lean");
  await page.mouse.click(house.x + 110, lowest + 50);
  await page.getByTestId("param-color-orange").click();
  await expect(page.getByTestId("param-color-orange")).toHaveAttribute("aria-pressed", "true");
  await page.mouse.move(5, 5);
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath("hose.png") });

  await page.getByTestId("levels").locator("li").last().click();
  await page.getByTestId("rooms").getByText("House next door").click();
  await page.getByTestId("room-ghost").check();
  await done("neighbour");
  await page.getByTestId("levels").locator("li").first().click();
  await page.getByTestId("rooms").getByText("Next door upstairs").click();
  await page.getByTestId("room-ghost").check();
  await page.getByTestId("layer:garden").click();
  await page.getByTestId("view-house").click();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(600);
  await page.screenshot({ path: info.outputPath("neighbour.png") });
  await page.getByTestId("view-split").click();
  await plan.focus();
  await page.getByTestId("thing:street.road").click();
  const wide = await boxOf(plan);
  await page.mouse.click(wide.x + wide.width * 0.02, wide.y + wide.height * 0.98);
  await page.mouse.click(wide.x + wide.width * 0.98, wide.y + wide.height * 0.98);
  await plan.focus();
  await page.keyboard.press("Enter");
  await done("street");
  await page.getByTestId("view-house").click();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(600);
  await page.screenshot({ path: info.outputPath("street.png") });
  // the driveway is shaped on the plan
  await page.getByTestId("view-split").click();
  const width = page.getByTestId("param-drivewayWidth");
  await expect(width).toHaveValue("3.2");
  const corner = await boxOf(page.getByTestId("plan-driveway:2"));
  const from = [corner.x + corner.width / 2, corner.y + corner.height / 2] as const;
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(from[0] + 30, from[1] - 10, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => Number(await width.inputValue())).toBeGreaterThan(4);
  await page.keyboard.down("Shift");
  const end = await boxOf(page.getByTestId("plan-driveway:1"));
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x - 20, end.y - 20, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await page.mouse.move(5, 5);
  await page.waitForTimeout(600);
  await page.screenshot({ path: info.outputPath("driveway.png") });
  await page.getByTestId("view-house").click();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(600);
  await page.screenshot({ path: info.outputPath("driveway-house.png") });
});

test("textures and theme arrive, glass shines without complaints", async ({ page }) => {
  const loaded: string[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/themes/")) {
      loaded.push(`${response.status()} ${response.url().split("/themes/")[1]}`);
    }
  });
  const models: number[] = [];
  page.on("response", (response) => response.url().endsWith(".glb") && models.push(response.status()));
  await page.goto("/viewer?project=example-family-house");
  await expectHouse(page);
  await page.waitForLoadState("networkidle");
  expect(loaded.every((entry) => entry.startsWith("200"))).toBe(true);
  expect(loaded.filter((entry) => entry.includes(".webp")).length).toBe(27);
  expect(models).toEqual([200]);
  await expect(page.getByTestId("event-log").locator("li")).toHaveCount(0);
});

test("showcase of things: bicycle on the wall, hose from the tap", async ({ page }, info) => {
  test.slow();
  await page.goto("/viewer?project=example-family-house");
  const canvas = await expectHouse(page);
  // places below are from a picture with the house in its middle
  await page
    .locator("dollhouse-viewer")
    .evaluate((el: HTMLElement & { setView(view: object): void }) => el.setView({ targetOffset: [0, 0, 0] }));
  await page.waitForLoadState("networkidle");
  const box = await boxOf(canvas);
  // from the sky: a tree would be bent
  await page.mouse.move(box.x + 300, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 540, box.y + 10, { steps: 6 });
  await page.mouse.up();
  await page.mouse.wheel(0, 150);
  await page.waitForTimeout(600);
  await canvas.screenshot({ path: info.outputPath("things.png") });
  await page.mouse.move(box.x + 300, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 20, box.y + 50, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  await canvas.screenshot({ path: info.outputPath("pool.png") });
  // one seat of the swing is pushed, goes there and back, the other one hangs still
  const poked = page.getByTestId("event-log").locator("li", { hasText: "dollhouse:poked" });
  search: for (let y = 0.9; y < 1; y += 0.01) {
    for (let x = 0.4; x < 0.52; x += 0.01) {
      await page.mouse.move(box.x + x * box.width, box.y + y * box.height);
      await page.waitForTimeout(30);
      if ((await canvas.evaluate((element) => element.style.cursor)) === "pointer") {
        await page.mouse.down();
        await page.mouse.up();
        if ((await poked.count()) > 0) {
          break search;
        }
      }
    }
  }
  await expect(poked).toHaveCount(1);
  const places = new Set<string>();
  for (let index = 0; index < 4; index += 1) {
    await page.waitForTimeout(350);
    const picture = await canvas.screenshot({ path: info.outputPath(`swing-${index}.png`) });
    places.add(picture.toString("base64"));
  }
  expect(places.size).toBeGreaterThan(2);

  // the cross of a toast is not a big blue button
  await page.goto("/editor?project=example-family-house");
  await expectHouse(page);
  await page.getByTestId("layer:roof").click();
  await page.getByTestId("roof-cover").click();
  const cross = page.locator("popover-toaster button").first();
  await expect(cross).toBeVisible();
  await expect(cross).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await page.screenshot({ path: info.outputPath("toast.png"), clip: { x: 780, y: 0, width: 500, height: 200 } });
});

test("playing in the garden: ball, hose, bicycle, tree, doors of the car", async ({ page }, info) => {
  test.slow();
  await page.goto("/viewer?project=example-family-house");
  const canvas = await expectHouse(page);
  // places below are from a picture with the house in its middle
  await page
    .locator("dollhouse-viewer")
    .evaluate((el: HTMLElement & { setView(view: object): void }) => el.setView({ targetOffset: [0, 0, 0] }));
  await page.waitForLoadState("networkidle");
  // from now on time stands still between the pictures
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 60_000);
  const box = await boxOf(canvas);
  const at = (x: number, y: number) => [box.x + x * box.width, box.y + y * box.height] as const;
  const pass = async (ms: number) => {
    for (let time = 0; time < ms; time += 90) {
      await page.clock.fastForward(74);
      await page.clock.runFor(16);
    }
  };
  const shot = async (name: string) => canvas.screenshot({ path: info.outputPath(`${name}.png`) });
  const done = page.getByTestId("event-log").locator("li");
  await pass(100);
  // places in the picture of the start view
  const places = { ball: [0.295, 0.749], bicycle: [0.395, 0.78], tree: [0.19, 0.57], door: [0.475, 0.91] } as const;
  await shot("before");
  await page.mouse.click(...at(...places.bicycle));
  await pass(1800);
  await shot("bicycle");
  await page.mouse.click(...at(...places.door));
  await pass(900);
  await shot("door");
  await page.mouse.click(...at(...places.ball));
  await pass(700);
  await shot("ball");
  await page.mouse.move(...at(...places.tree));
  await page.mouse.down();
  await page.mouse.move(...at(places.tree[0] + 0.05, places.tree[1]), { steps: 4 });
  await pass(600);
  await shot("tree-bent");
  await page.mouse.up();
  await pass(1200);
  await shot("tree-leaves");
  await pass(2400);
  await shot("leaves-down");
  const log = (await done.allTextContents()).join();
  // ball, bicycle, and a door of the car
  for (const id of ["prop-7", "prop-6", "prop-1/door"]) {
    expect(log).toContain(id);
  }
});

test("the hose is taken in the hand and tossed", async ({ page }, info) => {
  await page.goto("/viewer?project=example-family-house");
  const canvas = await expectHouse(page);
  await page.waitForLoadState("networkidle");
  const box = await boxOf(canvas);
  const saved = (file: string) =>
    JSON.parse(readFileSync(new URL(`../../defaults/example-family-house/${file}.json`, import.meta.url), "utf8"));
  const scene = buildScene(saved("design"));
  const config = resolveConfig(saved("config"));
  const toy = scene.parts.find(({ play }) => play?.kind === "hose")?.play;
  const line = toy?.kind === "hose" ? toy.line : [];
  const camera = cameraFor(
    viewOf(config.view),
    config.view.frame === "site" ? scene.siteBounds : scene.bounds,
    scene.northDeg,
    box.width / box.height,
    config.responsive,
    scene.allBounds,
  );
  const at = (place: Vec3) => {
    const { x, y } = project(camera, place);
    return [box.x + ((x + 1) / 2) * box.width, box.y + ((1 - y) / 2) * box.height] as const;
  };
  await page.mouse.move(...at(line.at(-1) as Vec3));
  await expect.poll(() => canvas.evaluate((element) => element.style.cursor)).toBe("grab");
  await canvas.screenshot({ path: info.outputPath("before.png") });
  await page.mouse.down();
  await page.mouse.move(...at([1, 0, 12]), { steps: 5 });
  await page.waitForTimeout(1200);
  const held = await canvas.screenshot({ path: info.outputPath("held.png") });
  await page.mouse.move(...at([-3, 0, 12]), { steps: 3 });
  await page.mouse.up();
  await page.waitForTimeout(1500);
  expect((await canvas.screenshot({ path: info.outputPath("tossed.png") })).equals(held)).toBe(false);
});

test("tuner: the house turns by itself after the set time", async ({ page }, info) => {
  await page.goto("/tuner?project=example-cottage");
  const canvas = await expectHouse(page);
  await page.getByTestId("tuner-tab-motion").click();
  await page.getByTestId("tuner-spin").check();
  await page.getByTestId("tuner-spin-delay").fill("1");
  await page.getByTestId("tuner-spin-speed").fill("30");
  await page.screenshot({ path: info.outputPath("motion.png") });
  const still = await canvas.screenshot();
  await page.waitForTimeout(4000);
  expect((await canvas.screenshot({ path: info.outputPath("turned.png") })).equals(still)).toBe(false);
});

test("a floor flies out of the picture and slams back, bricks fall", async ({ page }, info) => {
  await page.goto("/viewer?project=example-family-house");
  const canvas = await expectHouse(page);
  await page.waitForLoadState("networkidle");
  test.slow();
  // from now on time stands still between the pictures
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 60_000);
  const shot = async (name: string, ms: number) => {
    // jumps there and draws only the last frames: each of them takes long without a graphics card
    await page.clock.fastForward(ms);
    await page.clock.runFor(50);
    return canvas.screenshot({ path: info.outputPath(`${name}.png`) });
  };
  const whole = await shot("whole", 50);
  await page.getByTestId("peel-off").click();
  await shot("up-1", 500);
  await shot("up-2", 250);
  // the arrow under the mouse is highlighted
  await page.mouse.move(5, 5);
  const open = await shot("open", 1000);
  await page.getByTestId("peel-off").click();
  await shot("floor-up", 700);
  await shot("floor-gone", 1000);
  await page.getByTestId("peel-back").click();
  await shot("down", 400);
  await shot("slam-1", 180);
  await shot("slam-2", 300);
  await shot("slam-3", 500);
  await shot("slam-4", 900);
  // everything is as it was before
  await page.mouse.move(5, 5);
  await page.clock.fastForward(6000);
  const still = await shot("still", 50);
  // the browser may round the background of the page differently, that is not seen
  const different = await page.evaluate(
    async (pictures) => {
      const [a, b] = await Promise.all(
        pictures.map(async (picture) => {
          const image = new Image();
          image.src = `data:image/png;base64,${picture}`;
          await image.decode();
          const copy = document.createElement("canvas");
          copy.width = image.width;
          copy.height = image.height;
          const context = copy.getContext("2d") as CanvasRenderingContext2D;
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, copy.width, copy.height).data;
        }),
      );
      return a?.reduce((count, value, index) => count + Number(Math.abs(value - (b?.[index] ?? 0)) > 6), 0);
    },
    [open, still].map((picture) => picture.toString("base64")),
  );
  expect(different).toBe(0);
  expect(open.equals(whole)).toBe(false);
});

for (const [name, theme] of [
  ["", { id: "generic" }],
  [" in toy blocks", { id: "blocks" }],
  [" in a white model", { id: "blocks", drawing: "clay" }],
  [" in a line drawing", { id: "generic", drawing: "lines" }],
] as const) {
  test(`doors and windows open with a click${name}`, async ({ page }, info) => {
    test.slow();
    await page.goto("/viewer?project=example-family-house");
    const canvas = await expectHouse(page);
    await page
      .locator("dollhouse-viewer")
      .evaluate(
        (el: HTMLElement & { setConfig(config: object): void }, style) => el.setConfig({ theme: style }),
        theme,
      );
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1000);
    const box = await boxOf(canvas);
    const log = page.getByTestId("event-log").locator("li", { hasText: "dollhouse:opening" });
    const design = (await (
      await page.request.get("/api/dollhouse/projects/example-family-house/design.json")
    ).json()) as { openings: { id: string; type: string }[] };
    const windows = new Set(design.openings.flatMap(({ id, type }) => (type.startsWith("window.") ? [id] : [])));
    const opened = new Set<string>();
    // whatever the hand says it can press on
    for (let y = 0.3; y < 0.85 && opened.size < 4; y += 0.035) {
      for (let x = 0.3; x < 0.7 && opened.size < 4; x += 0.02) {
        await page.mouse.move(box.x + x * box.width, box.y + y * box.height);
        await page.waitForTimeout(40);
        if ((await canvas.evaluate((element) => element.style.cursor)) === "pointer") {
          const before = await log.count();
          await page.mouse.down();
          await page.mouse.up();
          await expect(log).toHaveCount(before + 1);
          const said = (await log.first().textContent()) ?? "";
          if (/"open":false/.test(said)) {
            // the same one again: open it
            await page.mouse.down();
            await page.mouse.up();
          }
          opened.add(/"id":"([^"]+)"/.exec(said)?.[1] ?? said);
          x += 0.05;
        }
      }
    }
    await page.waitForTimeout(1200);
    await canvas.screenshot({ path: info.outputPath("open.png") });
    expect([...opened].filter((id) => windows.has(id)).length).toBeGreaterThan(1);
  });
}

test("plain example: every icon opens the modal of its event, nothing else is loaded", async ({ page }, info) => {
  test.slow();
  await prepareExample();
  const { url, server } = await serveExample(0);
  const missing: string[] = [];
  page.on("response", (response) => void (response.status() >= 400 && missing.push(response.url())));
  // the house is changed by hand as its owner likes: one which turns by itself has no icon standing still
  await page.route(`${url}example/config.json*`, async (route) => {
    const response = await route.fetch();
    const config = (await response.json()) as object;
    await route.fulfill({ response, json: { ...config, motion: { autoRotate: { enabled: false } } } });
  });
  try {
    await page.goto(url);
    await expectHouse(page);
    await page.waitForLoadState("networkidle");
    const { icons } = (await (await page.request.get(`${url}example/design.json`)).json()) as {
      icons: { id: string; event: string; label: string }[];
    };
    for (const { id, event, label } of icons) {
      await page
        .locator("dollhouse-viewer")
        .evaluate((el: HTMLElement & { focusIcon(id: string): boolean }, icon) => el.focusIcon(icon), id);
      await page.getByTestId(`icon-${id}`).click();
      const modal = page.locator(`popover-modal[id="${event}"]`);
      await expect(modal).toHaveAttribute("open", "");
      await expect(modal.locator("dl")).toContainText(event);
      await expect(modal.locator("dl")).toContainText(label);
      if (event === "kitchen.open") {
        await page.waitForTimeout(1500);
        await page.screenshot({ path: info.outputPath("modal.png") });
      }
      // a hand is never so fast: it listens a moment after it is seen
      await expect(async () => {
        await page.keyboard.press("Escape");
        await expect(modal).not.toHaveAttribute("open", "", { timeout: 500 });
      }).toPass({ timeout: 10_000 });
    }
    // the same page inside of the example app
    await page.goto("/example/index.html");
    await expectHouse(page);
    await page.waitForLoadState("networkidle");
    expect(missing).toEqual([]);
  } finally {
    server.close();
  }
});

test("any directory: opened by its path, tuned in place, editor and viewer too", async ({ page }, info) => {
  test.slow();
  const house = mkdtempSync(join(tmpdir(), "A house "));
  cpSync(new URL("../../../example/example", import.meta.url), house, { recursive: true });
  await page.goto("/");
  await page.getByTestId("link-directory").click();
  await page.getByTestId("directory-path").fill("/no/such/place");
  await page.getByTestId("directory-open").click();
  await expect(page.getByTestId("directory-problem")).toContainText("There is no house in /no/such/place");
  await page.screenshot({ path: info.outputPath("problem.png") });
  await page.getByTestId("directory-path").fill(house);
  await page.getByTestId("directory-open").click();
  await expectHouse(page);
  await page.getByTestId("tuner-tab-motion").click();
  await page.getByTestId("tuner-spin").check();
  await page.screenshot({ path: info.outputPath("tuner.png") });
  // leaving at once saves first
  await page.getByTestId("tab-viewer").click();
  await expectHouse(page);
  expect(JSON.parse(readFileSync(join(house, "config.json"), "utf8")).motion.autoRotate.enabled).toBe(true);
  await page.getByTestId("tab-editor").click();
  await expectHouse(page);
  await page.getByTestId("level-name").fill("Ground");
  await page.getByTestId("editor-open-tuner").click();
  await expect(page).toHaveURL(/\/directory\/tuner\?path=/);
  await expectHouse(page);
  expect(readFileSync(join(house, "design.json"), "utf8")).toContain('"name": "Ground"');
  // only for a browser which calls this machine by its own name
  const answer = await page.request.get("/directory", { headers: { Host: "evil.example" } });
  expect(answer.status()).toBe(403);
});

test("kinds of doors and windows: all in one wall, closed and open, chosen in the editor", async ({ page }, info) => {
  test.slow();
  const key = "all-openings";
  const headers = { "X-Dollhouse": "1", "Content-Type": "application/json" };
  await page.request.post("/api/dollhouse/projects", { headers, data: { key, name: "All openings" } });
  const design = (await (await page.request.get("/api/dollhouse/projects/example-empty-plot/design.json")).json()) as {
    levels: { id: string }[];
  };
  const kinds: [type: string, width: number, height: number, sill: number, frame: string][] = [
    ["door.panel", 0.95, 2.1, 0, "upvc-white"],
    ["door.glazed", 0.95, 2.1, 0, "timber"],
    ["door.french", 1.6, 2.1, 0, "upvc-white"],
    ["door.sliding", 2.4, 2.1, 0, "aluminium-anthracite"],
    ["door.garage", 2.5, 2.1, 0, "upvc-white"],
    ["window.casement", 1.2, 1.2, 0.9, "upvc-white"],
    ["window.fixed", 1.4, 1.2, 0.9, "aluminium-anthracite"],
    ["window.sash", 0.9, 1.5, 0.7, "upvc-white"],
    ["window.bay-segment", 2, 1.4, 0.7, "timber"],
  ];
  let offset = 0.5;
  const openings = kinds.map(([type, width, height, sill, frame], index) => {
    const at = offset;
    offset += width + 0.5;
    const host = { roomId: "room-1", edgeId: "b" };
    return { id: `o-${index + 1}`, host, offset: at, width, height, sill, type, frame: `frame.${frame}`, params: {} };
  });
  const corner = (id: string, x: number, z: number) => ({ id, x, z });
  const level = design.levels[0]?.id as string;
  const footprint = [corner("a", 0, 0), corner("b", 0, 4), corner("c", offset, 4), corner("d", offset, 0)];
  const house = { ...design, rooms: [{ id: "room-1", name: "Hall", level, footprint }], openings };
  const saved = await page.request.put(`/api/dollhouse/projects/${key}/design.json`, { headers, data: house });
  expect(await saved.text()).not.toContain("error");

  await page.goto(`/viewer?project=${key}`);
  const canvas = await expectHouse(page);
  await page
    .locator("dollhouse-viewer")
    .evaluate((el: HTMLElement & { setView(view: object): void }) =>
      el.setView({ azimuthDeg: 180, elevationDeg: 12, distance: 0.85, targetOffset: [0, 0, 0] }),
    );
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(800);
  await canvas.screenshot({ path: info.outputPath("closed.png") });
  const box = await boxOf(canvas);
  const log = page.getByTestId("event-log").locator("li", { hasText: '"open":true' });
  const opened = new Set<string>();
  for (let x = 0.03; x < 0.97; x += 0.012) {
    await page.mouse.move(box.x + x * box.width, box.y + box.height * 0.53);
    await page.waitForTimeout(40);
    if ((await canvas.evaluate((element) => element.style.cursor)) === "pointer") {
      const before = opened.size;
      await page.mouse.down();
      await page.mouse.up();
      await page.waitForTimeout(60);
      for (const text of await log.allTextContents()) {
        opened.add(/"id":"([^"]+)"/.exec(text)?.[1] ?? "");
      }
      if (opened.size === before) {
        // it was open already: as it was
        await page.mouse.down();
        await page.mouse.up();
      }
    }
  }
  await page.mouse.move(5, 5);
  await page.waitForTimeout(1200);
  await canvas.screenshot({ path: info.outputPath("open.png") });
  // the long list of events did not stretch the picture
  expect(await boxOf(canvas)).toEqual(box);
  // everything except of the fixed window and the bay
  expect([...opened].sort()).toEqual(["o-1", "o-2", "o-3", "o-4", "o-5", "o-6", "o-8"]);

  await page.goto(`/editor?project=${key}`);
  await expectHouse(page);
  await page.getByTestId("plan-opening:o-1").locator("polygon").click();
  await page.screenshot({ path: info.outputPath("plan.png") });
  await page.getByTestId("opening-kind:door.glazed").check();
  await expect(page.getByTestId("param-columns")).toHaveValue("2");
  await page.getByTestId("opening-frame:frame.timber").check();
  await page.waitForTimeout(600);
  await page.screenshot({ path: info.outputPath("kind.png") });
});

test("birds: put together in the editor, pulled in the picture of the house, seen by a visitor", async ({
  page,
}, info) => {
  test.slow();
  const key = "bird-house";
  const headers = { "X-Dollhouse": "1", "Content-Type": "application/json" };
  const project = `/api/dollhouse/projects/${key}/design.json`;
  await page.request.post("/api/dollhouse/projects", { headers, data: { key, name: "Birds" } });
  const source = await page.request.get("/api/dollhouse/projects/example-cottage/design.json");
  const empty = (await source.json()) as object;
  await page.request.put(project, { headers, data: { ...empty, birds: [] } });
  await page.goto(`/editor?project=${key}`);
  await expectHouse(page);
  await page.getByTestId("layer:birds").click();
  await page.getByTestId("bird-add").click();
  await expect(page.getByTestId("bird-actions").locator("li")).toHaveCount(4);
  await page.getByTestId("bird-action:wait").click();
  await page.getByTestId("bird-seconds").fill("1");
  await page.getByTestId("bird-then:walk").click();
  await expect(page.getByTestId("bird-actions").locator("li")).toHaveCount(5);
  // the last dot in the air before it lands: sideways on the plan, then higher by its arrow in the picture
  await page.getByTestId("bird-action:arrive").click();
  const dot = await boxOf(page.locator('[data-testid^="plan-bird-dot:"]').nth(2));
  const from = { x: dot.x + dot.width / 2, y: dot.y + dot.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x - 12, from.y + 8, { steps: 4 });
  await page.mouse.up();
  const height = page.getByTestId("bird-height");
  const before = Number(await height.inputValue());
  const preview = page.getByTestId("editor-preview");
  const canvas = preview.getByTestId("viewer-canvas");
  await page.waitForTimeout(700);
  const picture = await boxOf(canvas);
  // looked for with the hand: the arrow is the only thing with this cursor
  let arrow: { x: number; y: number } | null = null;
  for (let y = 0.15; y < 0.7 && !arrow; y += 0.025) {
    for (let x = 0.1; x < 0.7 && !arrow; x += 0.025) {
      const at = { x: picture.x + x * picture.width, y: picture.y + y * picture.height };
      await page.mouse.move(at.x, at.y);
      if ((await canvas.evaluate((element) => element.style.cursor)) === "ns-resize") {
        arrow = at;
      }
    }
  }
  expect(arrow).not.toBeNull();
  await page.mouse.down();
  await page.mouse.move(arrow?.x ?? 0, (arrow?.y ?? 0) - 30, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => Number(await height.inputValue())).toBeGreaterThan(before + 0.3);
  await page.screenshot({ path: info.outputPath("editor.png") });
  await page.getByTestId("bird-play").click();
  await expect(page.getByTestId("bird-play")).toHaveAttribute("aria-label", "Stop");
  await expect(page.getByTestId("editor-status")).toHaveAttribute("data-state", "saved");

  const saved = (await (await page.request.get(project)).json()) as { birds: { actions: { type: string }[] }[] };
  expect(saved.birds[0]?.actions.map(({ type }) => type)).toEqual(["arrive", "wait", "walk", "leave"]);
  // a visitor: the picture changes although nobody touches it
  await page.request.put(project, {
    headers,
    data: { ...saved, birds: saved.birds.map((bird) => ({ ...bird, delaySec: 12, size: 5 })) },
  });
  await page.goto(`/viewer?project=${key}`);
  const visitor = await expectHouse(page);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(500);
  const empty_ = await visitor.screenshot();
  const isSame = async () => empty_.equals(await visitor.screenshot({ path: info.outputPath("bird.png") }));
  expect(await isSame(), "nobody is there yet").toBe(true);
  await expect.poll(isSame, { timeout: 30_000, intervals: [1000] }).toBe(false);
});

/** not compared with anything: pictures of whole pages in the report, for looking */
for (const [name, url] of [
  ["projects", "/"],
  ["editor", "/editor?project=example-family-house"],
  ["tuner", "/tuner?project=example-family-house"],
  ["viewer", "/viewer?project=example-semi-detached"],
  ["garden", "/viewer?project=example-family-house"],
  ["showcase-inside", "/viewer?project=tour-10"],
  ["tour-02", "/tour/02"],
  ["tour-04", "/tour/04"],
  ["tour-05", "/tour/05"],
] as const) {
  test(`page for looking: ${name}`, async ({ page }, info) => {
    await page.goto(url);
    if (name === "projects" || name === "tour-04") {
      const pictures = page.locator("img.dh-picture");
      await expect(page.getByTestId("project:example-cottage")).toBeVisible();
      const loaded = (list: Element[]) => list.every((picture) => (picture as HTMLImageElement).naturalWidth > 0);
      await expect.poll(() => pictures.evaluateAll(loaded)).toBe(true);
    } else if (name === "tour-05") {
      // an empty plot: there is nothing to see in the house
      await expect(page.getByTestId("plan")).toBeVisible();
    } else {
      await expectHouse(page);
      await page.waitForLoadState("networkidle");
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

test("bins are opened and pushed around, a hoop hangs on the wall, two more trees", async ({ page }, info) => {
  test.slow();
  const key = "bins";
  const headers = { "X-Dollhouse": "1", "Content-Type": "application/json" };
  await page.request.post("/api/dollhouse/projects", { headers, data: { key, name: "Bins" } });
  const source = await page.request.get("/api/dollhouse/projects/example-family-house/design.json");
  const design = (await source.json()) as Design;
  const thing = (name: string, x: number, z: number, rotationDeg: number, params = {}) => ({
    ...{ id: name.replace(" ", "-"), type: `prop.${name.split(" ")[0]}`, x, z, rotationDeg, pluginVersion: 1, params },
  });
  const house: Design = {
    ...design,
    icons: [],
    site: {
      ...design.site,
      fences: [],
      props: [
        thing("bin blue", 0, 11.6, 180),
        thing("bin brown", 2.5, 11.6, 180, { color: "brown" }),
        thing("bin grey", 5, 11.6, 180, { color: "grey" }),
        // as leanOn() puts it: the surface of this wall is at 9.15
        thing("basketball-hoop wall", 4.5, 9.515, 180),
        thing("basketball-hoop free", 8.2, 11.5, 180, { board: "#8b9096" }),
        thing("tree-cherry", -2.6, 12.6, 0),
        thing("tree-weeping-birch", 12, 12, 0),
      ],
    },
  };
  const saved = await page.request.put(`/api/dollhouse/projects/${key}/design.json`, { headers, data: house });
  expect(saved.ok()).toBe(true);
  await page.goto(`/viewer?project=${key}`);
  const canvas = await expectHouse(page);
  await page.waitForLoadState("networkidle");
  const look = { azimuthDeg: 180, elevationDeg: 24, distance: 0.6, targetOffset: [0.05, -0.3, 0.7] as Vec3 };
  await page
    .locator("dollhouse-viewer")
    .evaluate((el: HTMLElement & { setView(view: object): void }, view) => el.setView(view), look);
  await page.waitForTimeout(500);
  const box = await boxOf(canvas);
  const scene = buildScene(house);
  const config = resolveConfig(
    JSON.parse(readFileSync(new URL("../../defaults/example-family-house/config.json", import.meta.url), "utf8")),
  );
  const camera = cameraFor(
    { ...viewOf(config.view), ...look },
    config.view.frame === "site" ? scene.siteBounds : scene.bounds,
    scene.northDeg,
    box.width / box.height,
    config.responsive,
    scene.allBounds,
  );
  const click = async (x: number, y: number, z: number) => {
    const place = project(camera, [x, y, z]);
    await page.mouse.click(box.x + ((place.x + 1) / 2) * box.width, box.y + ((1 - place.y) / 2) * box.height);
  };
  const shot = async (name: string) => canvas.screenshot({ path: info.outputPath(`${name}.png`) });
  const poked = page.getByTestId("event-log").locator("li", { hasText: "dollhouse:poked" });
  await expectPicture(canvas, "bins.png", info);
  const closed = await shot("closed");
  for (const x of [0, 2.5, 5]) {
    await click(x, 1.05, 11.6);
  }
  await expect(poked).toHaveCount(3);
  await page.waitForTimeout(3000);
  const open = await shot("open");
  expect(open.equals(closed)).toBe(false);
  // pushed away from who looks, and pushed again where they lie: the mess only grows
  for (const x of [0, 2.5, 5]) {
    await click(x, 0.6, 11.9);
  }
  await expect(poked).toHaveCount(6);
  await page.waitForTimeout(450);
  await shot("falling");
  await page.waitForTimeout(5000);
  const fallen = await shot("fallen");
  expect(fallen.equals(open)).toBe(false);
  await page.waitForTimeout(600);
  await shot("later");

  // taken with the hand the house does not turn, the bin goes along and is tossed
  await page.reload();
  await expectHouse(page);
  await page.waitForLoadState("networkidle");
  await page
    .locator("dollhouse-viewer")
    .evaluate((el: HTMLElement & { setView(view: object): void }, view) => el.setView(view), look);
  await page.waitForTimeout(500);
  const pixel = (x: number, y: number, z: number) => {
    const place = project(camera, [x, y, z]);
    return [box.x + ((place.x + 1) / 2) * box.width, box.y + ((1 - place.y) / 2) * box.height] as const;
  };
  const view = () =>
    page
      .locator("dollhouse-viewer")
      .evaluate((el: HTMLElement & { getView(): object }) => JSON.stringify(el.getView()));
  const before = await view();
  await page.mouse.move(...pixel(5, 0.7, 11.9));
  await expect.poll(() => canvas.evaluate((element) => element.style.cursor)).toBe("grab");
  await page.mouse.down();
  await page.mouse.move(...pixel(5, 1.3, 13), { steps: 6 });
  await page.waitForTimeout(700);
  await shot("held");
  await page.mouse.move(...pixel(1, 1.3, 14), { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  await shot("tossed");
  await page.waitForTimeout(4000);
  await shot("landed");
  expect(await view()).toBe(before);
});

test("pipes: led over the walls with clicks, around a corner, joined, split, bent", async ({ page }, info) => {
  test.slow();
  const key = "pipe-house";
  const headers = { "X-Dollhouse": "1", "Content-Type": "application/json" };
  const project = `/api/dollhouse/projects/${key}/design.json`;
  await page.request.post("/api/dollhouse/projects", { headers, data: { key, name: "Pipes" } });
  const source = await page.request.get("/api/dollhouse/projects/example-cottage/design.json");
  const empty = (await source.json()) as Design;
  const plain: Design = { ...empty, icons: [], site: { ...empty.site, props: [], fences: [] } };
  await page.request.put(project, { headers, data: plain });
  const saved = async () => {
    const answer = await page.request.get(project);
    return ((await answer.json()) as Design).drains ?? [];
  };
  await page.goto(`/editor?project=${key}`);
  await expectHouse(page);
  await page.getByTestId("layer:pipes").click();
  await page.getByTestId("view-house").click();
  await page.waitForTimeout(700);
  const canvas = page.getByTestId("editor-preview").getByTestId("viewer-canvas");
  const box = await boxOf(canvas);
  await canvas.screenshot({ path: info.outputPath("before.png") });
  const click = async (x: number, y: number) => {
    await page.mouse.move(box.x + x * box.width, box.y + y * box.height, { steps: 3 });
    await page.waitForTimeout(120);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(150);
  };
  // out of the front wall, down, along, around the corner to the gable, into the ground
  await page.getByTestId("drain-add").click();
  await click(0.5, 0.667);
  await click(0.5, 0.752);
  await click(0.604, 0.79);
  await click(0.674, 0.743);
  await click(0.72, 0.83);
  await page.getByTestId("tool-cancel").click();
  await expect.poll(async () => (await saved())[0]?.runs.length).toBe(4);
  const [first] = await saved();
  expect(first?.points.filter(({ hole }) => hole).length).toBe(2);
  // another one from higher up on the gable is led into its dot: three meet there
  await page.getByTestId("drain-add").click();
  await click(0.7, 0.62);
  await canvas.screenshot({ path: info.outputPath("led.png") });
  const corner = first?.points.find(({ out }) => Math.abs(out[0]) > 0.9);
  await click(0.674, 0.743);
  await expect.poll(async () => (await saved()).map(({ runs }) => runs.length)).toEqual([5]);
  const [joined] = await saved();
  expect(joined?.runs.filter(({ from, to }) => [from, to].includes(corner?.id ?? "")).length).toBe(3);
  await page.screenshot({ path: info.outputPath("editor.png") });

  // twice on a piece: a dot, pulled aside it bends the pipe
  const way = { x: box.x + 0.5 * box.width, y: box.y + 0.705 * box.height };
  await page.mouse.dblclick(way.x, way.y, { delay: 40 });
  await expect.poll(async () => (await saved())[0]?.runs.length).toBe(6);
  const before = (await saved())[0]?.points ?? [];
  await page.mouse.move(way.x, way.y);
  await page.mouse.down();
  await page.mouse.move(way.x - 20, way.y - 6, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => JSON.stringify((await saved())[0]?.points) === JSON.stringify(before)).toBe(false);
  await page.mouse.click(box.x + 8, box.y + box.height - 8);
  await page.waitForTimeout(400);
  await canvas.screenshot({ path: info.outputPath("bent.png") });

  await page.goto(`/viewer?project=${key}`);
  const shown = await expectHouse(page);
  await shown.screenshot({ path: info.outputPath("viewer.png") });
});
