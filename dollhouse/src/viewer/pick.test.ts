import assert from "node:assert";
import { describe, it } from "node:test";

import { readDefault } from "../../tests/helpers/fixtures.ts";
import { buildScene } from "../core/build.ts";
import type { Part, Vec3 } from "../core/parts.ts";
import { cameraFor, project } from "./camera.ts";
import { onHeight, pickPart, rayThrough } from "./pick.ts";
import { createSwings, SWING_MS } from "./swing.ts";

const scene = buildScene(readDefault("example-family-house"));
const view = { azimuthDeg: 180, elevationDeg: 15, distance: 1, targetOffset: [0, 0, 0] as Vec3 };
const camera = cameraFor(view, scene.bounds, 0, 1.5, undefined, scene.siteBounds);

describe("what is under the pointer", () => {
  it("the ray goes through what is drawn at that place", () => {
    const point: Vec3 = [3, 0, 12];
    const { x, y } = project(camera, point);
    const ground = onHeight(rayThrough(camera, x, y), 0);
    assert.ok(Math.hypot((ground?.x ?? 0) - 3, (ground?.z ?? 0) - 12) < 1e-6);
    assert.strictEqual(onHeight(rayThrough(camera, 0, 0.99), 0), null);
  });

  it("nearest part wins, taken off floors and the neighbour are not there", () => {
    const door = scene.parts.find(({ swing, label }) => swing && label.startsWith("opening-1/")) as Part;
    const middle = [0, 1, 2].map((axis) => {
      const values = door.positions.filter((_, index) => index % 3 === axis);
      return (Math.min(...values) + Math.max(...values)) / 2;
    }) as Vec3;
    const { x, y } = project(camera, middle);
    const ray = rayThrough(camera, x, y);
    assert.strictEqual(pickPart(scene.parts, ray)?.part, door);
    assert.notStrictEqual(pickPart(scene.parts, ray, new Map([["level-1", null]]))?.part, door);
    const ghost = scene.parts.map((part): Part => (part === door ? { ...part, ghost: true } : part));
    assert.notStrictEqual(pickPart(ghost, ray)?.part.entityId, "opening-1/leaf-1");
  });
});

describe("opening", () => {
  it("opens in its time, turns back on the way, closes completely", () => {
    const swings = createSwings();
    assert.strictEqual(swings.toggle("a", 0, true), true);
    const half = swings.at(SWING_MS / 2).get("a") as number;
    assert.ok(half > 0.5 && half < 1);
    assert.strictEqual(swings.toggle("a", SWING_MS / 2, true), false);
    assert.strictEqual(swings.at(SWING_MS / 2).get("a"), half);
    assert.strictEqual(swings.at(SWING_MS * 2).has("a"), false);
    assert.strictEqual(swings.moving(SWING_MS * 2), false);
    swings.toggle("a", SWING_MS * 2, false);
    assert.strictEqual(swings.at(SWING_MS * 2).get("a"), 1);
  });
});

describe("seats of a swing", () => {
  it("go there and back, less and less, and come to rest. Each on its own", () => {
    const swings = createSwings();
    swings.poke("left", 0, 1);
    const places = Array.from({ length: 400 }, (_, index) => swings.at(index * 100).get("left") ?? 0);
    const far = (from: number, to: number) => Math.max(...places.slice(from, to).map(Math.abs));
    assert.ok(Math.max(...places) > 0.5 && Math.min(...places) < -0.5);
    assert.ok(far(0, 25) > far(50, 75) && far(50, 75) > far(150, 175) && far(150, 175) > 0);
    assert.ok(swings.moving(10_000) && !swings.moving(40_000));
    assert.strictEqual(swings.at(40_000).size, 0);
    assert.strictEqual(swings.at(500).has("right"), false);
  });

  it("another push on the way adds to it, never too far, and nothing jumps", () => {
    const swings = createSwings();
    swings.poke("a", 0, 1);
    const before = swings.at(2500).get("a") as number;
    swings.poke("a", 2500, 1);
    assert.ok(Math.abs((swings.at(2500).get("a") as number) - before) < 1e-9);
    const places = Array.from({ length: 25 }, (_, index) => swings.at(2500 + index * 100).get("a") as number);
    assert.ok(Math.max(...places) > 0.85 && Math.max(...places) <= 1);
  });

  it("is found where it is now", () => {
    const { parts, siteBounds } = buildScene({
      ...readDefault("example-family-house"),
      rooms: [],
      openings: [],
      roofs: [],
      chimneys: [],
      stairs: [],
      furniture: [],
      icons: [],
      site: {
        northDeg: 0,
        ground: [],
        fences: [],
        props: [
          { id: "s", type: "prop.swing", x: 0, z: 0, rotationDeg: 0, pluginVersion: 1, params: { seats: "two" } },
        ],
      },
    });
    const seats = parts.filter(({ swing }) => swing?.kind === "rocks");
    assert.deepStrictEqual(
      seats.map(({ swing }) => swing?.key),
      ["s/hanging-1", "s/hanging-2"],
    );
    const eye = cameraFor({ ...view, azimuthDeg: 90 }, siteBounds, 0, 1);
    const seat = seats[1] as Part;
    const { at, degrees } = seat.swing as NonNullable<Part["swing"]>;
    // positive = its front goes up
    const turn = (degrees * Math.PI) / 180;
    const rope = at[1] - 0.43;
    const place: Vec3 = [at[0], at[1] - Math.cos(turn) * rope, -Math.sin(turn) * rope];
    const { x, y } = project(eye, place);
    const ray = rayThrough(eye, x, y);
    assert.strictEqual(pickPart(parts, ray, new Map(), new Map([["s/hanging-2", 1]]))?.part, seat);
    assert.notStrictEqual(pickPart(parts, ray)?.part, seat);
  });
});
