import assert from "node:assert";
import { describe, it } from "node:test";

import { DEFAULT_CONFIG } from "../core/schema/index.ts";
import { mixColors, sunFor, sunLight, turnBetween } from "./sun.ts";

const { sun } = DEFAULT_CONFIG.lighting;

describe("sun", () => {
  it("fixed to the house it does not care where the eye is, fixed to the picture it goes with the eye", () => {
    for (const eye of [0, 90, 300]) {
      assert.strictEqual(sunLight({ ...sun, azimuthDeg: 123 }, eye).azimuthDeg, 123);
      const inPicture = sunLight({ ...sun, azimuthDeg: 123, relativeTo: "camera" }, eye);
      assert.strictEqual(inPicture.azimuthDeg, (eye + 123) % 360);
    }
  });

  it("choosing the other way changes nothing in the picture, and back gives the same", () => {
    const eye = 250;
    const inPicture = { ...sun, relativeTo: "camera" as const, azimuthDeg: sunFor("camera", sun, eye) };
    assert.strictEqual(sunLight(inPicture, eye).azimuthDeg, sunLight(sun, eye).azimuthDeg);
    assert.strictEqual(sunFor("world", inPicture, eye), sun.azimuthDeg);
    assert.strictEqual(sunFor("world", sun, eye), sun.azimuthDeg);
  });

  it("is warm when it is low, white when it is high, without jumps. Own colour stays", () => {
    const at = (elevationDeg: number) => sunLight({ ...sun, elevationDeg }, 0);
    const blue = ({ color }: { color: string }) => parseInt(color.slice(5), 16);
    for (let height = 0; height < 90; height += 1) {
      assert.ok(blue(at(height)) <= blue(at(height + 1)) && at(height).strength <= at(height + 1).strength);
      assert.ok(blue(at(height + 1)) - blue(at(height)) < 12);
    }
    assert.deepStrictEqual([at(45).color, at(45).strength], ["#fff4e2", 1]);
    assert.strictEqual(sunLight({ ...sun, elevationDeg: 2, color: "#123456" }, 0).color, "#123456");
  });

  it("colours are blended, angles between directions", () => {
    assert.strictEqual(mixColors("#000000", "#ffffff", 0.5), "#808080");
    const east = { azimuthDeg: 90, elevationDeg: 0 };
    assert.ok(Math.abs(turnBetween(east, { azimuthDeg: 180, elevationDeg: 0 }) - 90) < 1e-6);
  });
});
