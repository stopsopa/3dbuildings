import assert from "node:assert";
import { describe, it } from "node:test";

import { createSequentialIds } from "../../core/ids.ts";
import { emptyDesign } from "../../core/schema/index.ts";
import type { Design, Point } from "../../core/schema/types.ts";
import { validateDesign } from "../../core/schema/validate.ts";
import { addRoom } from "./commands.ts";
import { coverRooms } from "./roof-commands.ts";
import {
  addFence,
  addGround,
  addPointAfter,
  addPointAt,
  changeFenceType,
  removePoint,
  addProp,
  deleteFromSite,
  duplicateProp,
  moveFence,
  previewProp,
  turnProp,
} from "./site-commands.ts";
import { buildScene } from "../../core/build.ts";
import { houseMiddle, streetDriveway } from "../../core/site/place.ts";
import { dragSite, pickSite, removeDriveway, snapSite, STREET } from "./site-tools.ts";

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

describe("kinds of fences, things with doors", () => {
  it("a hedge along the same line: height is kept, what it does not know is gone, a street is no fence", () => {
    const { design, fenceId } = fence;
    const hedge = changeFenceType(design, fenceId, "fence.hedge");
    const [before, after] = [design, hedge].map(({ site }) => site.fences.find(({ id }) => id === fenceId));
    assert.strictEqual(after?.type, "fence.hedge");
    assert.deepStrictEqual(after?.path, before?.path);
    assert.deepStrictEqual([after?.params["height"], after?.params["ownColor"]], [before?.params["height"], undefined]);
    assert.ok(validateDesign(hedge).ok);
    assert.strictEqual(changeFenceType(design, fenceId, "street.road"), design);
    assert.strictEqual(changeFenceType(design, fenceId, "fence.nobody"), design);
  });

  it("the door of a shed opens to the outside", () => {
    const shed = addProp(house, ids, { type: "prop.shed", x: 12, z: 2, rotationDeg: 0 });
    const [door, ...more] = buildScene(shed.design).parts.filter(({ kind, swing }) => kind === "prop" && swing);
    assert.ok(door?.swing && more.length === 0);
    assert.strictEqual(door.swing.kind, "opens");
    assert.ok(door.swing.degrees > 90);
  });
});

describe("lines stick to horizontal and vertical", () => {
  const drag = (type: string, path: Point[], index: number, to: Point, more: object = {}) => {
    const line = made(addFence(house, ids, path, false, type));
    const id = line.design.site.fences.at(-1)?.path[index]?.id as string;
    const held = { kind: "fence", roomId: null, fenceId: line.fenceId, grip: { part: "corner", id } } as const;
    const { design } = dragSite(line.design, held, path[index] as Point, to, { ...options, ...more });
    return design.site.fences.at(-1)?.path.map(({ x, z }) => [x, z]);
  };
  const street = [at(-20, 12), at(20, 12)];

  it("the end of a street goes to the side or up, and anywhere with the modifier", () => {
    assert.deepStrictEqual(drag(STREET, street, 1, at(25, 15))?.[1], [25, 12]);
    assert.deepStrictEqual(drag(STREET, street, 1, at(-18, 30))?.[1], [-20, 30]);
    assert.deepStrictEqual(drag(STREET, street, 1, at(25, 15), { alone: true })?.[1], [25, 15]);
    // one which was slanted becomes straight
    assert.deepStrictEqual(drag(STREET, [at(-20, 12), at(20, 14)], 1, at(21, 14.4))?.[1], [21, 12]);
  });

  it("a bend takes its neighbours along, a hose does not stick", () => {
    const bent = [at(-20, 12), at(20, 12), at(20, 30)];
    assert.deepStrictEqual(drag("fence.timber-panel", bent, 1, at(22, 14)), [
      [-20, 14],
      [22, 14],
      [22, 30],
    ]);
    assert.deepStrictEqual(drag("fence.timber-panel", bent, 1, at(22, 14), { alone: true }), [
      [-20, 12],
      [22, 14],
      [20, 30],
    ]);
    assert.deepStrictEqual(drag("hose.garden", street, 1, at(25, 15))?.[1], [25, 15]);
  });

  it("free shape of ground: straight sides stay straight", () => {
    const shape = [at(-12, 12), at(-6, 12), at(-6, 16), at(-9, 16), at(-9, 20), at(-12, 20)];
    const patch = made(addGround(house, ids, shape));
    const corner = patch.design.site.ground.at(-1)?.outline.find(({ x, z }) => x === -6 && z === 16);
    const grip = { part: "corner", id: corner?.id as string } as const;
    const held = { kind: "ground", roomId: null, groundId: patch.groundId, grip } as const;
    const { design } = dragSite(patch.design, held, at(-6, 16), at(-4, 17), options);
    const outline = design.site.ground.at(-1)?.outline ?? [];
    assert.ok(
      outline.every(({ x, z }, index) => {
        const next = outline[(index + 1) % outline.length];
        return x === next?.x || z === next?.z;
      }),
    );
    assert.ok(outline.some(({ x, z }) => x === -4 && z === 17));
  });
});

describe("driveway of a street", () => {
  const street = made(addFence(house, ids, [at(-20, 12), at(26, 12)], false, STREET));
  const selected = { kind: "fence", roomId: null, fenceId: street.fenceId } as const;
  const cornersOf = (design: Design) => {
    const line = design.site.fences.find(({ id }) => id === street.fenceId);
    const place = line ? streetDriveway(line, houseMiddle(design)) : null;
    return place?.corners.map(({ x, z }) => [x, z].map((value) => Math.round(value * 100) / 100)) ?? null;
  };
  const drag = (from: Point, to: Point, alone = false, design: Design = street.design) => {
    const held = pickSite(design, from, 0.3, selected);
    assert.ok(held?.kind === "fence" && held.grip?.part === "edge");
    return dragSite(design, held, from, to, { ...options, alone }).design;
  };

  it("lies opposite the house", () => {
    assert.deepStrictEqual(cornersOf(street.design), [
      [1.4, 7.75],
      [1.4, 3.75],
      [4.6, 3.75],
      [4.6, 7.75],
    ]);
  });

  it("a corner makes it wider and longer, the other side stays, it keeps its right angles", () => {
    assert.deepStrictEqual(cornersOf(drag(at(4.6, 3.75), at(6.63, 2.73))), [
      [1.4, 7.75],
      [1.4, 2.75],
      [6.6, 2.75],
      [6.6, 7.75],
    ]);
    // at the street: only wider
    assert.deepStrictEqual(cornersOf(drag(at(1.4, 7.75), at(0.4, 5))), [
      [0.4, 7.75],
      [0.4, 3.75],
      [4.6, 3.75],
      [4.6, 7.75],
    ]);
  });

  it("with the modifier a corner moves alone: any shape with four corners, and it is built so", () => {
    const first = drag(at(4.6, 3.75), at(7.6, 2.75), true);
    const shaped = drag(at(1.4, 7.75), at(0.4, 7.75), true, first);
    const corners = [
      [0.4, 7.75],
      [1.4, 3.75],
      [7.6, 2.75],
      [4.6, 7.75],
    ];
    assert.deepStrictEqual(cornersOf(shaped), corners);
    assert.deepStrictEqual(validateDesign(shaped).findings, []);
    const { positions } = buildScene(shaped).parts.find(({ entityId }) => entityId === street.fenceId) ?? {
      positions: [],
    };
    const places = new Set(
      Array.from({ length: positions.length / 3 }, (_, index) =>
        [positions[index * 3] as number, positions[index * 3 + 2] as number]
          .map((v) => Math.round(v * 100) / 100)
          .join(),
      ),
    );
    corners.forEach((corner) => assert.ok(places.has(corner.join()), corner.join()));
  });

  it("all of it moves along the street, never too narrow, and can be taken away", () => {
    assert.deepStrictEqual(
      cornersOf(drag(at(3, 5), at(5, 2)))?.map(([x]) => x),
      [3.4, 3.4, 6.6, 6.6],
    );
    assert.deepStrictEqual(
      cornersOf(drag(at(4.6, 7.75), at(-9, 7.75)))?.map(([x]) => x),
      [1.4, 1.4, 2.9, 2.9],
    );
    assert.strictEqual(cornersOf(removeDriveway(street.design, street.fenceId)), null);
  });
});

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

describe("points of a line", () => {
  const hose = made(addFence(house, ids, [at(-0.15, 2), at(-3, 2), at(-3, 6)], false, "hose.garden"));
  const pathOf = (design: Design) => design.site.fences[0]?.path ?? [];
  const xz = (design: Design) => pathOf(design).map(({ x, z }) => [x, z]);

  it("added where the line is clicked, in the middle after a chosen one, and beyond the end", () => {
    const clicked = made(addPointAt(hose.design, ids, hose.fenceId, at(-2, 2.1)));
    assert.deepStrictEqual(xz(clicked.design)[1], [-2, 2]);
    const second = pathOf(hose.design)[1]?.id;
    assert.deepStrictEqual(xz(made(addPointAfter(hose.design, ids, hose.fenceId, second)).design)[2], [-3, 4]);
    assert.deepStrictEqual(xz(made(addPointAfter(hose.design, ids, hose.fenceId, undefined)).design)[3], [-3, 7]);
  });

  it("removed one by one, two always stay. Ground keeps three corners", () => {
    const [first, second, third] = pathOf(hose.design);
    const shorter = removePoint(hose.design, hose.fenceId, second?.id as string);
    assert.deepStrictEqual(
      pathOf(shorter).map(({ id }) => id),
      [first?.id, third?.id],
    );
    assert.strictEqual(removePoint(shorter, hose.fenceId, third?.id as string), shorter);
    const corner = (design: Design) => design.site.ground[0]?.outline[0]?.id as string;
    const triangle = removePoint(lawn.design, lawn.groundId, corner(lawn.design));
    assert.strictEqual(triangle.site.ground[0]?.outline.length, 3);
    assert.strictEqual(removePoint(triangle, lawn.groundId, corner(triangle)), triangle);
  });
});

describe("leaning", () => {
  it("a hoop beside a wall is mounted on it: its pole is in the wall. Far away it stands where it was put", () => {
    const put = addProp(house, ids, { type: "prop.basketball-hoop", x: 3, z: 4.9, rotationDeg: 90 });
    const own = put.design.site.props.find(({ id }) => id === put.propId);
    const beside = addProp(house, ids, { type: "prop.bicycle", x: 3, z: 4.6, rotationDeg: 0 });
    const bicycle = beside.design.site.props.find(({ id }) => id === beside.propId);
    assert.ok(own && bicycle);
    // both know the same wall
    const surface = bicycle.z - 0.634 / 2;
    assert.strictEqual(own.rotationDeg, 180);
    assert.ok(Math.abs(own.z - 0.365 - surface) < 0.002, `${own.z} ${surface}`);
    const away = addProp(house, ids, { type: "prop.basketball-hoop", x: 3, z: 9, rotationDeg: 90 });
    const free = away.design.site.props.find(({ id }) => id === away.propId);
    assert.deepStrictEqual([free?.z, free?.rotationDeg], [9, 90]);
  });

  it("beside a wall it leans and touches it, T turns it around, taken away it stands", () => {
    const put = addProp(house, ids, { type: "prop.bicycle", x: 3, z: 4.6, rotationDeg: 0 });
    const own = (design: Design) => design.site.props[0] as Design["site"]["props"][number];
    const leaning = own(put.design);
    assert.strictEqual(leaning.params["lean"], "right");
    // lower wall: its outer side is at 4.15
    const outline = previewProp(house, { type: "prop.bicycle", x: 3, z: 4.6, rotationDeg: 0 }).outline;
    assert.ok(Math.abs(Math.min(...outline.map(({ z }) => z)) - 4.15) < 0.01);
    const turned = own(turnProp(put.design, put.propId));
    assert.strictEqual(turned.params["lean"], "left");
    assert.strictEqual(Math.abs(turned.rotationDeg - leaning.rotationDeg), 180);
    const thing = { kind: "prop" as const, roomId: null, propId: put.propId };
    const away = own(dragSite(put.design, thing, at(3, 4.5), at(3, 8), options).design);
    assert.strictEqual(away.params["lean"], "no");
    assert.ok(away.z > 7.5);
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
