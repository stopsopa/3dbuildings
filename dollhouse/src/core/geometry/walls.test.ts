/*
 * Shared wall rules on cases small enough to calculate by hand.
 */
import assert from "node:assert";
import { describe, it } from "node:test";

import { checkScene } from "../../../tools/check-scene.ts";
import { trianglesOf, volumeOf } from "../../../tools/mesh.ts";
import type { SceneDescription } from "../build.ts";
import { buildScene } from "../build.ts";
import type { Design, Opening, Room, WallSettings } from "../schema/index.ts";
import { emptyDesign } from "../schema/index.ts";

const HEIGHT = 2.5;

function room(id: string, corners: [number, number][], walls: Record<number, Partial<WallSettings>> = {}): Room {
  const footprint = corners.map(([x, z], index) => ({ id: `${id}${index}`, x, z }));
  const settings = Object.entries(walls).map(([index, wall]) => [`${id}${index}`, { kind: "full" as const, ...wall }]);
  return { id, level: "l", footprint, walls: Object.fromEntries(settings) };
}

/** walls: 0 = left, 1 = bottom, 2 = right, 3 = top */
const box = (id: string, x: number, z: number, w: number, d: number, walls?: Record<number, Partial<WallSettings>>) =>
  room(
    id,
    [
      [x, z],
      [x, z + d],
      [x + w, z + d],
      [x + w, z],
    ],
    walls,
  );

function build(...rooms: Room[]): SceneDescription {
  return buildWith(rooms, []);
}

function buildWith(rooms: Room[], openings: Opening[]): SceneDescription {
  const design: Design = {
    ...emptyDesign(),
    walls: { exteriorThickness: 0.3, partitionThickness: 0.1 },
    levels: [{ id: "l", name: "Ground", elevation: 0, height: HEIGHT, slabThickness: 0.25 }],
    rooms,
    openings,
  };
  const scene = buildScene(design);
  assert.deepStrictEqual(scene.problems, []);
  assert.deepStrictEqual(checkScene(scene, design), []);
  return scene;
}

const wallsOf = (scene: SceneDescription) => scene.parts.filter(({ kind }) => kind === "wall");
const volume = (scene: SceneDescription) => wallsOf(scene).reduce((sum, part) => sum + volumeOf(trianglesOf(part)), 0);
const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} is not ${expected}`);

describe("walls", () => {
  it("one room: outer box minus inner box", () => {
    const scene = build(box("a", 0, 0, 4, 5));
    near(volume(scene), (4.3 * 5.3 - 3.7 * 4.7) * HEIGHT);
    assert.deepStrictEqual(scene.bounds, { min: [-0.15, 0, -0.15], max: [4.15, HEIGHT, 5.15] });
  });

  it("any angle of a corner: length of centre lines times thickness", () => {
    const scene = build(
      room("a", [
        [0, 0],
        [0, 4],
        [3, 4],
      ]),
    );
    // corners are snapped to 0.1 mm, so this one is not exact
    assert.ok(Math.abs(volume(scene) - (4 + 3 + 5) * 0.3 * HEIGHT) < 0.005);
  });

  it("fully shared wall: one thin partition with both owners", () => {
    const scene = build(box("a", 0, 0, 4, 5), box("b", 4, 0, 4, 5));
    assert.strictEqual(wallsOf(scene).length, 7);
    const shared = scene.walls.filter(({ edges }) => edges.length === 2);
    assert.deepStrictEqual(
      shared.map(({ edges, thickness, rooms }) => ({ edges, thickness, sides: [rooms.left, rooms.right].sort() })),
      [
        {
          edges: [
            { roomId: "a", edgeId: "a2" },
            { roomId: "b", edgeId: "b0" },
          ],
          thickness: 0.1,
          sides: ["a", "b"],
        },
      ],
    );
    near(volume(scene), (8.3 * 5.3 - 2 * (3.8 * 4.7)) * HEIGHT);
  });

  it("partly shared wall and T-junctions: cut at the ends of the overlap", () => {
    const scene = build(box("a", 0, 0, 4, 6), box("b", 4, 2, 3, 2));
    const cut = scene.walls.filter(({ edges }) => edges.some(({ edgeId }) => edgeId === "a2"));
    assert.deepStrictEqual(cut.map(({ edges }) => edges.length).sort(), [1, 1, 2]);
    near(Math.max(...cut.map(({ thickness }) => thickness)), 0.3);
    near(Math.min(...cut.map(({ thickness }) => thickness)), 0.1);
  });

  it("own thickness wins, of two the larger", () => {
    const scene = build(
      box("a", 0, 0, 4, 5, { 2: { thickness: 0.2 } }),
      box("b", 4, 0, 4, 5, { 0: { thickness: 0.25 } }),
    );
    near(scene.walls.find(({ edges }) => edges.length === 2)?.thickness ?? 0, 0.25);
  });

  it("none on either side removes a shared wall, none outside leaves the house open", () => {
    const open = build(box("a", 0, 0, 4, 5), box("b", 4, 0, 4, 5, { 0: { kind: "none" } }));
    assert.strictEqual(wallsOf(open).length, 6);
    near(volume(open), (8.3 * 5.3 - 7.7 * 4.7) * HEIGHT);
    const carport = build(box("a", 0, 0, 4, 5, { 1: { kind: "none" } }));
    assert.strictEqual(wallsOf(carport).length, 3);
    near(volume(carport), (4.3 * 5.15 - 3.7 * 4.85) * HEIGHT);
  });

  it("low wall ends at its height", () => {
    const scene = build(box("a", 0, 0, 4, 5, { 1: { kind: "low", height: 1 } }));
    const low = scene.walls.find(({ kind }) => kind === "low");
    assert.deepStrictEqual(low?.heights, [0, 1]);
  });

  it("different heights: the wall is as high as the higher room, above the lower one it is exterior", () => {
    const scene = build(box("a", 0, 0, 4, 5), { ...box("b", 4, 0, 4, 5), height: 2 });
    const shared = scene.walls.find(({ edges }) => edges.length === 2);
    assert.deepStrictEqual(shared?.heights, [0, 2, HEIGHT]);
    const part = scene.parts.find(({ label }) => label === "a/a2+b/b0");
    const slotOf = (x: number, above: number) => {
      const index = part?.indices.findIndex((vertex, position) => {
        const [px, py] = part.positions.slice(vertex * 3, vertex * 3 + 2) as [number, number];
        const facing = part.normals[vertex * 3] as number;
        return position % 3 === 0 && facing === Math.sign(x - 4) && Math.abs(px - x) < 1e-6 && py >= above;
      }) as number;
      return part?.groups.find(({ start, count }) => index >= start && index < start + count)?.slot;
    };
    assert.strictEqual(slotOf(4.05, 2), "wall.exterior.primary");
    assert.strictEqual(slotOf(4.05, 0), "interior.wall");
    assert.strictEqual(slotOf(3.95, 2), "interior.wall");
  });

  it("corners within 1 mm are one corner", () => {
    const scene = build(box("a", 0, 0, 4, 5), box("b", 4.0008, 0.0004, 4, 5));
    assert.strictEqual(scene.walls.filter(({ edges }) => edges.length === 2).length, 1);
  });

  it("four rooms around one corner", () => {
    const scene = build(box("a", 0, 0, 3, 3), box("b", 3, 0, 3, 3), box("c", 0, 3, 3, 3), box("d", 3, 3, 3, 3));
    near(volume(scene), (6.3 * 6.3 - 4 * 2.8 * 2.8) * HEIGHT);
  });
});

function opening(id: string, host: [string, string], values: Partial<Opening>): Opening {
  return {
    id,
    host: { roomId: host[0], edgeId: host[1] },
    offset: 1,
    sill: 0.9,
    width: 1,
    height: 1.2,
    type: "opening.passage",
    frame: "frame.upvc-white",
    pluginVersion: 1,
    params: {},
    ...values,
  };
}

describe("openings", () => {
  const wallVolume = (scene: SceneDescription) =>
    scene.parts.filter(({ kind }) => kind === "wall").reduce((sum, part) => sum + volumeOf(trianglesOf(part)), 0);
  const room = box("a", 0, 0, 4, 5);
  const full = volume(build(room));

  it("a window takes exactly width x height x thickness out of the wall", () => {
    near(wallVolume(buildWith([room], [opening("w", ["a", "a1"], {})])), full - 1 * 1.2 * 0.3);
  });

  it("a door goes down to the floor, two openings in one wall, one of them up to the top", () => {
    const scene = buildWith(
      [room],
      [opening("d", ["a", "a1"], { sill: 0, height: 2.1 }), opening("w", ["a", "a1"], { offset: 2.5, height: 1.6 })],
    );
    near(wallVolume(scene), full - 2.1 * 0.3 - 1.6 * 0.3);
  });

  it("shared wall: one hole seen from both rooms, whichever of them it was written down in", () => {
    const rooms = [room, box("b", 4, 0, 3, 5)];
    const walls = volume(build(...rooms));
    for (const host of [
      ["a", "a2"],
      ["b", "b0"],
    ] as [string, string][]) {
      near(wallVolume(buildWith(rooms, [opening("o", host, { sill: 0, height: 2 })])), walls - 2 * 0.1);
    }
    // measured from different ends: 1 m from the lower corner, 1 m from the upper one
    const fromA = buildWith(rooms, [opening("o", ["a", "a2"], {})]).openings[0]?.placed;
    const fromB = buildWith(rooms, [opening("o", ["b", "b0"], {})]).openings[0]?.placed;
    near((fromA?.start ?? 0) + (fromB?.end ?? 0), 5);
  });

  it("touching windows share a post, others need wall between them", () => {
    const pair = (offset: number) => [
      opening("w1", ["a", "a1"], { offset: 0.5, type: "window.casement" }),
      opening("w2", ["a", "a1"], { offset, type: "window.casement" }),
    ];
    const scene = buildWith([room], pair(1.5));
    assert.deepStrictEqual(
      scene.openings.map(({ placed }) => placed.joined),
      [
        { left: false, right: true },
        { left: true, right: false },
      ],
    );
    near(wallVolume(scene), full - 2 * 1.2 * 0.3);
    const close = buildScene({
      ...emptyDesign(),
      levels: [{ id: "l", name: "", elevation: 0, height: 2.5, slabThickness: 0.25 }],
      rooms: [room],
      openings: pair(1.52),
    });
    assert.deepStrictEqual(
      close.problems.map(({ code, entityId }) => [code, entityId]),
      [["openings-overlap", "w2"]],
    );
  });

  it("outside is outside, on every wall", () => {
    for (const edge of ["a0", "a1", "a2", "a3"]) {
      const scene = buildWith([room], [opening("w", ["a", edge], { type: "window.casement" })]);
      const part = scene.parts.find(({ kind }) => kind === "opening");
      const { min, max } = scene.bounds ?? { min: [0, 0, 0], max: [0, 0, 0] };
      // only the sill sticks out of the house
      const out = [min[0] + 0.15, min[2] + 0.15, 4.15 - max[0], 5.15 - max[2]].filter((far) => far < -0.001);
      assert.strictEqual(out.length, 1, edge);
      assert.ok(part);
    }
  });
});
