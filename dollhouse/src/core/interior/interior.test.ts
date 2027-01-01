import assert from "node:assert";
import { describe, it } from "node:test";

import { checkScene } from "../../../tools/check-scene.ts";
import { isWatertight, trianglesOf, volumeOf } from "../../../tools/mesh.ts";
import { buildScene } from "../build.ts";
import { outlineArea, signedOutline } from "../geometry/plane.ts";
import type { Part, Shape } from "../parts.ts";
import { assemble, beam, slab } from "../parts.ts";
import type { Design, Stairs } from "../schema/index.ts";
import { emptyDesign, STAIR_TYPES } from "../schema/index.ts";
import { railingPiece } from "./railings.ts";
import { layStairs, stairwell } from "./stairs.ts";

const stairsOf = (values: Partial<Stairs> = {}): Stairs => ({
  id: "s",
  fromLevel: "l1",
  toLevel: "l2",
  type: "straight",
  turn: "right",
  x: 4,
  z: 7,
  rotationDeg: 0,
  width: 1,
  railing: { left: true, right: true },
  ...values,
});
const corners = (p: string): Design["rooms"][number]["footprint"] => [
  { id: `${p}1`, x: 0, z: 0 },
  { id: `${p}2`, x: 0, z: 8 },
  { id: `${p}3`, x: 8, z: 8 },
  { id: `${p}4`, x: 8, z: 0 },
];
const twoFloors = (values: Partial<Design> = {}): Design => ({
  ...emptyDesign(),
  levels: [
    { id: "l1", name: "Ground", elevation: 0, height: 2.7, slabThickness: 0.25 },
    { id: "l2", name: "First", elevation: 2.7, height: 2.5, slabThickness: 0.25 },
  ],
  rooms: [
    { id: "a", level: "l1", footprint: corners("a"), walls: {} },
    { id: "b", level: "l2", footprint: corners("b"), walls: {} },
  ],
  ...values,
});
const near = (actual: number, expected: number, by = 1e-6) =>
  assert.ok(Math.abs(actual - expected) < by, `${actual} is not ${expected}`);
const whole = (shapes: Shape[]): Part =>
  assemble({ entityId: "x", kind: "x", level: "l", label: "x" }, shapes, {
    point: (local) => local,
    direction: (local) => local,
  });

describe("stairs", () => {
  it("number of steps from the height, all equally high, the last one is the floor above", () => {
    for (const type of STAIR_TYPES) {
      const layout = layStairs(stairsOf({ type }), 2.7);
      assert.strictEqual(layout.steps, 15);
      near(layout.rise, 0.18);
      assert.strictEqual(layout.treads.length, 14);
      near(layout.treads.at(-1)?.top ?? 0, 2.7 - 0.18);
    }
  });

  it("steps lie inside of the outline, side by side, in every direction and both turns", () => {
    for (const type of STAIR_TYPES) {
      for (const turn of ["left", "right"] as const) {
        for (const rotationDeg of [0, 90, 200]) {
          const { treads, outline } = layStairs(stairsOf({ type, turn, rotationDeg }), 2.7);
          assert.ok(signedOutline(outline) < 0, `${type} ${turn}`);
          assert.ok(treads.every((tread) => signedOutline(tread.corners) < 0));
          const steps = treads.reduce((sum, tread) => sum + outlineArea(tread.corners), 0);
          assert.ok(steps <= outlineArea(outline) + 1e-9, `${type} ${turn} ${rotationDeg}`);
        }
      }
    }
  });

  it("length: as wanted, between what can be walked on, steps stay equally high", () => {
    for (const type of STAIR_TYPES) {
      const longer = layStairs(stairsOf({ type, length: 5.2 }), 2.7);
      near(longer.length, 5.2);
      assert.strictEqual(longer.steps, 15);
      assert.ok(longer.tread > 0.3);
      assert.strictEqual(layStairs(stairsOf({ type, length: 0.5 }), 2.7).length, longer.lengths.min);
    }
    near(layStairs(stairsOf({ length: 5.2 }), 2.7).walk.at(-1)?.z ?? 0, 7 - 5.2);
  });

  it("the way up: straight ahead, L ends at the side, U comes back", () => {
    const end = (values: Partial<Stairs>) => layStairs(stairsOf(values), 2.7).walk.at(-1) ?? { x: 0, z: 0 };
    assert.ok(end({}).z < 7 - 3);
    assert.ok(end({ type: "L" }).x > 5 && end({ type: "L", turn: "left" }).x < 3);
    near(end({ type: "U" }).x, 4 + 1.1);
    assert.ok(Math.abs(end({ type: "U" }).z - 7) < 0.3);
    assert.ok(end({ rotationDeg: 90 }).x > 4 + 3);
  });

  it("over the first steps of straight stairs the floor goes on, people fit under it", () => {
    const stairs = stairsOf();
    const layout = layStairs(stairs, 2.7);
    const { hole } = stairwell(stairs, layout, 0.25);
    const area = outlineArea(hole);
    assert.ok(area < outlineArea(layout.outline) && area > outlineArea(layout.outline) * 0.7);
    assert.ok(signedOutline(hole) < 0);
  });
});

describe("floors", () => {
  it("volume of a slab is area times thickness, minus the stairwell", () => {
    const plain = buildScene(twoFloors());
    const floor = (scene: ReturnType<typeof buildScene>, id: string) =>
      volumeOf(trianglesOf(scene.parts.find(({ label }) => label === `floor/${id}`) as Part));
    near(floor(plain, "b"), 64 * 0.26);
    near(floor(plain, "a"), 64 * 0.01);
    const stairs = stairsOf();
    const design = twoFloors({ stairs: [stairs] });
    const scene = buildScene(design);
    assert.deepStrictEqual(scene.problems, []);
    assert.deepStrictEqual(checkScene(scene, design), []);
    const { hole } = stairwell(stairs, layStairs(stairs, 2.7), 0.25);
    near(floor(scene, "b"), (64 - outlineArea(hole)) * 0.26, 0.001);
    near(floor(scene, "a"), 64 * 0.01);
  });

  it("stairwell has a railing on three sides, none where a wall stands", () => {
    const well = (x: number) => {
      const scene = buildScene(twoFloors({ stairs: [stairsOf({ x })] }));
      return scene.parts.find(({ label }) => label === "well/s")?.indices.length ?? 0;
    };
    assert.ok(well(4) > well(0.66) && well(0.66) > 0);
  });

  it("several holes, and one over the border of two rooms", () => {
    const design = twoFloors({
      rooms: [
        { id: "a", level: "l1", footprint: corners("a"), walls: {} },
        ...[0, 4].map((z, index) => ({
          id: `b${index}`,
          level: "l2",
          walls: {},
          footprint: [
            { id: `b${index}1`, x: 0, z },
            { id: `b${index}2`, x: 0, z: z + 4 },
            { id: `b${index}3`, x: 8, z: z + 4 },
            { id: `b${index}4`, x: 8, z },
          ],
        })),
      ],
      stairs: [stairsOf({ x: 2 }), stairsOf({ id: "t", x: 6, type: "U", z: 3 })],
    });
    assert.deepStrictEqual(checkScene(buildScene(design), design), []);
  });
});

describe("shapes", () => {
  it("slab with a hole, whichever way round its rings are listed", () => {
    const square = (from: number, to: number) => [
      { x: from, z: from },
      { x: from, z: to },
      { x: to, z: to },
      { x: to, z: from },
    ];
    const info = { entityId: "x", kind: "slab", level: "l", label: "x" };
    for (const [outline, hole] of [
      [square(0, 4), square(1, 2)],
      [square(0, 4).reverse(), square(1, 2)],
      [square(0, 4), square(1, 2).reverse()],
    ] as const) {
      const part = slab(info, [outline, hole], 0, 0.5, { top: "slab.edge", bottom: "slab.edge", edge: "slab.edge" });
      assert.ok(isWatertight(trianglesOf(part)));
      near(volumeOf(trianglesOf(part)), (16 - 1) * 0.5);
    }
  });

  it("beam going up is closed and as big as it should be", () => {
    const part = whole([beam("railing.exterior", [0, 0, 0], [3, 2, 4], 0.1, 0.2)]);
    assert.ok(isWatertight(trianglesOf(part)));
    near(volumeOf(trianglesOf(part)), 5 * 0.1 * 0.2, 0.001);
  });

  it("railing in all styles, level and going up", () => {
    for (const style of ["bars", "panel", "glass"] as const) {
      for (const rise of [0, 1.5]) {
        const part = whole(railingPiece({ x: 0, z: 0, y: 0 }, { x: 2, z: 1, y: rise }, 1, style));
        assert.ok(isWatertight(trianglesOf(part)) && volumeOf(trianglesOf(part)) > 0, `${style} ${rise}`);
      }
    }
    assert.deepStrictEqual(railingPiece({ x: 0, z: 0, y: 0 }, { x: 0.01, z: 0, y: 0 }, 1, "bars"), []);
  });
});
