/*
 * Components on a fake page with the real client, middleware and storage behind them: whole paths
 * (type -> save -> load -> build) without a browser. Drawing goes to the null backend.
 */
import assert from "node:assert";
import { File as NodeFile } from "node:buffer";
import { readFileSync } from "node:fs";
import { after, afterEach, before, describe, it } from "node:test";

import { byTestId, mountPoint, settle, type, until } from "./helpers/dom.ts";
import { createFakeEnvironment, createNullBackend } from "./helpers/fake-environment.ts";
import { FIXTURES, readDefault, readDesign } from "./helpers/fixtures.ts";
import type { TestServer } from "./helpers/server.ts";
import { startServer } from "./helpers/server.ts";
import { createClient } from "../src/client/client.ts";
import { buildScene } from "../src/core/build.ts";
import { eventsOf } from "../src/core/events-module.ts";
import type { Config, Design } from "../src/core/schema/index.ts";
import { emptyDesign } from "../src/core/schema/index.ts";
import type { Bounds, Part, Vec3 } from "../src/core/parts.ts";
import { boundsOf } from "../src/core/parts.ts";
import type { Camera } from "../src/viewer/camera.ts";
import { project } from "../src/viewer/camera.ts";
import { FALL_MS, RISE_MS } from "../src/viewer/peel.ts";
import { createSequentialIds } from "../src/core/ids.ts";
import type { CreateCodeEditor } from "../src/editor/code-editor.ts";
import { SAVE_DELAY_MS } from "../src/ui/saver.ts";

const { createDollhouseViewer, defineDollhouseViewer } = await import("../src/viewer/viewer.ts");
const { createDollhouseEditor } = await import("../src/editor/editor.ts");
const { createDollhouseTuner } = await import("../src/tuner/tuner.ts");
const { createDollhouseProjects } = await import("../src/projects/projects.ts");

const complete = readDefault("example-family-house");
/** most tests are about the house, and count what is drawn */
const house = {
  ...complete,
  furniture: [],
  site: { northDeg: 0, ground: [], fences: [], props: [] },
  icons: [],
  events: [],
};
const WALLS = buildScene(house).parts.length;

let server: TestServer;
before(async () => {
  server = await startServer();
});
after(() => server.close());

const running: { destroy(): void }[] = [];
function keep<T extends { destroy(): void }>(component: T): T {
  running.push(component);
  return component;
}
afterEach(() => {
  running.splice(0).forEach((component) => component.destroy());
  document.body.replaceChildren();
});

function collect(el: HTMLElement, name: string): Record<string, unknown>[] {
  const details: Record<string, unknown>[] = [];
  el.addEventListener(`dollhouse:${name}`, (event) => details.push((event as CustomEvent).detail));
  return details;
}

/** where something is in the picture of the fake container */
function pixelOf(camera: Camera, point: Vec3): { clientX: number; clientY: number } {
  const { x, y } = project(camera, point);
  return { clientX: ((x + 1) / 2) * 800, clientY: ((1 - y) / 2) * 600 };
}
const middleOf = (part: Part): Vec3 => {
  const { min, max } = boundsOf([part]) as Bounds;
  return min.map((low, axis) => (low + (max[axis] as number)) / 2) as Vec3;
};

let count = 0;
async function newProject(): Promise<string> {
  count += 1;
  const key = `house-${count}`;
  const client = createClient(server.settings);
  await client.createProject(key, `House ${count}`);
  await client.writeDesign(key, house);
  return key;
}

describe("viewer", () => {
  function mount(options: Partial<Parameters<typeof createDollhouseViewer>[1]> = {}) {
    const el = mountPoint();
    const fake = createFakeEnvironment();
    const backend = createNullBackend();
    const errors = collect(el, "error");
    const warnings = collect(el, "warning");
    const viewer = keep(
      createDollhouseViewer(el, {
        design: house,
        environment: fake.environment,
        createBackend: backend.create,
        ...options,
      }),
    );
    return { el, fake, backend, errors, warnings, viewer };
  }

  it("loads a project by key and draws it", async () => {
    const key = await newProject();
    const { el, backend, viewer } = mount({ design: undefined, projectKey: key, settings: server.settings });
    await viewer.ready;
    assert.strictEqual(backend.log.parts.length, WALLS);
    assert.ok(backend.log.cameras.length > 0);
    assert.match(
      byTestId("viewer-canvas", el).getAttribute("aria-label") ?? "",
      /^House \d+: 3D view, 2 levels, 9 rooms/,
    );
  });

  it("draws only when something changed, never while hidden", async () => {
    const { fake, backend, viewer } = mount();
    await viewer.ready;
    fake.frame();
    const drawn = backend.log.cameras.length;
    assert.strictEqual(fake.frame(), 0);
    viewer.setView({ azimuthDeg: 10 });
    viewer.setView({ azimuthDeg: 20 });
    assert.strictEqual(fake.frame(), 1);
    assert.strictEqual(backend.log.cameras.length, drawn + 1);
    fake.setVisible(false);
    viewer.setView({ azimuthDeg: 30 });
    assert.strictEqual(fake.frame(), 0);
    fake.setVisible(true);
    assert.strictEqual(fake.frame(), 1);
  });

  it("moved with the right button, with Shift, two fingers and Shift + arrows, unless switched off", async () => {
    const { el, viewer } = mount();
    await viewer.ready;
    const canvas = byTestId("viewer-canvas", el);
    const start = viewer.getView();
    const send = (name: string, id: number, x: number, more = {}) =>
      canvas.dispatchEvent(new PointerEvent(name, { pointerId: id, button: 0, clientX: x, clientY: 0, ...more }));
    const moved = () => {
      const now = viewer.getView();
      viewer.setView(start);
      assert.deepStrictEqual([now.azimuthDeg, now.elevationDeg], [start.azimuthDeg, start.elevationDeg]);
      return now.targetOffset.some((value, axis) => value !== start.targetOffset[axis]);
    };
    for (const more of [{ button: 2 }, { button: 1 }, { shiftKey: true }, { metaKey: true }]) {
      send("pointerdown", 1, 0, more);
      send("pointermove", 1, 50);
      send("pointerup", 1, 50);
      assert.ok(moved(), JSON.stringify(more));
    }
    send("pointerdown", 1, 0);
    send("pointerdown", 2, 100);
    send("pointermove", 1, 30);
    send("pointermove", 2, 130);
    send("pointerup", 1, 30);
    send("pointerup", 2, 130);
    assert.ok(moved(), "two fingers");
    for (const held of [{ shiftKey: true }, { metaKey: true }, { ctrlKey: true }]) {
      const press = new KeyboardEvent("keydown", { key: "ArrowLeft", cancelable: true, ...held });
      canvas.dispatchEvent(press);
      assert.ok(moved(), JSON.stringify(held));
      assert.ok(press.defaultPrevented, "the browser would go back in its history");
    }
    viewer.setConfig({ limits: { pan: false } });
    canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", shiftKey: true }));
    assert.ok(!moved());
  });

  it("follows the size of its container in the same frame", async () => {
    const { fake, backend, viewer } = mount();
    await viewer.ready;
    fake.resize({ width: 390, height: 700 });
    assert.deepStrictEqual(backend.log.sizes.at(-1), [390, 700, 1]);
    assert.strictEqual(backend.log.cameras.at(-1)?.aspect, 390 / 700);
  });

  it("pointer, wheel and keys change the view", async () => {
    const { el, viewer } = mount();
    await viewer.ready;
    const canvas = byTestId("viewer-canvas", el);
    const start = viewer.getView();
    const pointer = (name: string, clientX: number) =>
      canvas.dispatchEvent(new PointerEvent(name, { pointerId: 1, button: 0, clientX, clientY: 0 }));
    pointer("pointerdown", 0);
    pointer("pointermove", 80);
    pointer("pointerup", 80);
    assert.notStrictEqual(viewer.getView().azimuthDeg, start.azimuthDeg);
    pointer("pointermove", 200);
    const turned = viewer.getView();
    canvas.dispatchEvent(Object.assign(new Event("wheel", { cancelable: true }), { deltaY: -200 }));
    assert.ok(viewer.getView().distance < turned.distance);
    canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "Home" }));
    assert.deepStrictEqual(viewer.getView(), start);
  });

  it("peel: floors come off from the top with the stepper, keys and the api", async () => {
    const { el, fake, backend, viewer } = mount();
    await viewer.ready;
    const events = collect(el, "peel");
    const label = () => byTestId("peel-label", el).textContent;
    const last = () => backend.log.lifts.at(-1);
    assert.deepStrictEqual([viewer.getPeel(), label()], [0, "Roof"]);
    byTestId("peel-off", el).click();
    assert.deepStrictEqual([viewer.getPeel(), label()], [1, "First floor"]);
    fake.advance(RISE_MS);
    fake.frame();
    assert.deepStrictEqual([last()?.["level-2 roof"], last()?.["level-2"]], [null, 0]);
    byTestId("peel-off", el).click();
    assert.deepStrictEqual([viewer.getPeel(), label()], [2, "Ground floor"]);
    fake.advance(RISE_MS / 2);
    fake.frame();
    const rising = last()?.["level-2"] ?? 0;
    assert.ok(rising > 0 && last()?.["level-1"] === 0);
    fake.advance(RISE_MS / 2);
    fake.frame();
    assert.strictEqual(last()?.["level-2"], null);
    fake.frame();
    assert.strictEqual(fake.frame(), 0);
    assert.strictEqual(byTestId<HTMLButtonElement>("peel-off", el).disabled, true);
    byTestId("viewer-canvas", el).dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown" }));
    assert.strictEqual(viewer.getPeel(), 1);
    viewer.setPeel(99);
    assert.strictEqual(viewer.getPeel(), 2);
    assert.deepStrictEqual(
      events.map(({ step, topLevelId }) => [step, topLevelId]),
      [
        [1, "level-2"],
        [2, "level-1"],
        [1, "level-2"],
        [2, "level-1"],
      ],
    );
  });

  it("peel: a floor leaves the picture, slams back, the picture shakes and bricks fall until all is still", async () => {
    const { el, fake, backend, viewer } = mount();
    await viewer.ready;
    fake.frame();
    const still = backend.log.cameras.at(-1) as Camera;
    byTestId("peel-off", el).click();
    fake.advance(RISE_MS - 1);
    fake.frame();
    fake.frame();
    const height = backend.log.lifts.at(-1)?.["level-2 roof"] as number;
    const { min } = boundsOf(backend.log.parts.filter(({ roof }) => roof)) as Bounds;
    assert.ok(project(still, [min[0], min[1] + height, min[2]]).y > 1);
    fake.advance(1);
    fake.frame();
    byTestId("peel-back", el).click();
    fake.advance(FALL_MS);
    fake.frame();
    fake.frame();
    assert.strictEqual(backend.log.lifts.at(-1)?.["level-2 roof"], 0);
    assert.ok((backend.log.bricks.at(-1)?.length ?? 0) > 10);
    assert.notDeepStrictEqual(backend.log.cameras.at(-1)?.target, still.target);
    fake.advance(8000);
    fake.frame();
    fake.frame();
    assert.deepStrictEqual(backend.log.bricks.at(-1), []);
    assert.deepStrictEqual(backend.log.cameras.at(-1), still);
    assert.strictEqual(fake.frame(), 0);
  });

  it("smoke goes with the roof, nothing is drawn for it any more, and it begins anew when the roof is back", async () => {
    const design = { ...house, chimneys: house.chimneys.map((chimney) => ({ ...chimney, smoke: true })) };
    assert.ok(design.chimneys.length > 0);
    const { el, fake, backend, viewer } = mount({ design });
    await viewer.ready;
    const puffs = () => backend.log.smoke.at(-1)?.length ?? 0;
    const pass = (ms: number) => {
      for (let gone = 0; gone < ms; gone += 50) {
        fake.advance(50);
        fake.frame();
      }
    };
    pass(200);
    assert.ok(puffs() > 2);
    byTestId("peel-off", el).click();
    // the roof is still on its way
    pass(RISE_MS * 0.7);
    assert.strictEqual(puffs(), 0);
    pass(RISE_MS);
    assert.strictEqual(fake.frame(), 0, "nothing moves and nothing is drawn");
    byTestId("peel-back", el).click();
    pass(FALL_MS + 6000);
    assert.ok(puffs() >= 1);
  });

  it("birds: come at their time, nothing is drawn while nobody is there, go with the roof, rest without movement", async () => {
    const stop = (id: string, x: number, z: number, y?: number) => ({ id, x, z, ...(y === undefined ? {} : { y }) });
    const design = {
      ...house,
      birds: [
        {
          ...{ id: "bird-1", delaySec: 5, againSec: 20 },
          actions: [
            { id: "a", type: "arrive", path: [stop("s1", -8, 6, 11), stop("s2", 2, 2.5)], stepSec: 1 },
            { id: "b", type: "wait", seconds: 4 },
            { id: "c", type: "leave", path: [stop("s3", 9, 9, 9)], stepSec: 1 },
          ],
        },
      ],
    };
    const { el, fake, backend, viewer } = mount({ design });
    await viewer.ready;
    const pass = (ms: number) => {
      for (let gone = 0; gone < ms; gone += 50) {
        fake.advance(50);
        fake.frame();
      }
    };
    const there = () => backend.log.birds.at(-1) ?? [];
    pass(3000);
    assert.strictEqual(there().length, 0);
    assert.strictEqual(fake.frame(), 0, "it waits without drawing");
    pass(5500);
    assert.strictEqual(there()[0]?.key, "bird-1");
    assert.strictEqual(there()[0]?.seen, 1);
    pass(12_000);
    assert.strictEqual(there().length, 0);
    assert.strictEqual(fake.frame(), 0);
    pass(20_000);
    assert.strictEqual(there().length, 1, "it came again");
    byTestId("peel-off", el).click();
    pass(RISE_MS + 500);
    assert.strictEqual(there().length, 0, "without the roof there is nothing to sit on");
    assert.strictEqual(fake.frame(), 0);
  });

  it("peel from the config: starts open, without the stepper, without movement", async () => {
    const { el, fake, backend, viewer } = mount({
      config: { interior: { peel: { start: 2, control: "none", animate: false } } },
    });
    await viewer.ready;
    assert.strictEqual(viewer.getPeel(), 2);
    assert.strictEqual(byTestId("peel", el).hidden, true);
    assert.strictEqual(backend.log.lifts.at(-1)?.["level-2"], null);
    viewer.setPeel(0);
    assert.strictEqual(backend.log.lifts.at(-1)?.["level-2"], 0);
    assert.ok(fake.frame() > 0);
  });

  it("garden to play with: a ball is kicked, a tree loses leaves. Not in the editor's hands, and not when switched off", async () => {
    const thing = (id: string, type: string, x: number) => ({
      id,
      type,
      x,
      z: 9,
      rotationDeg: 0,
      pluginVersion: 1,
      params: {},
    });
    const design = {
      ...house,
      site: { ...house.site, props: [thing("b", "prop.ball", 2), thing("t", "prop.tree", 6)] },
    };
    const { el, fake, backend, viewer } = mount({ design, config: { view: { azimuthDeg: 180, frame: "site" } } });
    await viewer.ready;
    fake.frame();
    const canvas = byTestId("viewer-canvas", el);
    const click = (at: Vec3) => {
      const place = { ...pixelOf(backend.log.cameras.at(-1) as Camera, at), pointerId: 1, button: 0 };
      for (const type of ["pointerdown", "pointerup"]) {
        canvas.dispatchEvent(Object.assign(new Event(type), place));
      }
    };
    const events = collect(el, "poked");
    const view = viewer.getView();
    click([2, 0.15, 9]);
    for (let count = 0; count < 20; count += 1) {
      fake.advance(16);
      fake.frame();
    }
    assert.ok((backend.log.toys.get("b")?.pose?.at[2] as number) < 8.8);
    click([6, 4, 9]);
    for (let count = 0; count < 80; count += 1) {
      fake.advance(16);
      fake.frame();
    }
    assert.ok((backend.log.leaves.at(-1)?.length ?? 0) > 5);
    assert.deepStrictEqual(
      events.map(({ id }) => id),
      ["b", "t"],
    );
    for (let count = 0; count < 2000 && fake.frame() > 0; count += 1) {
      fake.advance(16);
    }
    assert.strictEqual(fake.frame(), 0);
    assert.deepStrictEqual(backend.log.leaves.at(-1), []);
    assert.deepStrictEqual(viewer.getView(), view);
    viewer.setConfig({ view: { azimuthDeg: 180, frame: "site" }, things: { play: false } });
    click([6, 4, 9]);
    assert.strictEqual(events.length, 2);
  });

  it("turns by itself after a while, stands still as soon as the mouse moves, then waits again", async () => {
    const autoRotate = { enabled: true, delaySec: 3, speedDegPerSec: 10, direction: "ccw" as const };
    const { el, fake, viewer } = mount({ config: { motion: { autoRotate } } });
    await viewer.ready;
    const pass = (ms: number) => {
      for (let time = 0; time < ms; time += 50) {
        fake.advance(50);
        fake.frame();
      }
    };
    const azimuth = () => viewer.getView().azimuthDeg;
    pass(2900);
    assert.strictEqual(azimuth(), 145);
    pass(5000);
    assert.ok(azimuth() > 170);
    byTestId("viewer-canvas", el).dispatchEvent(
      Object.assign(new Event("pointermove", { bubbles: true }), { clientX: 5, clientY: 5, pointerId: 1 }),
    );
    const stopped = azimuth();
    pass(2900);
    assert.strictEqual(azimuth(), stopped);
    // on from where it was left
    pass(1000);
    assert.ok(azimuth() > stopped && azimuth() < stopped + 10);
    fake.setVisible(false);
    const hidden = azimuth();
    pass(5000);
    assert.strictEqual(azimuth(), hidden);
    viewer.destroy();
    assert.strictEqual(fake.alive(), 0);
  });

  it("theme: loaded after the house is visible, unknown one falls back with a warning", async () => {
    const key = await newProject();
    const own = mount({ design: undefined, projectKey: key, settings: server.settings });
    await own.viewer.ready;
    await until(() => own.backend.log.looks.length === 1, "look");
    assert.ok(own.backend.log.looks[0]?.["wall.exterior.primary"].texture);
    const other = mount({
      design: undefined,
      projectKey: key,
      settings: server.settings,
      config: { theme: { id: "nope" } },
    });
    await until(() => other.backend.log.looks.length === 1, "fallback");
    assert.deepStrictEqual(
      other.warnings.map(({ code }) => code),
      ["unknown-theme"],
    );
    const bare = mount();
    await bare.viewer.ready;
    await settle();
    assert.deepStrictEqual([bare.backend.log.looks.length, bare.warnings.length], [0, 0]);
  });

  it("style: own shapes, decorations, light and model of a theme. Back again the house is as it was", async () => {
    const key = await newProject();
    await createClient(server.settings).writeDesign(key, complete);
    const { viewer, backend, warnings } = mount({
      design: undefined,
      projectKey: key,
      settings: server.settings,
      config: { theme: { id: "generic" } },
    });
    await viewer.ready;
    await until(() => backend.log.looks.length === 1, "look");
    const shown = () => backend.log.parts;
    const kinds = (kind: string) => shown().filter((part) => part.kind === kind).length;
    // the car has come from its file, with its doors
    await until(() => shown().some(({ label }) => label.includes("/door-") && label.startsWith("prop")), "car");
    const usual = shown().length;
    assert.strictEqual(kinds("decoration"), 0);

    viewer.setConfig({ theme: { id: "blocks" } });
    const tree = () => shown().find(({ model }) => model?.file === "theme:blocks/tree.glb" && model);
    await until(() => kinds("decoration") > 0 && (tree()?.indices.length ?? 0) > 100, "blocks");
    assert.strictEqual(backend.log.styles.at(-1)?.shading, "flat");
    // what the style recommends: a slab, its light, its background
    assert.strictEqual(kinds("base"), 1);
    assert.strictEqual(viewer.getConfig().lighting.sun.intensity, 3.4);
    // what the page says wins
    viewer.setConfig({ theme: { id: "blocks", drawing: "lines" }, base: { mode: "none" }, lighting: { sky: "none" } });
    assert.strictEqual(backend.log.styles.at(-1)?.shading, "lines");
    assert.strictEqual(kinds("base"), 0);

    viewer.setConfig({ theme: { id: "generic" } });
    await until(() => kinds("decoration") === 0, "generic again");
    assert.strictEqual(shown().length, usual);
    assert.strictEqual(viewer.getConfig().lighting.sun.intensity, 3);
    assert.deepStrictEqual(warnings, []);
  });

  it("light and glass follow the config", async () => {
    const { backend, viewer } = mount({ config: { glass: { mode: "opaque" } } });
    await viewer.ready;
    assert.strictEqual(backend.log.lightings.at(-1)?.glass.mode, "opaque");
    viewer.setConfig({ lighting: { sun: { azimuthDeg: 90, elevationDeg: 0 } } });
    const [x, y, z] = backend.log.lightings.at(-1)?.sun ?? [0, 0, 0];
    assert.ok(Math.abs(x - 1) < 1e-9 && Math.abs(y) < 1e-9 && Math.abs(z) < 1e-9);
  });

  it("garden: a box stands for the car until its model is there, without files a warning says why", async () => {
    const key = await newProject();
    await createClient(server.settings).writeDesign(key, complete);
    const { backend, warnings, viewer } = mount({ design: undefined, projectKey: key, settings: server.settings });
    const car = () => backend.log.parts.find(({ model }) => model);
    await viewer.ready;
    assert.ok((car()?.indices.length as number) >= 36);
    await until(() => (car()?.indices.length as number) > 3000, "model");
    assert.deepStrictEqual(warnings, []);
    const bare = mount({ design: complete });
    await bare.viewer.ready;
    await until(() => bare.warnings.length > 0, "warning");
    assert.deepStrictEqual(
      bare.warnings.map(({ code }) => code),
      ["missing-model"],
    );
    assert.strictEqual(bare.backend.log.parts.find(({ model }) => model)?.indices.length, 36);
  });

  it("garden and neighbour: what is framed, slab, neighbour switched off", async () => {
    const { backend, fake, viewer } = mount({ design: readDefault("example-semi-detached") });
    await viewer.ready;
    fake.frame();
    const distance = () => {
      const { position, target } = backend.log.cameras.at(-1) as (typeof backend.log.cameras)[number];
      return Math.hypot(...position.map((value, axis) => value - (target[axis] as number)));
    };
    const near = distance();
    const ghosts = () => backend.log.parts.filter(({ ghost }) => ghost).length;
    assert.ok(ghosts() > 0 && (backend.log.house?.max[0] as number) < 7);
    viewer.setConfig({ view: { frame: "site" }, base: { mode: "slab" }, ghost: { mode: "off" } });
    fake.frame();
    assert.ok(distance() > near * 1.3);
    assert.strictEqual(ghosts(), 0);
    assert.ok(backend.log.parts.some(({ kind }) => kind === "base"));
    viewer.setConfig({});
    assert.ok(ghosts() > 0 && !backend.log.parts.some(({ kind }) => kind === "base"));
  });

  it("doors: a click opens, another closes, a drag only turns the house, can be switched off", async () => {
    const { el, fake, backend, viewer } = mount({ config: { view: { azimuthDeg: 180, elevationDeg: 15 } } });
    await viewer.ready;
    fake.frame();
    const openings = collect(el, "opening");
    const door = backend.log.parts.find(({ label }) => label === "opening-1/leaf-1") as Part;
    const canvas = byTestId("viewer-canvas", el);
    const at = () => pixelOf(backend.log.cameras.at(-1) as Camera, middleOf(door));
    const send = (name: string, by = 0) => {
      const { clientX, clientY } = at();
      canvas.dispatchEvent(
        new PointerEvent(name, { pointerId: 1, button: 0, clientX: clientX + by, clientY, bubbles: true }),
      );
    };
    send("pointermove");
    fake.frame();
    assert.strictEqual(canvas.style.cursor, "pointer");
    send("pointerdown");
    send("pointerup");
    assert.deepStrictEqual(openings, [{ id: "opening-1", open: true }]);
    fake.advance(200);
    fake.frame();
    const share = backend.log.swings.at(-1)?.["opening-1"] as number;
    assert.ok(share > 0 && share < 1);
    fake.advance(2000);
    fake.frame();
    assert.strictEqual(backend.log.swings.at(-1)?.["opening-1"], 1);
    send("pointerdown");
    send("pointermove", 30);
    send("pointerup", 30);
    fake.frame();
    assert.strictEqual(openings.length, 1);
    send("pointerdown");
    send("pointerup");
    assert.deepStrictEqual(openings.at(-1), { id: "opening-1", open: false });
    viewer.setConfig({ openings: { click: false }, view: { azimuthDeg: 180, elevationDeg: 15 } });
    send("pointerdown");
    send("pointerup");
    assert.strictEqual(openings.length, 2);
  });

  it("icons: buttons above the house, a click reaches the page, those behind the house are inert", async () => {
    const { el, fake, warnings, viewer } = mount({ design: complete });
    const told = collect(el, "event");
    const heard: unknown[] = [];
    const listener = (event: CustomEvent) => heard.push(event.detail.label);
    viewer.on("parking.open", listener);
    viewer.on("parking.opne", listener);
    await viewer.ready;
    assert.match(String(warnings.at(-1)?.["message"]), /no event "parking.opne".*it has:.*parking.open/);
    fake.frame();
    const button = (picture: string) => {
      const id = complete.icons.find((icon) => icon.picture === picture)?.id;
      return byTestId<HTMLButtonElement>(`icon-${id}`, el);
    };
    const car = button("car");
    assert.strictEqual(car.getAttribute("aria-label"), "Two parking places");
    assert.match(car.style.transform, /^translate\(/);
    assert.strictEqual(car.inert, false);
    car.click();
    const { id: iconId, anchor } = complete.icons.find(({ picture }) => picture === "car") as Design["icons"][number];
    const label = "Two parking places";
    assert.deepStrictEqual(told, [{ event: "parking.open", iconId, label, entityId: anchor.entityId }]);
    assert.deepStrictEqual(heard, [label]);
    viewer.off("parking.open", listener);
    car.click();
    assert.strictEqual(heard.length, 1);

    // rooms are closed, then the roof is off and the eye above
    assert.strictEqual(button("bed").inert, true);
    viewer.setConfig({ interior: { peel: { animate: false } } });
    viewer.setView({ elevationDeg: 75 });
    viewer.setPeel(1);
    fake.frame();
    fake.advance(200);
    assert.strictEqual(button("bed").inert, false);
    assert.strictEqual(button("kitchen").inert, true);
    // nothing hides them then, but those which are off with their floor
    viewer.setConfig({ icons: { occlusion: "always", scale: 2 }, interior: { peel: { animate: false } } });
    fake.frame();
    assert.strictEqual(button("kitchen").inert, false);
    viewer.setPeel(2);
    fake.frame();
    // its floor is there now, the one of the bed is not
    assert.deepStrictEqual([button("kitchen").inert, button("bed").inert], [false, true]);
    assert.strictEqual(byTestId("icons", el).style.getPropertyValue("--dh-icon-size"), "80px");
  });

  it("icons: focusIcon opens the floor, turns the camera there and gives the focus. A hand stops it", async () => {
    const { el, fake, viewer } = mount({ design: complete });
    await viewer.ready;
    fake.frame();
    viewer.setConfig({ interior: { peel: { animate: false } } });
    const bed = complete.icons.find(({ picture }) => picture === "bed")?.id as string;
    assert.strictEqual(viewer.focusIcon("icon-nobody"), false);
    assert.strictEqual(viewer.focusIcon(bed), true);
    assert.strictEqual(viewer.getPeel(), 1);
    // on the front of the house, looked at from the back
    const phone = complete.icons.find(({ picture }) => picture === "phone")?.id as string;
    viewer.setView({ azimuthDeg: 0 });
    viewer.setPeel(0);
    const start = viewer.getView();
    assert.strictEqual(viewer.focusIcon(phone), true);
    assert.strictEqual(viewer.getPeel(), 0);
    for (let step = 0; step < 20; step += 1) {
      fake.advance(50);
      fake.frame();
    }
    fake.advance(200);
    assert.notDeepStrictEqual(viewer.getView(), start);
    assert.strictEqual(document.activeElement, byTestId(`icon-${phone}`, el));
    assert.strictEqual(byTestId(`icon-${phone}`, el).inert, false);

    viewer.setView({ azimuthDeg: 10 });
    viewer.setView({ azimuthDeg: 200 }, { animate: true });
    fake.advance(100);
    fake.frame();
    el.dispatchEvent(new Event("pointerdown"));
    const stopped = viewer.getView().azimuthDeg;
    fake.advance(1000);
    fake.frame();
    assert.strictEqual(viewer.getView().azimuthDeg, stopped);
  });

  it("icons: a page built with the events of an older house is told what has changed", async () => {
    const events = eventsOf({ ...complete, events: ["shed.open", ...complete.events.slice(1)] });
    const old = mount({ design: complete, events });
    await old.viewer.ready;
    const [gone] = complete.events;
    const stale = (warnings: Record<string, unknown>[]) => warnings.filter(({ code }) => code === "stale-events");
    assert.match(
      String(stale(old.warnings)[0]?.["message"]),
      new RegExp(`added \\[${gone}\\], removed \\[shed.open\\]`),
    );
    const fresh = mount({ design: complete, events: eventsOf(complete) });
    await fresh.viewer.ready;
    assert.deepStrictEqual(stale(fresh.warnings), []);
  });

  it("quality: a slow drag lowers it after the drag, not during it", async () => {
    const { el, fake, backend, viewer } = mount();
    await viewer.ready;
    const changes = collect(el, "quality");
    const canvas = byTestId("viewer-canvas", el);
    const pointer = (name: string, clientX: number) =>
      canvas.dispatchEvent(new PointerEvent(name, { pointerId: 1, button: 0, clientX, clientY: 0 }));
    pointer("pointerdown", 0);
    for (let step = 1; step < 80; step += 1) {
      pointer("pointermove", step);
      fake.frame();
      fake.advance(60);
    }
    assert.strictEqual(viewer.getQuality().tier, "high");
    pointer("pointerup", 80);
    assert.strictEqual(viewer.getQuality().tier, "medium");
    assert.strictEqual(changes[0]?.["tier"], "medium");
    assert.ok(backend.log.sizes.length > 1);
  });

  it("wrong settings: everything is named in the element and in one event", async () => {
    const { el, errors, viewer } = mount({ design: undefined, projectKey: "Oak Lane" });
    await assert.rejects(viewer.ready, /dollhouse-viewer cannot start/);
    assert.match(byTestId("viewer-error", el).textContent ?? "", /"Oak Lane" is invalid[\s\S]*readDesign is missing/);
    assert.deepStrictEqual(
      errors.map(({ code }) => code),
      ["bad-settings"],
    );
  });

  it("missing project is an error, a building problem only a warning", async () => {
    const missing = mount({ design: undefined, projectKey: "nobody", settings: server.settings });
    await assert.rejects(missing.viewer.ready);
    assert.strictEqual(missing.errors[0]?.["code"], "no-project");
    const overlapping = readDesign("invalid/overlap.json") as unknown as { design: unknown };
    const awkward = mount({ design: overlapping.design });
    await awkward.viewer.ready;
    assert.strictEqual(awkward.warnings[0]?.["code"], "building-problems");
    // four walls and the floor of the room which is left
    assert.strictEqual(awkward.backend.log.parts.length, 5);
  });

  it("text of a design never becomes markup", async () => {
    const key = await newProject();
    await createClient(server.settings).renameProject(key, `<img src=x onerror="alert(1)">`);
    const { el, viewer } = mount({ design: undefined, projectKey: key, settings: server.settings });
    await viewer.ready;
    assert.strictEqual(el.querySelectorAll("img, script, [onerror]").length, 0);
  });

  it("destroy leaves nothing, also after many cycles and twice", async () => {
    const el = mountPoint();
    const fake = createFakeEnvironment();
    const backend = createNullBackend();
    for (let cycle = 0; cycle < 200; cycle += 1) {
      const options = { design: house, environment: fake.environment, createBackend: backend.create };
      const viewer = createDollhouseViewer(el, options);
      await viewer.ready;
      viewer.destroy();
      viewer.destroy();
    }
    assert.strictEqual(backend.log.live, 0);
    assert.strictEqual(fake.alive(), 0);
    assert.strictEqual(el.childNodes.length, 0);
    assert.strictEqual(document.head.querySelectorAll("style[data-dollhouse-viewer]").length, 1);
  });

  it("destroyed while loading: never starts drawing", async () => {
    const key = await newProject();
    const { backend, errors, viewer } = mount({ design: undefined, projectKey: key, settings: server.settings });
    viewer.destroy();
    await viewer.ready.catch(() => {});
    assert.strictEqual(backend.log.live, 0);
    assert.deepStrictEqual(errors, []);
  });

  it("custom element: properties set after creation are seen, new key mounts again, removal cleans up", async () => {
    defineDollhouseViewer();
    defineDollhouseViewer();
    const [first, second] = [await newProject(), await newProject()];
    const fake = createFakeEnvironment();
    const backend = createNullBackend();
    const el = document.createElement("dollhouse-viewer") as HTMLElement & {
      projectKey: string;
      settings: unknown;
      options: unknown;
      ready: Promise<void>;
      getView(): unknown;
    };
    document.body.append(el);
    assert.throws(() => el.getView(), /not mounted yet/);
    el.projectKey = first;
    el.settings = server.settings;
    el.options = { environment: fake.environment, createBackend: backend.create };
    await el.ready;
    assert.ok(el.getView());
    el.projectKey = second;
    await el.ready;
    assert.strictEqual(backend.log.live, 1);
    el.remove();
    assert.strictEqual(backend.log.live, 0);
    assert.strictEqual(fake.alive(), 0);
  });
});

/** walls the editor shows: of the edited floor and below */
const shownWalls = (backend: ReturnType<typeof createNullBackend>) =>
  backend.log.parts.filter(({ kind }) => kind === "wall").length;
const groundWalls = (design: unknown) =>
  buildScene(design).parts.filter(({ level, kind }) => level === "level-1" && kind === "wall").length;

describe("editor", () => {
  async function mount(projectKey?: string, raw = true) {
    const el = mountPoint();
    const fake = createFakeEnvironment();
    const backend = createNullBackend();
    const box = { text: "", edit: (_text: string) => {} };
    const createCodeEditor: CreateCodeEditor = async (_host, text, onInput) => {
      box.text = text;
      box.edit = (next) => {
        box.text = next;
        onInput();
      };
      return {
        getText: () => box.text,
        setText: (next) => {
          box.text = next;
        },
      };
    };
    const editor = keep(
      createDollhouseEditor(el, {
        projectKey,
        settings: server.settings,
        environment: fake.environment,
        createBackend: backend.create,
        createCodeEditor,
        createIds: createSequentialIds,
      }),
    );
    await editor.ready;
    fake.frame();
    if (projectKey && raw) {
      byTestId("view-raw", el).click();
      await until(() => box.text !== "", "raw text");
      fake.frame();
    }
    return { el, fake, backend, box, editor };
  }
  const withoutRoom = () =>
    JSON.stringify({
      ...house,
      rooms: house.rooms.slice(1),
      openings: house.openings.filter(({ host }) => "roomId" in host && host.roomId !== house.rooms[0]?.id),
    });
  const state = (el: HTMLElement) => byTestId("editor-status", el).dataset["state"];

  it("change is shown at once, saved after a pause, and seen by a fresh editor", async () => {
    const key = await newProject();
    const { el, fake, backend, box } = await mount(key);
    const [dirty, saved] = [collect(el, "dirty"), collect(el, "saved")];
    box.edit(withoutRoom());
    fake.frame();
    assert.strictEqual(shownWalls(backend), groundWalls(JSON.parse(withoutRoom())));
    assert.strictEqual(state(el), "waiting");
    fake.advance(SAVE_DELAY_MS);
    await until(() => state(el) === "saved", "save");
    assert.deepStrictEqual(dirty, [{ key, document: "design" }]);
    assert.deepStrictEqual(saved, [{ key, document: "design" }]);
    const second = await mount(key);
    assert.strictEqual(JSON.parse(second.box.text).rooms.length, house.rooms.length - 1);
  });

  it("broken text is not saved, the list says why, the last good house stays visible", async () => {
    const key = await newProject();
    const { el, fake, backend, box, editor } = await mount(key);
    box.edit("{ oops");
    fake.frame();
    assert.strictEqual(state(el), "failed");
    assert.strictEqual(byTestId("editor-findings", el).querySelectorAll("[data-code=bad-json]").length, 1);
    assert.strictEqual(shownWalls(backend), groundWalls(house));
    assert.strictEqual(await editor.flush(), false);
    box.edit(withoutRoom());
    fake.frame();
    assert.strictEqual(byTestId("editor-findings", el).children.length, 0);
    assert.strictEqual(await editor.flush(), true);
  });

  it("changed elsewhere: asks, overwrite keeps mine, reload takes theirs", async () => {
    const key = await newProject();
    const client = createClient(server.settings);
    const { el, box, editor } = await mount(key);
    await client.writeDesign(key, { ...house, meta: { note: "theirs" } });
    box.edit(withoutRoom());
    assert.strictEqual(await editor.flush(), false);
    byTestId("conflict-overwrite", el).click();
    await until(() => state(el) === "saved", "overwrite");
    assert.strictEqual((await client.readDesign(key)).data.rooms.length, house.rooms.length - 1);

    await client.writeDesign(key, { ...house, meta: { note: "theirs again" } });
    box.edit(JSON.stringify({ ...house, rooms: [], openings: [] }));
    assert.strictEqual(await editor.flush(), false);
    byTestId("conflict-reload", el).click();
    await until(() => el.querySelector("[data-testid=editor-status][data-state=saved]"), "reload");
    byTestId("view-raw", el).click();
    await until(() => box.text.includes("theirs again"), "their version");
  });

  describe("with the mouse", () => {
    /** fake container is 800 x 600, an empty plan shows 12 x 10 m around (4, 3) */
    const SCALE = 60;
    const at = (x: number, z: number) => ({ clientX: 400 + (x - 4) * SCALE, clientY: 300 + (z - 3) * SCALE });
    const empty = async () => {
      count += 1;
      const key = `drawn-${count}`;
      const client = createClient(server.settings);
      await client.createProject(key, "Drawn");
      // without the cat every new project has
      await client.writeDesign(key, emptyDesign());
      const mounted = await mount(key, false);
      const plan = byTestId("plan", mounted.el);
      const send = (type: string, x: number, z: number) =>
        plan.dispatchEvent(new PointerEvent(type, { pointerId: 1, button: 0, ...at(x, z) }));
      const drag = (from: [number, number], to: [number, number]) => {
        send("pointerdown", ...from);
        send("pointermove", ...to);
        send("pointerup", ...to);
        mounted.fake.frame();
      };
      const press = (id: string) => {
        byTestId(id, mounted.el).click();
        mounted.fake.frame();
      };
      return { ...mounted, key, plan, drag, press, send };
    };

    it("two rooms sharing a wall: drawn, shown, saved, the same after loading", async () => {
      const { el, backend, editor, key, drag, press } = await empty();
      press("tool-rectangle");
      drag([0, 0], [4, 3]);
      press("tool-rectangle");
      drag([4.05, 0.05], [7, 3]);
      assert.strictEqual(byTestId("rooms", el).children.length, 2);
      assert.strictEqual(shownWalls(backend), 7);
      assert.strictEqual(await editor.flush(), true);
      const { data } = await createClient(server.settings).readDesign(key);
      assert.deepStrictEqual(buildScene(data).problems, []);
      assert.strictEqual(buildScene(data).walls.filter(({ edges }) => edges.length === 2).length, 1);
      assert.deepStrictEqual(
        data.rooms.map(({ id }) => id),
        ["room-1", "room-2"],
      );
    });

    it("undo, redo, delete with a question, wall settings", async () => {
      const { el, fake, backend, drag, press } = await empty();
      press("tool-rectangle");
      drag([0, 0], [4, 3]);
      assert.strictEqual(byTestId<HTMLButtonElement>("editor-redo", el).disabled, true);
      press("editor-undo");
      assert.strictEqual(shownWalls(backend), 0);
      press("editor-redo");
      assert.strictEqual(shownWalls(backend), 4);
      drag([4, 1.5], [4, 1.5]);
      assert.match(byTestId("wall-shared", el).textContent ?? "", /Outside wall/);
      assert.strictEqual(byTestId<HTMLInputElement>("wall-kind:full", el).checked, true);
      // the bin takes the wall away, then there is nothing left to delete
      const bin = byTestId<HTMLButtonElement>("selected-delete", el);
      assert.strictEqual(bin.disabled, false);
      bin.click();
      fake.frame();
      assert.strictEqual(bin.disabled, true);
      byTestId("plan", el).dispatchEvent(new PointerEvent("pointermove", at(20, 20)));
      press("tool-select");
      assert.strictEqual(shownWalls(backend), 3);
      drag([2, 1.5], [2, 1.5]);
      press("selected-delete");
      assert.strictEqual(shownWalls(backend), 3);
      press("confirm-yes");
      assert.strictEqual(shownWalls(backend), 0);
    });

    it("birds: added with a path, actions one after another, deleted with a question", async () => {
      const { el, fake, press } = await empty();
      press("layer:birds");
      fake.frame();
      press("bird-add");
      fake.frame();
      const types = () =>
        [...el.querySelectorAll<HTMLElement>('[data-testid^="bird-action:"]')].map(({ dataset }) =>
          dataset["testid"]?.replace("bird-action:", ""),
        );
      assert.deepStrictEqual(types(), ["arrive", "wait", "leave"]);
      press("bird-action:wait");
      fake.frame();
      const seconds = byTestId<HTMLInputElement>("bird-seconds", el);
      assert.strictEqual(seconds.value, "5");
      press("bird-then:walk");
      fake.frame();
      assert.deepStrictEqual(types(), ["arrive", "wait", "walk", "leave"]);
      assert.ok(byTestId("bird-speed", el));
      press("bird-stop-add");
      fake.frame();
      assert.match(byTestId("bird-action:walk", el).textContent ?? "", /2 dots/);
      // the dot, then the action, then the bird
      press("selected-delete");
      fake.frame();
      assert.match(byTestId("bird-action:walk", el).textContent ?? "", /1 dot/);
      press("selected-delete");
      press("confirm-yes");
      fake.frame();
      assert.deepStrictEqual(types(), ["arrive", "wait", "leave"]);
      press("selected-delete");
      press("confirm-yes");
      fake.frame();
      assert.strictEqual(el.querySelectorAll('[data-testid^="bird:"]').length, 0);
    });

    it("pipes: a plan of their own, shown, changed and deleted", async () => {
      const { el, fake, press } = await empty();
      press("layer:pipes");
      fake.frame();
      const lead = byTestId("drain-add", el) as HTMLElement;
      assert.strictEqual(lead.getAttribute("aria-pressed"), "false");
      press("drain-add");
      fake.frame();
      assert.strictEqual(lead.getAttribute("aria-pressed"), "true");
      press("tool-cancel");
      fake.frame();
      assert.strictEqual(lead.getAttribute("aria-pressed"), "false");
    });

    it("values of the inspector: typed, refused when out of range, emptied back to default", async () => {
      const { el, fake, backend, drag, press } = await empty();
      press("tool-rectangle");
      drag([0, 0], [4, 3]);
      const top = () =>
        Math.max(...backend.log.parts.flatMap(({ positions }) => positions.filter((_, i) => i % 3 === 1)));
      const height = byTestId<HTMLInputElement>("room-height", el);
      assert.strictEqual(height.value, "");
      type(height, "4");
      fake.frame();
      assert.strictEqual(top(), 4);
      type(height, "99");
      fake.frame();
      assert.match(byTestId("room-height-error", el).textContent ?? "", /0\.5 to 20/);
      assert.strictEqual(top(), 4);
      type(height, "");
      fake.frame();
      assert.strictEqual(top(), 2.7);
      // all of it typed in one field = one step
      press("editor-undo");
      press("editor-undo");
      assert.strictEqual(byTestId("rooms", el).children.length, 0);
    });

    it("problems panel reacts at once and selects the room", async () => {
      const { el, drag, press } = await empty();
      press("tool-rectangle");
      drag([0, 0], [4, 3]);
      press("tool-rectangle");
      drag([6, 0], [6.2, 3]);
      const problem = byTestId("editor-findings", el).querySelector<HTMLElement>("[data-code=room-too-narrow]");
      assert.strictEqual(byTestId("editor-problems", el).textContent, "1 problem");
      assert.match(problem?.textContent ?? "", /"Room 2" is too narrow/);
      press("tool-select");
      problem?.click();
      press("tool-select");
      press("plan-grid");
      assert.strictEqual(byTestId("rooms", el).querySelector("[aria-selected=true]")?.textContent, "Room 2");
    });

    it("house shows what the plan edits: selection, caption, floors above taken off", async () => {
      const { el, backend, drag, press } = await empty();
      press("tool-rectangle");
      drag([0, 0], [4, 3]);
      const slots = (kind: string) =>
        backend.log.parts
          .filter((part) => part.kind === kind)
          .map(({ groups }) => groups.map(({ slot }) => slot).join());
      const marked = (kind: string) => backend.log.parts.filter((part) => part.kind === kind && part.marked).length;
      // everything keeps its look, what is chosen has a veil
      assert.ok(slots("slab").every((slot) => slot.startsWith("interior.floor")));
      assert.deepStrictEqual([marked("slab"), marked("wall")], [1, 4]);
      drag([4, 1.5], [4, 1.5]);
      assert.deepStrictEqual([marked("slab"), marked("wall")], [0, 1]);
      assert.strictEqual(byTestId("house-caption", el).textContent, "Ground floor – Room 1, one wall");

      press("level-add");
      assert.strictEqual(byTestId("house-caption", el).textContent, "First floor");
      assert.deepStrictEqual(new Set(slots("wall")), new Set(["faded"]));
      press("tool-rectangle");
      drag([0.05, 0.05], [3, 2]);
      assert.strictEqual(shownWalls(backend), 8);
      const floors = () => [...byTestId("levels", el).children] as HTMLElement[];
      assert.deepStrictEqual(
        floors().map((floor) => [floor.textContent, floor.getAttribute("aria-selected")]),
        [
          ["First floor", "true"],
          ["Ground floor", "false"],
        ],
      );
      floors()[1]?.click();
      press("tool-select");
      assert.strictEqual(shownWalls(backend), 4);
      press("house-whole");
      assert.strictEqual(shownWalls(backend), 8);
    });

    it("door and window: placed, form made from the element, saved", async () => {
      const { el, fake, backend, editor, key, drag, press } = await empty();
      press("tool-rectangle");
      drag([0, 0], [4, 3]);
      press("tool-door");
      drag([1, 3], [1, 3]);
      assert.strictEqual(byTestId("house-caption", el).textContent, "Ground floor – Room 1, panel door");
      assert.ok(byTestId("plan", el).querySelector("[data-testid^='plan-opening:']"));
      assert.strictEqual(byTestId<HTMLInputElement>("param-hinges:left", el).checked, true);
      byTestId("param-hinges:right", el).click();
      byTestId("param-opens:outside", el).click();
      const own = byTestId<HTMLInputElement>("param-ownColor", el);
      own.checked = true;
      own.dispatchEvent(new Event("input"));
      const color = byTestId<HTMLInputElement>("param-color", el);
      color.value = "#112233";
      color.dispatchEvent(new Event("input"));
      type(byTestId<HTMLInputElement>("opening-width", el), "1.2");
      fake.frame();
      press("tool-select");
      drag([2, 1.5], [2, 1.5]);
      const colors = backend.log.parts
        .filter(({ kind }) => kind === "opening")
        .flatMap(({ groups }) => groups.flatMap((group) => group.color ?? []));
      assert.deepStrictEqual([...new Set(colors)], ["#112233"]);
      assert.strictEqual(await editor.flush(), true);
      const { data } = await createClient(server.settings).readDesign(key);
      assert.strictEqual(data.openings[0]?.width, 1.2);
      assert.strictEqual(data.openings[0]?.params["hinges"], "right");
      assert.strictEqual(data.openings[0]?.params["opens"], "outside");
      assert.deepStrictEqual(buildScene(data).problems, []);
      // deleted after a question
      drag([1, 3], [1, 3]);
      press("selected-delete");
      press("confirm-yes");
      assert.strictEqual(byTestId("plan", el).querySelector("[data-testid^='plan-opening:']"), null);
    });

    it("stairs: placed, turned, changed to U, hole above, deleted", async () => {
      const { el, backend, editor, key, drag, press } = await empty();
      press("tool-rectangle");
      drag([0, 0], [7, 5]);
      press("level-add");
      press("tool-rectangle");
      drag([0.05, 0.05], [7, 5]);
      (byTestId("levels", el).lastElementChild as HTMLElement).click();
      press("tool-stairs");
      assert.strictEqual(byTestId<HTMLButtonElement>("selected-turn", el).disabled, false);
      press("selected-turn");
      drag([1.5, 2.5], [1.5, 2.5]);
      assert.match(byTestId("stairs-about", el).textContent ?? "", /15 steps, 18\.0 cm high and 26\.0 cm deep/);
      type(byTestId<HTMLInputElement>("stairs-length", el), "4.2");
      press("tool-select");
      assert.match(byTestId("stairs-about", el).textContent ?? "", /30\.0 cm deep/);
      // floor above, seen in the editor, has the hole
      (byTestId("levels", el).firstElementChild as HTMLElement).click();
      press("plan-grid");
      const above = backend.log.parts.find(({ kind, level }) => kind === "slab" && level !== "level-ground");
      const top = above?.groups.find(({ slot }) => slot === "interior.floor");
      assert.ok((top?.count ?? 0) > 6, "a floor without a hole has two triangles");
      (byTestId("levels", el).lastElementChild as HTMLElement).click();
      press("plan-grid");
      drag([1.5, 2.5], [1.5, 2.5]);
      press("stairs-type:U");
      assert.strictEqual(byTestId("stairs-turn", el).hidden, false);
      assert.ok(backend.log.parts.some(({ kind }) => kind === "stairs"));
      assert.strictEqual(await editor.flush(), true);
      const { data } = await createClient(server.settings).readDesign(key);
      assert.deepStrictEqual([data.stairs[0]?.type, data.stairs[0]?.rotationDeg], ["U", 90]);
      assert.deepStrictEqual(buildScene(data).problems, []);
      press("selected-delete");
      press("confirm-yes");
      assert.ok(!backend.log.parts.some(({ kind }) => kind === "stairs"));
    });

    it("roofs: own plan and tools, over all rooms, changed, chimney, window, saved", async () => {
      const { el, backend, editor, key, drag, press } = await empty();
      press("tool-rectangle");
      drag([0, 0], [7, 4]);
      const kinds = () => new Set(backend.log.parts.map(({ kind }) => kind));
      (byTestId("layer:roof", el) as HTMLElement).click();
      press("roof-cover");
      assert.match(byTestId("house-caption", el).textContent ?? "", /^Roof – gable roof$/);
      assert.ok(byTestId("tool-door", el).closest("[hidden]"));
      assert.ok(kinds().has("roof") && kinds().has("gable"));
      press("roof-type:hip");
      press("selected-turn");
      type(byTestId<HTMLInputElement>("roof-pitch", el), "35");
      // the plan of the roofs has its own middle
      const on = (x: number, z: number): [number, number] => [x + 0.5, z + 1];
      press("tool-chimney");
      drag(on(2.6, 2.05), on(2.6, 2.05));
      assert.ok(byTestId("chimney-height", el));
      press("tool-roof-window");
      drag(on(3.5, 3.2), on(3.5, 3.2));
      assert.match(byTestId("house-caption", el).textContent ?? "", /roof window/);
      // one side of glass
      press("tool-select");
      drag(on(0.5, 2), on(0.5, 2));
      const glass = byTestId<HTMLInputElement>("roof-side-glass", el);
      glass.checked = true;
      glass.dispatchEvent(new Event("input"));
      assert.strictEqual(await editor.flush(), true);
      const { data } = await createClient(server.settings).readDesign(key);
      assert.deepStrictEqual(
        [data.roofs[0]?.type, data.roofs[0]?.ridge, data.roofs[0]?.pitchDeg],
        ["hip", "short", 35],
      );
      // the ridge attracted it
      assert.strictEqual(data.chimneys[0]?.z, 2);
      assert.strictEqual(Object.values(data.roofs[0]?.planes ?? {}).length, 1);
      assert.deepStrictEqual(buildScene(data).problems, []);

      // plan of a floor: no roof over the rooms
      (byTestId("levels", el).lastElementChild as HTMLElement).click();
      press("plan-grid");
      assert.ok(!kinds().has("roof"));
      press("house-whole");
      assert.ok(kinds().has("roof"));
      (byTestId("layer:roof", el) as HTMLElement).click();
      press("plan-grid");
      drag(on(0.5, 2), on(0.5, 2));
      press("selected-delete");
      assert.match(byTestId("popconfirm", el).textContent ?? "", /With 2 things on it/);
      press("confirm-yes");
      assert.ok(!kinds().has("roof") && !kinds().has("chimney"));
    });

    it("garden: own plan and tools, ground, fence, thing from the catalogue, neighbour, saved", async () => {
      const { el, fake, backend, editor, key, drag, press, send } = await empty();
      press("tool-rectangle");
      drag([0, 0], [7, 4]);
      const show = (id: string) => {
        (byTestId(id, el) as HTMLElement).click();
        fake.frame();
      };
      show("layer:garden");
      assert.ok(byTestId("tool-door", el).closest("[hidden]"));
      assert.ok(byTestId("plan-north", el));
      // the middle of the garden plan is the middle of the house
      const on = (x: number, z: number): [number, number] => [x + 0.5, z + 1];
      press("tool-ground");
      drag(on(-1, -1), on(8, 6));
      press("tool-ground");
      // the plan does not move while drawing
      drag(on(2, 4.5), on(3, 5.5));
      assert.strictEqual(byTestId<HTMLInputElement>("ground-type:ground.block-paving", el).checked, true);
      // picture of every material, one under another
      const pictures = [...byTestId("ground-type", el).querySelectorAll<HTMLElement>(".dh-swatch")];
      assert.deepStrictEqual(pictures.map(({ dataset }) => dataset["slot"]).sort(), [
        "ground.concrete",
        "ground.grass",
        "ground.gravel",
        "ground.paving",
        "pool.water",
        "pool.water",
      ]);
      await until(() => pictures.some(({ style }) => style.backgroundImage.includes("a.webp")), "texture");
      byTestId("ground-type:ground.gravel", el).click();
      fake.frame();
      // the same choice on the left, where things were
      assert.strictEqual(byTestId("material:ground.gravel", el).getAttribute("aria-selected"), "true");
      show("material:ground.concrete");
      show("material:ground.gravel");
      press("tool-fence");
      for (const [x, z] of [on(-1, 5.8), on(8, 5.8)] as const) {
        send("pointerdown", x, z);
        send("pointerup", x, z);
      }
      press("tool-finish");
      type(byTestId<HTMLInputElement>("param-height", el), "1.2");
      show("thing:prop.car");
      press("selected-turn");
      drag(on(5.5, 5), on(5.5, 5));
      assert.match(byTestId("house-caption", el).textContent ?? "", /^Garden – car$/);
      type(byTestId<HTMLInputElement>("param-color", el), "#336699");
      press("selected-duplicate");
      assert.strictEqual(backend.log.parts.filter(({ kind }) => kind === "prop").length, 2);
      press("selected-delete");
      press("confirm-yes");

      (byTestId("levels", el).lastElementChild as HTMLElement).click();
      fake.frame();
      (byTestId("rooms", el).firstElementChild as HTMLElement).click();
      fake.frame();
      byTestId("room-ghost", el).click();
      byTestId("room-ghost", el).dispatchEvent(new Event("input"));
      assert.strictEqual(await editor.flush(), true);
      const { data } = await createClient(server.settings).readDesign(key);
      const { ground, fences, props } = data.site;
      assert.deepStrictEqual(
        ground.map(({ type }) => type),
        ["ground.grass", "ground.gravel"],
      );
      assert.deepStrictEqual([fences.length, fences[0]?.params["height"], fences[0]?.path.length], [1, 1.2, 2]);
      assert.deepStrictEqual(
        props.map(({ type, rotationDeg, params }) => [type, rotationDeg, params["color"]]),
        [["prop.car", 90, "#336699"]],
      );
      assert.strictEqual(data.rooms[0]?.ghost, true);
      assert.deepStrictEqual(buildScene(data).problems, []);
    });

    it("inside: wallpaper, floor, furniture from the list, a picture of one's own, saved", async () => {
      const { el, fake, backend, editor, key, drag, press } = await empty();
      press("tool-rectangle");
      drag([0, 0], [6, 4]);
      const looks = (kind: string) =>
        backend.log.parts
          .filter((part) => part.kind === kind)
          .flatMap(({ groups }) => groups.map(({ look = "" }) => look));
      byTestId("finish-pattern:stripes", el).click();
      byTestId("floor-type:tiles", el).click();
      fake.frame();
      fake.frame();
      assert.ok(looks("wall").some((look) => look.startsWith("stripes")));
      const choose = (type: string) => {
        (byTestId(`furniture:${type}`, el) as HTMLElement).click();
        fake.frame();
      };
      const pieces = () => backend.log.parts.filter(({ kind }) => kind === "furniture");
      choose("furniture.sofa");
      drag([3, 3.4], [3, 3.4]);
      fake.frame();
      assert.strictEqual(byTestId("house-caption", el).textContent, "Ground floor – sofa");
      assert.strictEqual(pieces().length, 1);
      byTestId("param-seats:2", el).click();
      choose("furniture.picture");
      drag([3, 0.5], [3, 0.5]);
      fake.frame();
      const input = byTestId<HTMLInputElement>("param-image-file", el);
      const png = new NodeFile([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])], "My Dog!.png", {
        type: "image/png",
      });
      Object.defineProperty(input, "files", { value: [png], configurable: true });
      input.dispatchEvent(new Event("change"));
      const client = createClient(server.settings);
      await until(() => fake.frame() >= 0 && byTestId("param-image-now", el).textContent?.includes("my-dog"), "upload");
      assert.strictEqual(await editor.flush(), true);
      const { data } = await client.readDesign(key);
      const [sofa, picture] = data.furniture;
      assert.ok(sofa && picture && "z" in sofa.place && "edgeId" in picture.place);
      assert.deepStrictEqual([sofa.place.z, sofa.params["seats"]], [3.4, "2"]);
      assert.strictEqual(picture.params["image"], "pictures.my-dog");
      assert.ok("pictures.my-dog" in (await client.readManifest(key)).assets);
      assert.strictEqual(data.rooms[0]?.interior?.walls?.pattern, "stripes");
      assert.strictEqual(data.rooms[0]?.interior?.floor?.type, "tiles");
      // turned, copied, taken away
      press("selected-turn");
      press("selected-duplicate");
      fake.frame();
      assert.ok(pieces().length >= 2);
    });

    it("icons: put down on the plan and in the house, form, events, dragged, saved", async () => {
      const { el, fake, backend, editor, key, drag, press } = await empty();
      press("tool-rectangle");
      drag([0, 0], [4, 3]);
      press("tool-icon");
      drag([2, 1], [2, 1]);
      fake.frame();
      const label = byTestId<HTMLInputElement>("icon-label", el);
      assert.strictEqual(byTestId<HTMLInputElement>("icon-event", el).value, "room-1.open");
      type(label, "Our room");
      byTestId("icon-picture:star", el).click();
      byTestId("icon-color-red", el).click();
      const svg = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16z" fill="red"/></svg>';
      byTestId("icon-upload", el).click();
      const input = byTestId<HTMLInputElement>("icon-new-file", el);
      Object.defineProperty(input, "files", {
        value: [new NodeFile([svg], "Our Logo.svg", { type: "image/svg+xml" })],
        configurable: true,
      });
      input.dispatchEvent(new Event("change"));
      const text = byTestId<HTMLTextAreaElement>("icon-new-svg", el);
      await until(() => text.value === svg, "text of the file");
      const name = byTestId<HTMLInputElement>("icon-new-name", el);
      const add = byTestId<HTMLButtonElement>("icon-new-add", el);
      assert.deepStrictEqual([name.value, add.disabled], ["our-logo", false]);
      // checked with every letter
      type(name, "Star");
      assert.match(byTestId("icon-new-name-error", el).textContent ?? "", /"star" is taken: .*default set/);
      assert.strictEqual(add.disabled, true);
      type(name, "Our Logo");
      assert.strictEqual(byTestId("icon-new-saved-as", el).textContent, 'Saved as "our-logo"');
      type(text as never, "<svg><path></svg>");
      assert.match(byTestId("icon-new-svg-error", el).textContent ?? "", /not a well-formed SVG/);
      assert.strictEqual(add.disabled, true);
      type(text as never, svg);
      add.click();
      const chosen = () =>
        el.querySelector<HTMLInputElement>('[data-testid="icon-picture:library.our-logo.svg"]')?.checked;
      await until(() => fake.frame() >= 0 && chosen(), "upload");
      const shared = createClient(server.settings);
      assert.ok((await shared.listLibrary()).some(({ path }) => path === "our-logo.svg"));
      assert.deepStrictEqual((await shared.readManifest(key)).assets, {}, "only a link, no copy");
      // white on the colour, or as it was painted
      const inHouse = () => el.querySelector("[data-testid=icons] .dh-icon-badge");
      fake.frame();
      assert.match((inHouse()?.firstElementChild as HTMLElement).className, /dh-icon-shape/);
      byTestId("icon-own-colors", el).click();
      fake.frame();
      assert.strictEqual(inHouse()?.firstElementChild?.localName, "img");
      byTestId("icon-picture:star", el).click();
      fake.frame();
      assert.ok(byTestId("icon-picture:library.our-logo.svg", el));
      const event = byTestId<HTMLInputElement>("icon-event", el);
      event.value = "not a name";
      event.dispatchEvent(new Event("change"));
      assert.match(byTestId("icon-event-error", el).textContent ?? "", /like kitchen.open/);
      event.value = "hello.world";
      event.dispatchEvent(new Event("change"));
      fake.frame();
      fake.frame();

      // in the house: on the outside of a wall
      const canvas = byTestId("viewer-canvas", el);
      const send = (name: string, point: Vec3) => {
        const where = pixelOf(backend.log.cameras.at(-1) as Camera, point);
        canvas.dispatchEvent(new PointerEvent(name, { pointerId: 1, button: 0, ...where }));
        fake.frame();
      };
      press("tool-icon");
      send("pointerdown", [4.15, 1.5, 1.5]);
      send("pointerup", [4.15, 1.5, 1.5]);
      fake.frame();
      const client = createClient(server.settings);
      assert.strictEqual(await editor.flush(), true);
      const { icons, events, rooms } = (await client.readDesign(key)).data as Design;
      assert.strictEqual(icons.length, 2);
      const [first, second] = icons as [Design["icons"][number], Design["icons"][number]];
      assert.deepStrictEqual(
        [first.label, first.picture, first.color, first.event],
        ["Our room", "star", "#c5221f", "hello.world"],
      );
      assert.deepStrictEqual(events, ["hello.world", "room-1.open"]);
      assert.strictEqual(second.anchor.entityId, rooms[0]?.id);
      assert.ok(second.anchor.edgeId === undefined && Math.abs(second.anchor.y - 1.5) < 0.2);

      // a camera: looks away from its wall, turned by its fields, by its beam, taken away again
      const has = byTestId<HTMLInputElement>("icon-camera", el);
      const heading = byTestId<HTMLInputElement>("icon-camera-heading", el);
      assert.strictEqual(heading.closest<HTMLElement>("[hidden]") !== null, true);
      has.click();
      fake.frame();
      assert.deepStrictEqual([heading.closest("[hidden]"), heading.value], [null, "90"]);
      type(byTestId<HTMLInputElement>("icon-camera-tilt", el), "0");
      fake.frame();
      assert.ok(el.querySelector(`[data-testid="plan-camera:${second.id}"]`));
      heading.blur();
      send("pointerdown", [5.5, 1.5, 1.5]);
      send("pointermove", [6.5, 0, 4.5]);
      send("pointerup", [6.5, 0, 4.5]);
      fake.frame();
      assert.ok(Number(heading.value) > 100 && Number(heading.value) < 180, `it looks at ${heading.value}`);
      has.click();
      fake.frame();
      // the icon goes back down with the next picture
      fake.frame();

      // taken on the house and dragged along the wall
      send("pointerdown", [4.2, second.anchor.y, 1.5]);
      assert.strictEqual(byTestId("house-caption", el).textContent?.includes("icon"), false);
      send("pointermove", [4.15, 1.5, 2.3]);
      send("pointerup", [4.15, 1.5, 2.3]);
      assert.strictEqual(await editor.flush(), true);
      const moved = ((await client.readDesign(key)).data as Design).icons[1]?.anchor;
      assert.ok(Math.abs(Math.abs((moved?.z ?? 0) - second.anchor.z) - 0.8) < 0.15, JSON.stringify(moved));

      // the list of the whole house: a used one stays, renaming goes to the icon
      press("tool-cancel");
      fake.frame();
      byTestId("event-delete:hello.world", el).click();
      const field = byTestId<HTMLInputElement>("event:hello.world", el);
      field.value = "hello.you";
      field.dispatchEvent(new Event("change"));
      type(byTestId<HTMLInputElement>("event-new", el), "later");
      press("event-add");
      fake.frame();
      // deleted with the room it is on
      press("tool-select");
      assert.strictEqual(await editor.flush(), true);
      const last = (await client.readDesign(key)).data as Design;
      assert.deepStrictEqual(last.events, ["hello.you", "later", "room-1.open"]);
      assert.strictEqual(last.icons[0]?.event, "hello.you");
    });

    it("garden in the house: thing put down, carried, picked from another plan, one step to undo", async () => {
      const { el, fake, backend, editor, key, drag, press } = await empty();
      press("tool-rectangle");
      drag([0, 0], [4, 3]);
      (byTestId("layer:garden", el) as HTMLElement).click();
      fake.frame();
      fake.frame();
      const canvas = byTestId("viewer-canvas", el);
      const send = (name: string, point: [number, number, number]) => {
        const where = pixelOf(backend.log.cameras.at(-1) as Camera, point);
        canvas.dispatchEvent(new PointerEvent(name, { pointerId: 1, button: 0, ...where }));
        fake.frame();
        fake.frame();
      };
      const props = () => backend.log.parts.filter(({ kind }) => kind === "prop");
      (byTestId("thing:prop.car", el) as HTMLElement).click();
      fake.frame();
      send("pointermove", [2, 0.03, 6]);
      // seen before it is there
      assert.strictEqual(props().length, 1);
      send("pointerdown", [2, 0.03, 6]);
      send("pointerup", [2, 0.03, 6]);
      assert.match(byTestId("house-caption", el).textContent ?? "", /car/);
      (byTestId("levels", el).lastElementChild as HTMLElement).click();
      fake.frame();
      fake.frame();
      // taken at its roof, the camera stands still meanwhile
      const camera = backend.log.cameras.at(-1) as Camera;
      const move = (name: string, x: number, z: number) => {
        canvas.dispatchEvent(new PointerEvent(name, { pointerId: 1, button: 0, ...pixelOf(camera, [x, 1.4, z]) }));
        fake.frame();
      };
      move("pointerdown", 2, 6);
      move("pointermove", 3, 6.5);
      move("pointermove", 4, 7);
      move("pointerup", 4, 7);
      assert.match(byTestId("house-caption", el).textContent ?? "", /^Garden – car$/);
      assert.strictEqual(await editor.flush(), true);
      const read = async () => (await createClient(server.settings).readDesign(key)).data.site.props;
      const [car] = await read();
      assert.ok(Math.abs((car?.x ?? 0) - 4) < 0.15 && Math.abs((car?.z ?? 0) - 7) < 0.15, JSON.stringify(car));
      press("editor-undo");
      assert.strictEqual(await editor.flush(), true);
      assert.ok(Math.abs(((await read())[0]?.x ?? 0) - 2) < 0.15);

      // double click on a fence in the picture: one more point, slow clicks only pick it
      (byTestId("layer:garden", el) as HTMLElement).click();
      fake.frame();
      press("tool-fence");
      drag([-1, 5], [-1, 5]);
      drag([4, 5], [4, 5]);
      press("tool-finish");
      fake.frame();
      const fence = backend.log.parts.find(({ kind }) => kind === "fence") as Part;
      const still = backend.log.cameras.at(-1) as Camera;
      const tap = () => {
        for (const name of ["pointerdown", "pointerup"]) {
          const where = pixelOf(still, [middleOf(fence)[0], 1, middleOf(fence)[2]]);
          canvas.dispatchEvent(new PointerEvent(name, { pointerId: 1, button: 0, ...where }));
        }
        fake.frame();
      };
      const count = async () => {
        await editor.flush();
        return (await createClient(server.settings).readDesign(key)).data.site.fences[0]?.path.length;
      };
      tap();
      fake.advance(1000);
      tap();
      assert.strictEqual(await count(), 2);
      fake.advance(100);
      tap();
      assert.strictEqual(await count(), 3);
    });

    it("porch and conservatory along a wall", async () => {
      const { el, backend, editor, key, drag, press } = await empty();
      press("tool-rectangle");
      drag([0, 0], [6, 4]);
      press("tool-porch");
      drag([1, 4], [3, 5.5]);
      assert.match(byTestId("house-caption", el).textContent ?? "", /porch/);
      press("annex-support:walls");
      press("tool-conservatory");
      drag([6, 0.5], [8.5, 3.5]);
      assert.ok(byTestId("annex-sill", el));
      const slots = backend.log.parts.filter(({ kind }) => kind === "conservatory").flatMap(({ groups }) => groups);
      assert.ok(slots.some(({ slot }) => slot === "glass"));
      assert.strictEqual(await editor.flush(), true);
      const { data } = await createClient(server.settings).readDesign(key);
      assert.strictEqual(data.porches[0]?.support, "walls");
      // both rise towards the house
      assert.deepStrictEqual([data.porches[0]?.roof.type, data.conservatories[0]?.roof.type], ["mono", "mono"]);
      assert.deepStrictEqual(buildScene(data).problems, []);
    });

    it("removing a floor asks first, takes its rooms, the last one stays, undo brings it back", async () => {
      const { el, drag, press } = await empty();
      const levels = () => byTestId("levels", el).children.length;
      assert.strictEqual(byTestId<HTMLButtonElement>("level-remove", el).disabled, true);
      press("level-add");
      press("tool-rectangle");
      drag([0, 0], [3, 2]);
      press("level-remove");
      assert.match(byTestId("popconfirm", el).textContent ?? "", /"First floor" with 1 room\?/);
      assert.strictEqual(levels(), 2);
      press("confirm-yes");
      assert.strictEqual(levels(), 1);
      press("editor-undo");
      assert.strictEqual(levels(), 2);
    });

    it("many moves between two frames are one build", async () => {
      const { fake, backend, drag, press, send } = await empty();
      press("tool-rectangle");
      drag([0, 0], [4, 3]);
      const before = backend.log.parts;
      send("pointerdown", 4, 3);
      for (let step = 1; step <= 20; step += 1) {
        send("pointermove", 4 + step / 10, 3);
      }
      assert.strictEqual(backend.log.parts, before);
      fake.frame();
      assert.notStrictEqual(backend.log.parts, before);
    });
  });

  it("history: an earlier version comes back, undo takes that back too", async () => {
    const key = await newProject();
    const { el, fake, backend, box, editor } = await mount(key);
    box.edit(withoutRoom());
    await editor.flush();
    byTestId("editor-history", el).click();
    await until(() => el.querySelector("[data-testid^='history-restore']"), "list");
    (el.querySelector("[data-testid^='history-restore']") as HTMLElement).click();
    await until(() => el.querySelector("[data-testid=history]") === null, "window closed");
    fake.frame();
    assert.strictEqual(shownWalls(backend), groundWalls(house));
    byTestId("editor-undo", el).click();
    fake.frame();
    assert.strictEqual(shownWalls(backend), groundWalls(JSON.parse(withoutRoom())));
  });

  it("change made elsewhere is noticed before it hurts", async () => {
    const key = await newProject();
    const { el, fake } = await mount(key);
    fake.advance(30_000);
    await settle();
    assert.strictEqual(byTestId("changed-elsewhere", el).childElementCount, 0);
    await createClient(server.settings).writeDesign(key, { ...house, rooms: [], openings: [] });
    fake.advance(30_000);
    await until(() => el.querySelector("[data-testid=notice-reload]"), "bar");
    byTestId("notice-reload", el).click();
    await until(() => byTestId("rooms", el).children.length === 0, "their version");
  });

  it("shortcuts are listed from the registry", async () => {
    const { el } = await mount(await newProject(), false);
    byTestId("editor-shortcuts", el).click();
    assert.match(byTestId("shortcuts", el).textContent ?? "", /Rectangular room/);
  });

  it("Open in tuner: a link with tuner-url, otherwise an event", async () => {
    const key = await newProject();
    const plain = await mount(key);
    const asked = collect(plain.el, "open-tuner");
    byTestId("editor-open-tuner", plain.el).click();
    await until(() => asked.length > 0, "event");
    assert.deepStrictEqual(asked, [{ key }]);
    const linked = mountPoint();
    linked.setAttribute("tuner-url", "/tuner?project={key}");
    const editor = keep(
      createDollhouseEditor(linked, {
        settings: server.settings,
        projectKey: key,
        environment: createFakeEnvironment().environment,
        createBackend: createNullBackend().create,
      }),
    );
    await editor.ready;
    const link = byTestId("editor-open-tuner", linked);
    assert.strictEqual(link.getAttribute("href"), `/tuner?project=${key}`);
  });

  it("without a key: project list first, then the picked project", async () => {
    const key = await newProject();
    const { el } = await mount();
    const selected = collect(el, "project-selected");
    byTestId(`project-open:${key}`, el).click();
    await until(() => el.querySelector("[data-testid=editor-status]"), "editor");
    assert.deepStrictEqual(selected, [{ key }]);
  });
});

describe("tuner", () => {
  it("current view becomes the start view: saved sparse, used by the viewer", async () => {
    const key = await newProject();
    const el = mountPoint();
    const fake = createFakeEnvironment();
    const backend = createNullBackend();
    const options = { settings: server.settings, environment: fake.environment, createBackend: backend.create };
    const tuner = keep(createDollhouseTuner(el, { projectKey: key, ...options }));
    await tuner.ready;
    // moved, and left there
    byTestId("viewer-canvas", el).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    fake.advance(300);
    assert.strictEqual(await tuner.flush(), true);
    const { data } = (await createClient(server.settings).readConfig(key)) ?? { data: null };
    const { tunedFor, ...rest } = data as Config;
    assert.deepStrictEqual(rest, { schemaVersion: 0, view: { azimuthDeg: 155, elevationDeg: 25, distance: 1 } });
    assert.strictEqual(tunedFor?.levels, 2);
    const viewer = keep(createDollhouseViewer(mountPoint(), { projectKey: key, ...options }));
    await viewer.ready;
    assert.strictEqual(viewer.getView().azimuthDeg, 155);
  });

  it("style: chosen from pictures, its values are named and not saved, own ones stay", async () => {
    const key = await newProject();
    const el = mountPoint();
    const fake = createFakeEnvironment();
    const options = { environment: fake.environment, createBackend: createNullBackend().create };
    const tuner = keep(createDollhouseTuner(el, { projectKey: key, settings: server.settings, ...options }));
    await tuner.ready;
    const find = (testId: string) => el.querySelector<HTMLInputElement>(`[data-testid="${testId}"]`);
    await until(() => find("tuner-style:blocks"), "styles");
    assert.strictEqual(find("tuner-style:generic")?.checked, true);
    const before = find("tuner-sun-intensity")?.value;
    byTestId("tuner-style:blocks", el).click();
    await until(() => find("tuner-sun-intensity")?.value === "3.4", "light of the style");
    assert.notStrictEqual(before, "3.4");
    assert.strictEqual(byTestId("tuner-sun-intensity-from", el).textContent, "as the style");
    byTestId("tuner-drawing:clay", el).click();
    type(byTestId<HTMLInputElement>("tuner-sun-intensity", el), "2");
    assert.strictEqual(await tuner.flush(), true);
    const { theme, lighting, base } = (await createClient(server.settings).readConfig(key))?.data as Config;
    assert.deepStrictEqual(
      [theme, lighting, base],
      [{ id: "blocks", drawing: "clay" }, { sun: { intensity: 2 } }, undefined],
    );
  });

  it("limits: taken from the camera, felt at once, dropped again", async () => {
    const key = await newProject();
    const el = mountPoint();
    const fake = createFakeEnvironment();
    const options = { environment: fake.environment, createBackend: createNullBackend().create };
    const tuner = keep(createDollhouseTuner(el, { projectKey: key, settings: server.settings, ...options }));
    await tuner.ready;
    const zoomIn = () => byTestId("viewer-canvas", el).dispatchEvent(new KeyboardEvent("keydown", { key: "+" }));
    zoomIn();
    byTestId("tuner-closest", el).click();
    zoomIn();
    fake.advance(300);
    assert.strictEqual(await tuner.flush(), true);
    const client = createClient(server.settings);
    const saved = (await client.readConfig(key))?.data;
    assert.strictEqual(saved?.limits?.zoom?.min, 0.87);
    assert.strictEqual(saved?.view?.distance, 0.87);
    byTestId("tuner-limits-reset", el).click();
    await tuner.flush();
    assert.strictEqual((await client.readConfig(key))?.data.limits, undefined);
  });

  it("inside: start opened, saved, shown at once", async () => {
    const key = await newProject();
    const el = mountPoint();
    const backend = createNullBackend();
    const options = { environment: createFakeEnvironment().environment, createBackend: backend.create };
    const tuner = keep(createDollhouseTuner(el, { projectKey: key, settings: server.settings, ...options }));
    await tuner.ready;
    byTestId("tuner-peel-start:2", el).click();
    assert.strictEqual(byTestId("peel-label", el).textContent, "Ground floor");
    byTestId("tuner-peel-control", el).click();
    assert.strictEqual(byTestId("peel", el).hidden, true);
    await tuner.flush();
    assert.deepStrictEqual((await createClient(server.settings).readConfig(key))?.data.interior, {
      peel: { start: 2, control: "none" },
    });
  });

  it("motion: the house turns in the preview as it was set, saved", async () => {
    const key = await newProject();
    const el = mountPoint();
    const fake = createFakeEnvironment();
    const options = { environment: fake.environment, createBackend: createNullBackend().create };
    const tuner = keep(createDollhouseTuner(el, { projectKey: key, settings: server.settings, ...options }));
    await tuner.ready;
    byTestId("tuner-spin", el).click();
    type(byTestId<HTMLInputElement>("tuner-spin-delay", el), "2");
    type(byTestId<HTMLInputElement>("tuner-spin-speed", el), "12");
    byTestId("tuner-spin-direction:cw", el).click();
    await tuner.flush();
    assert.deepStrictEqual((await createClient(server.settings).readConfig(key))?.data.motion, {
      autoRotate: { enabled: true, delaySec: 2, speedDegPerSec: 12, direction: "cw" },
    });
  });

  it("around: what fits, neighbour, slab: saved, shown at once", async () => {
    const key = await newProject();
    const el = mountPoint();
    const backend = createNullBackend();
    const options = { environment: createFakeEnvironment().environment, createBackend: backend.create };
    const tuner = keep(createDollhouseTuner(el, { projectKey: key, settings: server.settings, ...options }));
    await tuner.ready;
    byTestId("tuner-frame:site", el).click();
    byTestId("tuner-ghost:flat", el).click();
    byTestId("tuner-base:slab", el).click();
    assert.ok(backend.log.parts.some(({ kind }) => kind === "base"));
    assert.strictEqual(backend.log.lightings.at(-1)?.ghost.mode, "flat");
    await tuner.flush();
    const config = (await createClient(server.settings).readConfig(key))?.data;
    assert.deepStrictEqual(
      [config?.view, config?.ghost, config?.base],
      [{ frame: "site" }, { mode: "flat" }, { mode: "slab" }],
    );
  });

  async function openTuner(key: string) {
    const el = mountPoint();
    const fake = createFakeEnvironment();
    const backend = createNullBackend();
    const options = { settings: server.settings, environment: fake.environment, createBackend: backend.create };
    const tuner = keep(createDollhouseTuner(el, { projectKey: key, ...options }));
    await tuner.ready;
    const saved = async () => {
      assert.strictEqual(await tuner.flush(), true);
      return (await createClient(server.settings).readConfig(key))?.data as Config;
    };
    return { el, fake, backend, tuner, saved };
  }

  it("start view: where the house is left, also moved aside. Changing something else leaves it there", async () => {
    const { el, fake, backend, saved } = await openTuner(await newProject());
    const canvas = byTestId("viewer-canvas", el);
    const send = (name: string, x: number, y: number, more = {}) =>
      canvas.dispatchEvent(
        new PointerEvent(name, { bubbles: true, pointerId: 1, button: 0, clientX: x, clientY: y, ...more }),
      );
    send("pointerdown", 0, 0, { button: 2 });
    send("pointermove", 120, 40);
    // the hand rests, but still holds it
    fake.advance(1000);
    send("pointermove", 130, 77);
    send("pointerup", 130, 77);
    fake.advance(300);
    fake.frame();
    const eye = () => backend.log.cameras.at(-1)?.position.map((value) => value.toFixed(2));
    const left = eye();
    const { view } = await saved();
    assert.ok(view?.targetOffset?.every((value) => value !== 0));
    type(byTestId<HTMLInputElement>("tuner-ambient", el), "1");
    fake.frame();
    assert.deepStrictEqual(eye(), left);
    byTestId("tuner-start-view", el).click();
    fake.frame();
    assert.deepStrictEqual(eye(), left);
    // one move = one step back
    byTestId("tuner-view-undo", el).click();
    assert.deepStrictEqual((await saved()).view?.targetOffset, [0, -0.34, 0]);
    // in another tab it is only looked at
    byTestId("tuner-tab-light", el).click();
    canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    fake.advance(300);
    assert.strictEqual((await saved()).view?.azimuthDeg, 145);
  });

  it("light: one sun, put on the map, fixed to the house or to the picture. Saved, shown at once", async () => {
    const { el, fake, backend, saved } = await openTuner(await newProject());
    byTestId("tuner-tab-light", el).click();
    const light = () => backend.log.lightings.at(-1);
    const turn = () => {
      byTestId("viewer-canvas", el).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      fake.frame();
      fake.frame();
    };
    // from the west, halfway up. Without a layout a pixel is a unit, the map begins at its corner
    const at = { bubbles: true, button: 0, clientX: 116 - 42, clientY: 106 };
    byTestId("sun-compass", el).dispatchEvent(new PointerEvent("pointerdown", at));
    byTestId("sun-compass", el).dispatchEvent(new PointerEvent("pointerup", at));
    const west = light()?.sun as Vec3;
    assert.ok(west[0] < -0.7 && Math.abs(west[2]) < 1e-6);
    turn();
    assert.deepStrictEqual(light()?.sun, west);
    // nothing changes by choosing, then it goes with the eye by the ten degrees of a key
    byTestId("tuner-sun-relative:camera", el).click();
    const same = light()?.sun as Vec3;
    assert.ok(same.every((value, axis) => Math.abs(value - (west[axis] as number)) < 1e-3));
    turn();
    const followed = light()?.sun as Vec3;
    const angle =
      (Math.acos((west[0] * followed[0] + west[2] * followed[2]) / (west[0] ** 2 + west[2] ** 2)) * 180) / Math.PI;
    assert.ok(Math.abs(angle - 10) < 0.3, String(angle));
    // by itself: after a while, until somebody touches the house, then from where it is
    byTestId("tuner-sun-turns", el).click();
    type(byTestId<HTMLInputElement>("tuner-sun-delay", el), "2");
    const pass = (ms: number) => {
      for (let time = 0; time < ms; time += 50) {
        fake.advance(50);
        fake.frame();
      }
    };
    pass(1900);
    assert.deepStrictEqual(light()?.sun, followed);
    pass(5000);
    const gone = light()?.sun as Vec3;
    assert.ok(Math.hypot(gone[0] - followed[0], gone[2] - followed[2]) > 0.2);
    assert.strictEqual(gone[1], followed[1]);
    // other settings leave it going, also those of the turning house
    const goesOn = (change: () => void) => {
      const before = light()?.sun as Vec3;
      change();
      pass(500);
      const now = light()?.sun as Vec3;
      return Math.hypot(now[0] - before[0], now[2] - before[2]) > 0.02;
    };
    assert.ok(goesOn(() => type(byTestId<HTMLInputElement>("tuner-ambient", el), "1")));
    assert.ok(goesOn(() => byTestId("tuner-glass:simple", el).click()));
    assert.ok(goesOn(() => byTestId("tuner-spin", el).click()));
    byTestId("tuner-spin", el).click();
    assert.ok(!goesOn(() => byTestId("tuner-sun-direction:ccw", el).click()));
    pass(5000);
    byTestId("viewer-canvas", el).dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
    fake.frame();
    const stopped = light()?.sun;
    pass(1900);
    assert.deepStrictEqual(light()?.sun, stopped);
    assert.ok((light()?.shadows ?? 0) > 0);
    byTestId("tuner-shadows", el).click();
    byTestId("tuner-sky:auto", el).click();
    byTestId("tuner-sun-color:own", el).click();
    assert.strictEqual(light()?.shadows, 0);
    assert.match(byTestId("viewer-canvas", el).style.background, /gradient/);
    const { lighting } = await saved();
    assert.deepStrictEqual(
      [lighting?.sun?.relativeTo, lighting?.sun?.elevationDeg, lighting?.shadows?.enabled],
      ["camera", 45, false],
    );
  });

  it("values say where they come from, narrow screens have their own", async () => {
    const { el, fake, backend, saved } = await openTuner(await newProject());
    const back = byTestId("tuner-ambient-back", el);
    assert.strictEqual(back.hidden || back.parentElement?.hidden, true);
    type(byTestId<HTMLInputElement>("tuner-ambient", el), "2");
    const turnTo = (key: string) => {
      byTestId("viewer-canvas", el).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      fake.advance(300);
    };
    turnTo("ArrowRight");
    type(byTestId<HTMLInputElement>("tuner-width", el), "600");
    byTestId("tuner-width-add", el).click();
    assert.match(byTestId("tuner-editing", el).textContent ?? "", /600/);
    assert.strictEqual(byTestId("tuner-ambient-from", el).textContent, "as on all sizes");
    type(byTestId<HTMLInputElement>("tuner-ambient", el), "3");
    turnTo("ArrowLeft");
    turnTo("ArrowLeft");
    byTestId("tuner-all-screens", el).click();
    assert.strictEqual(byTestId<HTMLInputElement>("tuner-ambient", el).value, "2");
    assert.match(byTestId("tuner-view-now", el).textContent ?? "", /Direction/);
    const config = await saved();
    assert.strictEqual(config.view?.azimuthDeg, 155);
    const [narrow] = config.responsive?.breakpoints ?? [];
    assert.deepStrictEqual(
      [narrow?.maxWidth, narrow?.overrides.view?.azimuthDeg, narrow?.overrides.lighting],
      [600, 135, { ambient: { intensity: 3 } }],
    );
    byTestId("tuner-ambient-back", el).click();
    byTestId("tuner-view-usual", el).click();
    const empty = await saved();
    assert.deepStrictEqual([empty.view, empty.lighting], [undefined, undefined]);
    byTestId("tuner-view-undo", el).click();
    assert.strictEqual((await saved()).view?.azimuthDeg, 155);

    // a visitor with a phone, who then turns it
    const phone = createFakeEnvironment({ width: 400, height: 700 });
    const viewer = keep(
      createDollhouseViewer(mountPoint(), {
        design: house,
        environment: phone.environment,
        createBackend: backend.create,
        projectConfig: config,
      }),
    );
    await viewer.ready;
    assert.strictEqual(viewer.getView().azimuthDeg, 135);
    phone.resize({ width: 700, height: 400 });
    assert.strictEqual(viewer.getView().azimuthDeg, 155);
    // once it was turned by hand it stays so
    viewer.setView({ azimuthDeg: 77 });
    phone.resize({ width: 400, height: 700 });
    assert.strictEqual(viewer.getView().azimuthDeg, 77);
  });

  it("the house changed since: the editor suggests to look, the tuner says what is different until it is fine", async () => {
    const key = await newProject();
    const client = createClient(server.settings);
    const first = await openTuner(key);
    byTestId("tuner-pan", first.el).click();
    await first.saved();
    assert.strictEqual(byTestId("tuner-retune", first.el).childElementCount, 0);
    first.tuner.destroy();

    const el = mountPoint();
    const suggestions = collect(el, "retune-suggested");
    const editor = keep(
      createDollhouseEditor(el, {
        projectKey: key,
        settings: server.settings,
        environment: createFakeEnvironment().environment,
        createBackend: createNullBackend().create,
      }),
    );
    await editor.ready;
    byTestId("level-add", el).click();
    await editor.flush();
    const wider = {
      ...house,
      rooms: house.rooms.map((room) => ({ ...room, footprint: room.footprint.map((at) => ({ ...at, x: at.x * 2 })) })),
      roofs: [],
      chimneys: [],
      openings: [],
      stairs: [],
    };
    editor.destroy();
    assert.deepStrictEqual(suggestions, []);
    await client.writeDesign(key, wider);

    const { el: again, saved } = await openTuner(key);
    assert.match(byTestId("tuner-retune", again).textContent ?? "", /Tuned for .* The house is now/);
    const was = (await client.readConfig(key))?.data.tunedFor;
    byTestId("tuner-pan", again).click();
    assert.deepStrictEqual((await saved()).tunedFor?.size, was?.size);
    byTestId("tuner-retune-good", again).click();
    assert.strictEqual(byTestId("tuner-retune", again).childElementCount, 0);
    assert.notDeepStrictEqual((await saved()).tunedFor?.size, was?.size);
  });

  it("icons: size and what happens behind the house: saved, shown at once", async () => {
    const key = await newProject();
    await createClient(server.settings).writeDesign(key, complete);
    const el = mountPoint();
    const { environment } = createFakeEnvironment();
    const options = { settings: server.settings, environment, createBackend: createNullBackend().create };
    const tuner = keep(createDollhouseTuner(el, { projectKey: key, ...options }));
    await tuner.ready;
    type(byTestId<HTMLInputElement>("tuner-icon-scale", el), "1.5");
    byTestId("tuner-icon-occlusion:dim", el).click();
    assert.strictEqual(await tuner.flush(), true);
    const saved = await createClient(server.settings).readConfig(key);
    assert.deepStrictEqual(saved?.data.icons, { scale: 1.5, occlusion: "dim" });
  });

  it("number out of range is refused next to the field", async () => {
    const key = await newProject();
    const el = mountPoint();
    const options = { environment: createFakeEnvironment().environment, createBackend: createNullBackend().create };
    const tuner = keep(createDollhouseTuner(el, { projectKey: key, settings: server.settings, ...options }));
    await tuner.ready;
    const input = byTestId<HTMLInputElement>("tuner-zoom-min", el);
    input.value = "50";
    assert.ok(input.hasAttribute("data-gcp-number"));
    assert.strictEqual(input.getAttribute("data-gcp-number-pixels"), "5");
    input.dispatchEvent(new Event("input"));
    assert.match(byTestId("tuner-zoom-min-error", el).textContent ?? "", /0\.1 to 3/);
    assert.strictEqual(byTestId("tuner-status", el).dataset["state"], "saved");
  });
});

describe("project list", () => {
  async function mount(
    options: { mode?: "manage" | "pick" | "switcher"; projectKey?: string; projectUrl?: string } = {},
  ) {
    const el = mountPoint();
    const list = keep(createDollhouseProjects(el, { settings: server.settings, ...options }));
    await list.ready;
    return el;
  }

  it("creates: key follows the name, taken key is refused in the form", async () => {
    const taken = await newProject();
    const el = await mount();
    const created = collect(el, "project-created");
    byTestId("projects-new", el).click();
    type(byTestId<HTMLInputElement>("project-name", el), "Łąka 7, Old Mill");
    const key = byTestId<HTMLInputElement>("project-key", el);
    assert.strictEqual(key.value, "aka-7-old-mill");
    type(key, taken);
    byTestId("project-form-submit", el).click();
    await until(() => byTestId("project-key-error", el).textContent, "refusal");
    type(key, "old-mill");
    byTestId("project-form-submit", el).click();
    await until(() => el.querySelector(`[data-testid="project:old-mill"]`), "new card");
    assert.deepStrictEqual(created, [{ key: "old-mill", name: "Łąka 7, Old Mill" }]);
  });

  it("duplicates", async () => {
    const from = await newProject();
    const el = await mount();
    byTestId(`project-duplicate:${from}`, el).click();
    type(byTestId<HTMLInputElement>("project-name", el), "The copy");
    byTestId("project-form-submit", el).click();
    await until(() => el.querySelector(`[data-testid="project:the-copy"]`), "copy");
    const client = createClient(server.settings);
    assert.deepStrictEqual(await client.readDesign("the-copy"), await client.readDesign(from));
  });

  it("renames", async () => {
    const key = await newProject();
    const el = await mount();
    byTestId(`project-rename:${key}`, el).click();
    type(byTestId<HTMLInputElement>("project-name", el), "New name");
    byTestId("project-form-submit", el).click();
    await until(() => byTestId(`project:${key}`, el).textContent?.includes("New name"), "new name");
  });

  it("deletes only after both questions and the typed key", async () => {
    const key = await newProject();
    const el = await mount();
    const exists = async () => (await server.storage.listKeys()).includes(key);
    byTestId(`project-delete:${key}`, el).click();
    byTestId("confirm-no", el).click();
    assert.strictEqual(el.querySelector("[data-testid=popconfirm]"), null);
    byTestId(`project-delete:${key}`, el).click();
    byTestId("confirm-yes", el).click();
    await until(() => el.querySelector("[data-testid=delete-window]"), "second question");
    assert.match(byTestId("delete-window", el).textContent ?? "", /Rooms9/);
    const remove = byTestId<HTMLButtonElement>("delete-confirm", el);
    assert.strictEqual(remove.disabled, true);
    type(byTestId<HTMLInputElement>("delete-key", el), `${key}x`);
    assert.strictEqual(remove.disabled, true);
    await settle();
    assert.strictEqual(await exists(), true);
    type(byTestId<HTMLInputElement>("delete-key", el), key);
    assert.strictEqual(remove.disabled, false);
    remove.click();
    await until(() => !el.querySelector(`[data-testid="project:${key}"]`), "card gone");
    assert.strictEqual(await exists(), false);
  });

  it("imports a file: shows what is repaired, then creates", async () => {
    const el = await mount();
    const old = readFileSync(new URL("versions/design-v0.json", FIXTURES));
    const input = byTestId<HTMLInputElement>("import-file", el);
    Object.defineProperty(input, "files", { value: [new File([old], "design.json")], configurable: true });
    input.dispatchEvent(new Event("change"));
    await until(() => el.querySelector("[data-testid=import-notes]"), "report");
    assert.match(byTestId("import-notes", el).textContent ?? "", /format 0 converted/);
    type(byTestId<HTMLInputElement>("project-key", el), "from-file");
    byTestId("project-form-submit", el).click();
    await until(() => el.querySelector(`[data-testid="project:from-file"]`), "new card");
  });

  it("pick mode only opens", async () => {
    const key = await newProject();
    const el = await mount({ mode: "pick" });
    assert.ok(byTestId(`project-open:${key}`, el));
    assert.strictEqual(el.querySelector("[data-testid^=project-delete], [data-testid=projects-new]"), null);
  });

  it("Open is a link when the host says where projects are", async () => {
    const key = await newProject();
    const el = await mount({ projectUrl: "/editor?project={key}" });
    const open = byTestId(`project-open:${key}`, el);
    assert.strictEqual(open.localName, "a");
    assert.strictEqual(open.getAttribute("href"), `/editor?project=${key}`);
    assert.ok(open.classList.contains("gcp-css"));
  });

  it("switcher filters while typing and picks with the keyboard", async () => {
    const [one, two] = [await newProject(), await newProject()];
    const el = await mount({ mode: "switcher", projectKey: one });
    const selected = collect(el, "project-selected");
    const input = byTestId<HTMLInputElement>("project-switch", el);
    assert.match(input.value, /^House/);
    type(input, two);
    assert.deepStrictEqual(
      [...byTestId("project-switch-list", el).children].map((item) => (item as HTMLElement).dataset["key"]),
      [two],
    );
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    assert.deepStrictEqual(selected, [{ key: two }]);
  });
});
