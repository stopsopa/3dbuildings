import assert from "node:assert";
import { describe, it } from "node:test";

import { readDefault } from "../../tests/helpers/fixtures.ts";
import type { Decorators } from "../theme-api/index.ts";
import { box, freeBetween } from "../theme-api/index.ts";
import { buildScene } from "./build.ts";
import { decorate } from "./decorations.ts";
import { isInside } from "./geometry/plane.ts";
import { boundsOf } from "./parts.ts";

type Given<K extends keyof Decorators> = Parameters<NonNullable<Decorators[K]>>[0];

/** what a theme is told, and nothing added */
function told<K extends keyof Decorators>(name: K, house: string): Given<K>[] {
  const design = readDefault(house);
  const calls: Given<K>[] = [];
  const spy = { [name]: (given: Given<K>) => (calls.push(given), []) } as Decorators;
  decorate(design, buildScene(design), spy);
  return calls;
}

describe("what a theme adds to a house", () => {
  it("freeBetween: a line without what stands in it", () => {
    assert.deepStrictEqual(freeBetween(0, 5, []), [[0, 5]]);
    assert.deepStrictEqual(
      freeBetween(0, 5, [
        [3, 4],
        [1, 2],
      ]),
      [
        [0, 1],
        [2, 3],
        [4, 5],
      ],
    );
    assert.deepStrictEqual(freeBetween(0, 5, [[-1, 6]]), []);
    assert.deepStrictEqual(freeBetween(0, 5, [[0.01, 4.99]]), []);
  });

  it("gables: as high as the roof over them at every place", () => {
    const gables = told("decorateGable", "example-cottage");
    assert.strictEqual(gables.length, 2);
    for (const { width, height, top } of gables) {
      assert.ok(Math.abs(top(width / 2) - height) < 0.3, "highest in the middle");
      assert.ok(top(0.05) < height / 3 && top(width - 0.05) < height / 3);
      assert.ok(Math.abs(top(width / 4) - top((width * 3) / 4)) < 0.05, "both sides are the same");
    }
  });

  it("garden: beds only where lawn touches the wall, not at the porch, not upstairs", () => {
    const design = readDefault("example-cottage");
    const scene = buildScene(design);
    const beds = decorate(design, scene, {
      decorateWall: ({ garden }) => garden.map(({ from, to }) => box("plastic", [from, 0, 0.1], [to, 0.1, 0.5])),
    });
    assert.ok(beds.length >= 3);
    const corners = beds.flatMap(({ positions }) =>
      Array.from({ length: positions.length / 3 }, (_, index) => ({
        x: positions[index * 3] as number,
        z: positions[index * 3 + 2] as number,
      })),
    );
    for (const { footprint } of [...design.porches, ...design.conservatories]) {
      assert.ok(corners.every((corner) => !isInside(corner, footprint)));
    }
    const upstairs = told("decorateWall", "example-family-house").filter(({ ground }) => !ground);
    assert.ok(upstairs.length > 0 && upstairs.every(({ garden }) => garden.length === 0));
  });

  it("the neighbour gets nothing, its roof neither", () => {
    const design = readDefault("example-semi-detached");
    const scene = buildScene(design);
    const ridges = decorate(design, scene, {
      decorateRoof: ({ kind, length }) => (kind === "ridge" ? [box("plastic", [0, 0, 0], [length, 0.1, 0.1])] : []),
    });
    const ours = boundsOf(scene.parts.filter(({ kind, ghost }) => kind === "roof" && !ghost));
    assert.strictEqual(ridges.length, 1);
    const box1 = boundsOf(ridges);
    assert.ok(ours && box1 && box1.min[0] >= ours.min[0] - 0.01 && box1.max[0] <= ours.max[0] + 0.01);
  });
});
