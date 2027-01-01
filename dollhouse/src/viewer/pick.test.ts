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
    assert.strictEqual(swings.at(SWING_MS * 2).get("a"), 0);
    assert.strictEqual(swings.moving(SWING_MS * 2), false);
    swings.toggle("a", SWING_MS * 2, false);
    assert.strictEqual(swings.at(SWING_MS * 2).get("a"), 1);
  });
});
