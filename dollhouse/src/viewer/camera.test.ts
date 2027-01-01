import assert from "node:assert";
import { describe, it } from "node:test";

import { allHouses } from "../../tests/helpers/fixtures.ts";
import { buildScene } from "../core/build.ts";
import { SITE } from "../core/site/build-site.ts";
import type { Vec3 } from "../core/parts.ts";
import { DEFAULT_CONFIG } from "../core/schema/index.ts";
import type { View } from "./camera.ts";
import { cameraFor, clampView, dragView, keyView, panView, project, wheelZoomFactor, zoomView } from "./camera.ts";

const { view, limits } = DEFAULT_CONFIG;
const CONTAINERS = [
  [390, 700],
  [700, 390],
  [1920, 1080],
  [300, 300],
  [1200, 200],
] as const;

describe("framing", () => {
  it("whole house is inside the picture from every side in every container", () => {
    for (const { key, design } of allHouses()) {
      const scene = buildScene(design);
      const { bounds } = scene;
      // garden and neighbour are around it, not in the frame
      const parts = scene.parts.filter(({ level, ghost }) => level !== SITE && !ghost);
      for (const [width, height] of CONTAINERS) {
        for (let azimuthDeg = 0; azimuthDeg < 360; azimuthDeg += 45) {
          for (const elevationDeg of [2, 45, 88]) {
            const camera = cameraFor(
              { azimuthDeg, elevationDeg, distance: 1, targetOffset: [0, 0, 0] },
              bounds,
              0,
              width / height,
            );
            for (const { positions } of parts) {
              for (let index = 0; index < positions.length; index += 3) {
                const { x, y, depth } = project(camera, positions.slice(index, index + 3) as Vec3);
                const where = `${key} ${width}x${height} azimuth ${azimuthDeg} elevation ${elevationDeg}`;
                assert.ok(Math.abs(x) <= 1 && Math.abs(y) <= 1, where);
                assert.ok(depth > camera.near && depth < camera.far, where);
              }
            }
          }
        }
      }
    }
  });

  it("azimuth is a compass angle: 0 = camera north of the house, 90 = east", () => {
    const at = (azimuthDeg: number, northDeg = 0) =>
      cameraFor({ azimuthDeg, elevationDeg: 0, distance: 1, targetOffset: [0, 0, 0] }, null, northDeg, 1).position;
    assert.ok(at(0)[2] < -1 && Math.abs(at(0)[0]) < 1e-9);
    assert.ok(at(90)[0] > 1 && Math.abs(at(90)[2]) < 1e-9);
    // north turned to the right of the plan
    assert.ok(at(0, 90)[0] > 1);
  });
});

describe("changing the view", () => {
  it("stays inside the limits", () => {
    const wild = clampView({ azimuthDeg: -30, elevationDeg: -50, distance: 100, targetOffset: [0, 0, 0] }, limits);
    assert.deepStrictEqual(wild, {
      azimuthDeg: 330,
      elevationDeg: limits.elevationDeg.min,
      distance: limits.zoom.max,
      targetOffset: [0, 0, 0],
    });
  });

  it("the near side follows the finger", () => {
    const size = { width: 800, height: 600 };
    const near: Vec3 = [0, 1.5, 5];
    const start: View = { azimuthDeg: 180, elevationDeg: 20, distance: 1, targetOffset: [0, 0, 0] };
    const before = project(cameraFor(start, null, 0, 4 / 3), near);
    const after = project(cameraFor(dragView(start, 50, 0, size), null, 0, 4 / 3), near);
    assert.ok(after.x > before.x);
    const lower = project(cameraFor(dragView(start, 0, 50, size), null, 0, 4 / 3), near);
    assert.ok(lower.y < before.y);
  });

  it("moved house follows the hand exactly, at every angle, and cannot be lost", () => {
    const [width, height] = [800, 600];
    for (const [azimuthDeg, elevationDeg] of [
      [0, 2],
      [145, 25],
      [290, 85],
    ] as const) {
      const start: View = { azimuthDeg, elevationDeg, distance: 1, targetOffset: [0, 0, 0] };
      const camera = cameraFor(start, null, 30, width / height);
      const moved = cameraFor(panView(start, 60, -40, height, camera, null), null, 30, width / height);
      const before = project(camera, camera.target);
      const after = project(moved, camera.target);
      assert.ok(Math.abs(((after.x - before.x) * width) / 2 - 60) < 0.5, `${azimuthDeg} x`);
      assert.ok(Math.abs(((after.y - before.y) * height) / 2 - 40) < 0.5, `${azimuthDeg} y`);
    }
    const far: View = { ...view, targetOffset: [5, -9, 0.5] };
    assert.deepStrictEqual(clampView(far, limits).targetOffset, [1, -1, 0.5]);
    assert.deepStrictEqual(clampView(far, { ...limits, pan: false }).targetOffset, [0, 0, 0]);
  });

  it("wheel up and pinch out come closer", () => {
    assert.ok(zoomView(view, wheelZoomFactor(-100)).distance < view.distance);
    assert.ok(zoomView(view, 2).distance < view.distance);
  });

  it("keys: known ones change the view, others are left to the page", () => {
    for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "+", "-"]) {
      assert.notDeepStrictEqual(keyView(view, key, view), view);
    }
    assert.deepStrictEqual(keyView({ ...view, azimuthDeg: 1 }, "Home", view), view);
    assert.strictEqual(keyView(view, "a", view), null);
  });
});
