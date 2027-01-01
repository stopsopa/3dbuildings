import assert from "node:assert";
import { describe, it } from "node:test";

import { createSequentialIds } from "../../core/ids.ts";
import { emptyDesign } from "../../core/schema/index.ts";
import type { Design, Point } from "../../core/schema/types.ts";
import { validateDesign } from "../../core/schema/validate.ts";
import { addRoom } from "./commands.ts";
import { coverRooms } from "./roof-commands.ts";
import { addFence, addGround, addProp, deleteFromSite, duplicateProp, moveFence } from "./site-commands.ts";
import { dragSite, pickSite, snapSite } from "./site-tools.ts";

const ids = createSequentialIds();
const box = (x: number, z: number, width: number, depth: number): Point[] => [
  { x, z },
  { x: x + width, z },
  { x: x + width, z: z + depth },
  { x, z: z + depth },
];
const options = { reach: 0.3, grid: true, free: false };
const made = <T>(value: T | null): T => {
  assert.ok(value);
  return value;
};
const at = (x: number, z: number): Point => ({ x, z });

const house = addRoom(emptyDesign(), ids, "level-ground", box(0, 0, 6, 4)).design;
const lawn = made(addGround(house, ids, box(-5, -5, 20, 15)));
const drive = made(addGround(lawn.design, ids, box(8, 2, 3, 8)));
const fence = made(addFence(drive.design, ids, [at(-5, 10), at(-5, -5), at(15, -5)], false));
const car = addProp(fence.design, ids, { type: "prop.car", x: 9.5, z: 6, rotationDeg: 0 });
const garden: Design = car.design;

describe("garden commands", () => {
  it("first patch is a lawn, one on it a drive, both turned the right way", () => {
    assert.deepStrictEqual(
      garden.site.ground.map(({ type }) => type),
      ["ground.grass", "ground.block-paving"],
    );
    assert.deepStrictEqual(validateDesign(garden).findings, []);
    assert.strictEqual(addGround(house, ids, [at(0, 0), at(1, 0)]), null);
    assert.strictEqual(addFence(house, ids, [at(0, 0)], false), null);
  });

  it("one point of a fence moves, or all of it", () => {
    const [first] = fence.design.site.fences;
    const one = moveFence(garden, fence.fenceId, at(1, 0), first?.path[1]?.id).site.fences[0];
    assert.deepStrictEqual(
      one?.path.map(({ x }) => x),
      [-5, -4, 15],
    );
    const all = moveFence(garden, fence.fenceId, at(1, 0)).site.fences[0];
    assert.deepStrictEqual(
      all?.path.map(({ x }) => x),
      [-4, -4, 16],
    );
  });

  it("copy of a thing stands beside it, deleting takes only what was named", () => {
    const copy = duplicateProp(garden, ids, car.propId);
    const [first, second] = copy.design.site.props;
    assert.ok((second?.x as number) - (first?.x as number) > 4);
    const left = deleteFromSite(garden, drive.groundId).site;
    assert.deepStrictEqual([left.ground.length, left.fences.length, left.props.length], [1, 1, 1]);
  });

  it("the neighbour gets a roof of his own", () => {
    const next = addRoom(house, ids, "level-ground", box(6, 0, 6, 4)).design;
    const both = coverRooms(next, ids);
    assert.strictEqual(both.roofIds.length, 1);
    const rooms = next.rooms.map((room, index) => (index === 1 ? { ...room, ghost: true } : room));
    assert.strictEqual(coverRooms({ ...next, rooms }, ids).roofIds.length, 2);
  });
});

describe("garden under the pointer", () => {
  it("the thing on the drive on the lawn: the smallest one is picked", () => {
    const kindAt = (x: number, z: number) => pickSite(garden, at(x, z), 0.2, null);
    assert.strictEqual(kindAt(9.5, 6)?.kind, "prop");
    assert.deepStrictEqual(kindAt(8.3, 9.5), { kind: "ground", roomId: null, groundId: drive.groundId });
    assert.deepStrictEqual(kindAt(-3, 8), { kind: "ground", roomId: null, groundId: lawn.groundId });
    assert.strictEqual(kindAt(-5.1, 0)?.kind, "fence");
    assert.strictEqual(kindAt(30, 30), null);
  });

  it("ground clicks to the outer side of the house and to other ground", () => {
    assert.ok(Math.abs(snapSite(garden, at(6.3, 1.5), options).point.x - 6.15) < 1e-6);
    assert.deepStrictEqual(snapSite(garden, at(8.1, 2.1), options).point, at(8, 2));
    assert.deepStrictEqual(snapSite(garden, at(8.1, 2.1), { ...options, free: true }).point, at(8.1, 2.1));
  });

  it("corner of a rectangle takes its sides along, a side moves alone, a thing goes to the grid", () => {
    const corner = garden.site.ground[1]?.outline.find(({ x, z }) => x === 11 && z === 10);
    const grip = { part: "corner" as const, id: corner?.id as string };
    const picked = pickSite(garden, at(11, 10), 0.2, { kind: "ground", roomId: null, groundId: drive.groundId });
    assert.deepStrictEqual(picked, { kind: "ground", roomId: null, groundId: drive.groundId, grip });
    const dragged = dragSite(garden, picked, at(11, 10), at(12, 8), options).design.site.ground[1]?.outline ?? [];
    assert.deepStrictEqual(
      [Math.max(...dragged.map(({ x }) => x)), Math.max(...dragged.map(({ z }) => z)), dragged.length],
      [12, 8, 4],
    );
    const thing = { kind: "prop" as const, roomId: null, propId: car.propId };
    const moved = dragSite(garden, thing, at(9, 6), at(9.52, 6.48), options).design.site.props[0];
    assert.deepStrictEqual([moved?.x, moved?.z], [10, 6.5]);
  });
});
