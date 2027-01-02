import assert from "node:assert";
import { describe, it } from "node:test";

import { checkScene } from "../../../tools/check-scene.ts";
import { randomHouse } from "../../../tools/random-house.ts";
import { buildScene } from "../../core/build.ts";
import { createSequentialIds } from "../../core/ids.ts";
import type { Design, Point, Room } from "../../core/schema/index.ts";
import { emptyDesign, idsOf } from "../../core/schema/index.ts";
import { addLevel, removeLevel, updateLevel } from "./commands.ts";
import { addChimney, addPlane, coverRooms, deleteRoof, moveRoof, reshape, updateRoof } from "./roof-commands.ts";

const box = (id: string, level: string, x: number, z: number, width: number, depth: number): Room => ({
  id,
  level,
  walls: {},
  footprint: [
    { x, z },
    { x, z: z + depth },
    { x: x + width, z: z + depth },
    { x: x + width, z },
  ].map((corner, index) => ({ id: `${id}-${index}`, ...corner })),
});
const GROUND = "level-ground";
const house = (...rooms: Room[]): Design => ({ ...emptyDesign(), rooms });
const upstairs = (design: Design, ...rooms: Room[]): Design => {
  const added = addLevel(design, createSequentialIds(idsOf(design))).design;
  return { ...added, rooms: [...added.rooms, ...rooms] };
};
const cover = (design: Design) => coverRooms(design, createSequentialIds(idsOf(design))).design;
const sizes = ({ roofs }: Design) =>
  roofs.map(({ type, footprint }) => {
    const side = (axis: keyof Point) => {
      const places = footprint.map((corner) => corner[axis]);
      return (Math.max(...places) - Math.min(...places)).toFixed(2);
    };
    return `${type} ${side("x")} x ${side("z")}`;
  });
/** is every place of every room under a roof or a floor */
const isCovered = (design: Design) => {
  const scene = buildScene(design);
  assert.deepStrictEqual(
    scene.problems.filter(({ code }) => code.startsWith("roof")),
    [],
  );
  assert.deepStrictEqual(checkScene(scene, design), []);
};

describe("roof over rooms", () => {
  it("one rectangle, also made of several rooms: one roof to the outer side of the walls", () => {
    const design = cover(house(box("a", GROUND, 0, 0, 5, 4), box("b", GROUND, 5, 0, 3, 4)));
    assert.deepStrictEqual(sizes(design), ["gable 8.30 x 4.30"]);
    isCovered(design);
  });

  it("L: main roof and a wing going into it up to its ridge, one group", () => {
    const design = cover(house(box("a", GROUND, 0, 0, 10, 6), box("b", GROUND, 0, 6, 4, 4)));
    assert.deepStrictEqual(sizes(design), ["gable 10.30 x 6.30", "gable 4.30 x 7.15"]);
    assert.ok(design.roofs[0]?.group && design.roofs[0].group === design.roofs[1]?.group);
    isCovered(design);
  });

  it("T and U, and a wing wider than what it runs into", () => {
    for (const [count, rooms] of [
      [2, [box("a", GROUND, 0, 0, 12, 5), box("b", GROUND, 4, 5, 4, 5)]],
      [3, [box("a", GROUND, 0, 0, 12, 5), box("b", GROUND, 0, 5, 4, 5), box("c", GROUND, 8, 5, 4, 5)]],
      // the widest rectangle is over both rooms, its ends get their own
      [3, [box("a", GROUND, 0, 0, 12, 5), box("b", GROUND, 1, 5, 9, 2)]],
    ] as const) {
      const design = cover(house(...rooms));
      assert.strictEqual(design.roofs.length, count);
      isCovered(design);
      const tops = buildScene(design)
        .parts.filter(({ kind }) => kind === "roof")
        .map(({ entityId, positions }) => ({ entityId, top: Math.max(...positions.filter((_, at) => at % 3 === 1)) }));
      const main = Math.max(...tops.filter(({ entityId }) => entityId === design.roofs[0]?.id).map(({ top }) => top));
      assert.ok(
        tops.every(({ top }) => top < main + 0.05),
        "nothing sticks out above the main roof",
      );
    }
  });

  it("beside a higher floor: one slope rising to its wall. Balconies stay open", () => {
    const ground = house(box("a", GROUND, 0, 0, 8, 5), box("b", GROUND, 8, 1, 3, 3));
    const balcony: Room = { ...box("c", "level-1", 0, 5, 3, 1.5), walls: { "c-1": { kind: "low" } } };
    const design = cover(upstairs(ground, box("u", "level-1", 0, 0, 8, 5), balcony));
    assert.deepStrictEqual(sizes(design), ["mono 3.15 x 3.30", "gable 8.30 x 5.30"]);
    assert.deepStrictEqual(
      design.roofs.map(({ coversLevel }) => coversLevel),
      [GROUND, "level-1"],
    );
    isCovered(design);
  });

  it("pressed again nothing happens, odd angles get a flat roof", () => {
    const design = cover(house(box("a", GROUND, 0, 0, 5, 4)));
    assert.strictEqual(cover(design), design);
    const odd = box("a", GROUND, 0, 0, 5, 4);
    (odd.footprint[0] as Point).x = -2;
    const flat = cover(house(odd));
    assert.deepStrictEqual(
      flat.roofs.map(({ type }) => type),
      ["flat"],
    );
    isCovered(flat);
  });

  it("any random house: every roof can be built", () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const bare = { ...randomHouse(seed), icons: [], roofs: [], chimneys: [], porches: [], conservatories: [] };
      const design = { ...bare, openings: bare.openings.filter(({ host }) => "roomId" in host) };
      isCovered(cover(design));
    }
  });
});

describe("roofs are edited", () => {
  const start = cover(house(box("a", GROUND, 0, 0, 10, 6), box("b", GROUND, 0, 6, 4, 4)));
  const [main, wing] = start.roofs as [Design["roofs"][number], Design["roofs"][number]];

  it("a group shares slope and height, not its types", () => {
    const steeper = updateRoof(start, wing.id, { pitchDeg: 50, type: "hip" });
    assert.deepStrictEqual(
      steeper.roofs.map(({ pitchDeg, type }) => [pitchDeg, type]),
      [
        [50, "gable"],
        [50, "hip"],
      ],
    );
    const alone = updateRoof(updateRoof(start, wing.id, { group: undefined }), wing.id, { pitchDeg: 20 });
    assert.deepStrictEqual(
      alone.roofs.map(({ pitchDeg }) => pitchDeg),
      [40, 20],
    );
  });

  it("moves and leaves with what stands on it", () => {
    const { design } = addChimney(start, createSequentialIds(idsOf(start)), main.id, { x: 5, z: 3 });
    const moved = moveRoof(design, main.id, { x: 1, z: 0 });
    assert.strictEqual(moved.chimneys[0]?.x, 6);
    assert.deepStrictEqual(deleteRoof(design, main.id).chimneys, []);
  });

  it("rectangle stays one when a corner or a side is dragged, others are free", () => {
    const corner = { part: "corner" as const, id: main.footprint[0]?.id as string };
    const places = (outline: Point[] | null) => outline?.map(({ x, z }) => [x, z]);
    assert.deepStrictEqual(places(reshape(main.footprint, corner, { x: -1, z: -2 }, true)), [
      [-1.15, -2.15],
      [-1.15, 6.15],
      [10.15, 6.15],
      [10.15, -2.15],
    ]);
    assert.deepStrictEqual(places(reshape(main.footprint, corner, { x: -1, z: -2 }, false))?.[1], [-0.15, 6.15]);
    const edge = { part: "edge" as const, id: main.footprint[0]?.id as string };
    assert.deepStrictEqual(places(reshape(main.footprint, edge, { x: -1, z: 5 }, true))?.slice(0, 2), [
      [-1.15, -0.15],
      [-1.15, 6.15],
    ]);
    assert.strictEqual(reshape(main.footprint, edge, { x: 20, z: 0 }, true), null);
  });

  it("stay on top when floors are changed, added and removed", () => {
    const base = (design: Design) => design.roofs[0]?.baseElevation;
    assert.strictEqual(base(start), 2.7);
    const higher = updateLevel(start, GROUND, { height: 3 });
    assert.strictEqual(base(higher), 3);
    const { design: added, levelId } = addLevel(start, createSequentialIds(idsOf(start)));
    assert.deepStrictEqual([base(added), added.roofs[0]?.coversLevel], [5.4, levelId]);
    assert.deepStrictEqual(removeLevel(added, levelId).roofs, start.roofs);
  });

  it("slope by hand: water runs over the side drawn first", () => {
    const points = [
      { x: 0, z: 6 },
      { x: 10, z: 6 },
      { x: 10, z: 3 },
      { x: 0, z: 3 },
    ];
    const bare = { ...start, roofs: [] };
    const ids = createSequentialIds(idsOf(start));
    const first = addPlane(bare, ids, points, null);
    assert.strictEqual(first?.design.roofs[0]?.customPlanes[0]?.fallDirectionDeg, 180);
    // the second one joins it
    const second = addPlane(
      first.design,
      ids,
      points.map(({ x, z }) => ({ x, z: 6 - z })),
      first.roofId,
    );
    assert.strictEqual(second?.design.roofs.length, 1);
    assert.strictEqual(second.design.roofs[0]?.customPlanes[1]?.fallDirectionDeg, 0);
  });
});
