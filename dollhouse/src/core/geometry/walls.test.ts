/*
 * Shared wall rules on cases small enough to calculate by hand.
 */
import assert from "node:assert";
import { describe, it } from "node:test";

import { checkScene } from "../../../tools/check-scene.ts";
import { trianglesOf, volumeOf } from "../../../tools/mesh.ts";
import type { SceneDescription } from "../build.ts";
import { buildScene } from "../build.ts";
import type { Design, Room, WallSettings } from "../schema/index.ts";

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
  const design: Design = {
    schemaVersion: 1,
    meta: {},
    walls: { exteriorThickness: 0.3, partitionThickness: 0.1 },
    levels: [{ id: "l", name: "Ground", elevation: 0, height: HEIGHT }],
    rooms,
    site: { northDeg: 0 },
  };
  const scene = buildScene(design);
  assert.deepStrictEqual(scene.problems, []);
  assert.deepStrictEqual(checkScene(scene, design), []);
  return scene;
}

const volume = (scene: SceneDescription) => scene.parts.reduce((sum, part) => sum + volumeOf(trianglesOf(part)), 0);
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
    assert.strictEqual(scene.parts.length, 7);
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
    assert.strictEqual(open.parts.length, 6);
    near(volume(open), (8.3 * 5.3 - 7.7 * 4.7) * HEIGHT);
    const carport = build(box("a", 0, 0, 4, 5, { 1: { kind: "none" } }));
    assert.strictEqual(carport.parts.length, 3);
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
        return position % 3 === 0 && facing * (x - 4) > 0.5 * Math.abs(x - 4) && Math.abs(px - x) < 1e-6 && py >= above;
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
