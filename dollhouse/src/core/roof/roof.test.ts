import assert from "node:assert";
import { describe, it } from "node:test";

import { readDefault } from "../../../tests/helpers/fixtures.ts";
import { checkScene } from "../../../tools/check-scene.ts";
import { faceVector, triangleArea, trianglesOf, volumeOf } from "../../../tools/mesh.ts";
import type { SceneDescription } from "../build.ts";
import { buildScene } from "../build.ts";
import type { AnnexRoof, Design, Opening, Point, Roof, Room } from "../schema/index.ts";
import { emptyDesign } from "../schema/index.ts";
import { gapsOf } from "./planes.ts";

const HEIGHT = 2.5;
/** counter-clockwise: 0 = left, 1 = bottom, 2 = right, 3 = top of the plan */
const corners = (name: string, x: number, z: number, width: number, depth: number) =>
  [
    { x, z },
    { x, z: z + depth },
    { x: x + width, z: z + depth },
    { x: x + width, z },
  ].map((point, index) => ({ id: `${name}-${index}`, ...point }));

const room = (id: string, x: number, z: number, width: number, depth: number, level = "l0"): Room => ({
  id,
  level,
  footprint: corners(id, x, z, width, depth),
  walls: {},
});

const looks: Omit<AnnexRoof, "type"> = {
  pitchDeg: 45,
  overhang: { eaves: 0, gables: 0 },
  gutters: false,
  thickness: 0.2,
  texture: "primary",
  planes: {},
};
/** over the outer side of walls 0.3 thick */
const roof = (
  id: string,
  type: Roof["type"],
  box: [number, number, number, number],
  more: Partial<Roof> = {},
): Roof => ({
  id,
  type,
  coversLevel: "l0",
  footprint: corners(id, ...box),
  baseElevation: HEIGHT,
  customPlanes: [],
  ...looks,
  ...more,
});

/** one room, 8 x 6 m with its walls */
const house = (change: Partial<Design> = {}): Design => ({
  ...emptyDesign(),
  levels: [{ id: "l0", name: "Ground", elevation: 0, height: HEIGHT, slabThickness: 0.25 }],
  rooms: [room("r", 0.15, 0.15, 7.7, 5.7)],
  ...change,
});
const OVER_ALL: [number, number, number, number] = [0, 0, 8, 6];

const build = (design: Design): SceneDescription => {
  const scene = buildScene(design);
  assert.deepStrictEqual(checkScene(scene, design), []);
  return scene;
};
const codes = (scene: SceneDescription) => scene.problems.map(({ code, entityId }) => `${code} ${entityId}`);
const near = (actual: number, expected: number, tolerance = 0.002) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} is not ${expected}`);
/** area of everything which shows the covering */
const covered = (scene: SceneDescription, id?: string) =>
  scene.parts
    .filter(({ kind, entityId }) => kind === "roof" && (id === undefined || entityId === id))
    .reduce((sum, part) => {
      const triangles = trianglesOf(part);
      return (
        sum +
        part.groups
          .filter(({ slot }) => slot.startsWith("roof.covering") || slot === "roof.flat")
          .flatMap(({ start, count }) => triangles.slice(start / 3, (start + count) / 3))
          .reduce((area, triangle) => area + triangleArea(triangle), 0)
      );
    }, 0);
const highest = (scene: SceneDescription, kind = "roof") =>
  Math.max(
    ...scene.parts
      .filter((part) => part.kind === kind)
      .flatMap(({ positions }) => positions.filter((_, at) => at % 3 === 1)),
  );
const volume = (scene: SceneDescription, kind: string) =>
  scene.parts.filter((part) => part.kind === kind).reduce((sum, part) => sum + volumeOf(trianglesOf(part)), 0);

describe("one roof", () => {
  const RISE = 0.2 * Math.SQRT2;

  it("gable: two sides, ridge along the long side, area and height from the slope", () => {
    const scene = build(house({ roofs: [roof("a", "gable", OVER_ALL)] }));
    assert.deepStrictEqual(
      scene.parts.filter(({ kind }) => kind === "roof").map(({ label }) => label),
      ["roof/a/a-1", "roof/a/a-3"],
    );
    near(covered(scene), 8 * 6 * Math.SQRT2);
    near(highest(scene), HEIGHT + 3 + RISE);
    assert.strictEqual(scene.levels[0]?.roof, true);
  });

  it("gable across: the ridge is shorter and higher", () => {
    const scene = build(house({ roofs: [roof("a", "gable", OVER_ALL, { ridge: "short" })] }));
    near(covered(scene), 8 * 6 * Math.SQRT2);
    near(highest(scene), HEIGHT + 4 + RISE);
  });

  it("hip: four sides of the same slope cover the same area", () => {
    const scene = build(house({ roofs: [roof("a", "hip", OVER_ALL)] }));
    assert.strictEqual(scene.roofs[0]?.planes.length, 4);
    near(covered(scene), 8 * 6 * Math.SQRT2);
    near(highest(scene), HEIGHT + 3 + RISE);
    // steeper short sides leave more of the long ones
    const steep = build(house({ roofs: [roof("a", "hip", OVER_ALL, { hipPitchDeg: 70 })] }));
    near(highest(steep), HEIGHT + 3 + RISE);
  });

  it("mono: rises to the chosen edge, flat: any shape", () => {
    const mono = build(house({ roofs: [roof("a", "mono", OVER_ALL, { pitchDeg: 10, highEdgeId: "a-3" })] }));
    near(highest(mono), HEIGHT + 6 * Math.tan(Math.PI / 18) + 0.2 / Math.cos(Math.PI / 18));
    const [plane] = mono.roofs[0]?.planes ?? [];
    assert.strictEqual(plane?.id, "a-1");
    const flat = build(house({ roofs: [roof("a", "flat", OVER_ALL)] }));
    near(covered(flat), 48);
    near(volume(flat, "roof"), 48 * 0.2);
  });

  it("overhang makes it bigger and lower at the eaves, the ridge stays", () => {
    const overhang = { eaves: 0.5, gables: 0.25 };
    const scene = build(house({ roofs: [roof("a", "gable", OVER_ALL, { overhang })] }));
    near(covered(scene), 8.5 * 7 * Math.SQRT2);
    near(highest(scene), HEIGHT + 3 + RISE);
    near(
      Math.min(
        ...scene.parts
          .filter(({ kind }) => kind === "roof")
          .flatMap(({ positions }) => positions.filter((_, at) => at % 3 === 1)),
      ),
      HEIGHT - 0.5,
    );
  });

  it("turned by any angle it is the same roof", () => {
    const turn = ({ x, z }: Point) => ({
      x: x * Math.cos(0.7) - z * Math.sin(0.7),
      z: x * Math.sin(0.7) + z * Math.cos(0.7),
    });
    const straight = house({ roofs: [roof("a", "hip", OVER_ALL)] });
    const turned = {
      ...straight,
      rooms: straight.rooms.map((one) => ({
        ...one,
        footprint: one.footprint.map((corner) => ({ ...corner, ...turn(corner) })),
      })),
      roofs: straight.roofs.map((one) => ({
        ...one,
        footprint: one.footprint.map((corner) => ({ ...corner, ...turn(corner) })),
      })),
    };
    near(covered(build(turned)), covered(build(straight)), 0.01);
    near(volume(build(turned), "gable"), volume(build(straight), "gable"), 0.01);
  });
});

describe("under a roof", () => {
  it("walls go on up to it, the ceiling closes the room", () => {
    const scene = build(house({ roofs: [roof("a", "gable", OVER_ALL)] }));
    // two triangles 6 m wide and 3 m high, 0.3 thick, and a wedge over each of the other walls between them
    near(volume(scene, "gable"), 2 * 0.3 * 9 + 2 * 7.4 * 0.3 * 0.15, 0.01);
    assert.strictEqual(scene.parts.filter(({ kind }) => kind === "ceiling").length, 1);
    assert.ok(scene.parts.filter(({ kind }) => kind === "gable" || kind === "ceiling").every((part) => part.roof));
  });

  it("attic: a low roof cuts the walls, the room is open up to it, high windows are left out", () => {
    const opening = (id: string, offset: number): Opening => ({
      id,
      host: { roomId: "r", edgeId: "r-0" },
      offset,
      sill: 0.5,
      width: 1,
      height: 1.5,
      type: "window.casement",
      frame: "frame.upvc-white",
      pluginVersion: 1,
      params: {},
    });
    const design = house({
      roofs: [roof("a", "gable", OVER_ALL, { baseElevation: 1 })],
      openings: [opening("middle", 2.35), opening("side", 0.3)],
    });
    const scene = build(design);
    assert.deepStrictEqual(codes(scene), ["opening-does-not-fit side"]);
    assert.strictEqual(scene.parts.filter(({ kind }) => kind === "ceiling").length, 0);
    const low = scene.parts.find(({ label }) => label === "r/r-1");
    near(Math.max(...(low?.positions ?? []).filter((_, at) => at % 3 === 1)), 1.3);
  });

  it("flat roof is the ceiling itself", () => {
    const scene = build(house({ roofs: [roof("a", "flat", OVER_ALL)] }));
    assert.strictEqual(scene.parts.filter(({ kind }) => kind === "ceiling" || kind === "gable").length, 0);
  });
});

describe("roofs which meet", () => {
  const rooms = [room("r", 0.15, 0.15, 7.7, 5.7), room("w", 0.15, 5.85, 3.7, 4)];

  it("L-shaped: covered area is that of the whole outline, each place once", () => {
    const roofs = [roof("main", "gable", OVER_ALL), roof("wing", "gable", [0, 3, 4, 7], { ridge: "long" })];
    const scene = build(house({ rooms, roofs }));
    // 8 x 6 and 4 x 4 m, all of it at 45 degrees
    near(covered(scene), (48 + 16) * Math.SQRT2, 0.02);
    // order in the file means nothing
    near(covered(build(house({ rooms, roofs: [...roofs].reverse() })), "wing"), covered(scene, "wing"));
    // the wing goes into the main roof as far as its ridge is above it: a triangle
    near(covered(scene, "wing"), (16 + 4) * Math.SQRT2, 0.02);
  });

  it("two levels: the lower roof ends at the wall, the upper one stays whole", () => {
    const design = house({
      levels: [0, 1].map((index) => ({
        id: `l${index}`,
        name: "",
        elevation: index * HEIGHT,
        height: HEIGHT,
        slabThickness: 0.25,
      })),
      rooms: [...rooms, room("u", 0.15, 0.15, 7.7, 5.7, "l1")],
      roofs: [
        roof("top", "hip", OVER_ALL, { coversLevel: "l1", baseElevation: 2 * HEIGHT }),
        roof("low", "mono", [0, 5, 4, 5], { pitchDeg: 20, highEdgeId: "low-3" }),
      ],
    });
    const scene = build(design);
    near(covered(scene, "top"), 48 * Math.SQRT2);
    // from the outer side of the wall at 6 m to 10 m
    near(covered(scene, "low"), (4 * 4) / Math.cos(Math.PI / 9), 0.01);
    assert.deepStrictEqual(
      scene.levels.map(({ roof: has }) => has),
      [true, true],
    );
  });
});

describe("chimneys and roof windows", () => {
  const chimney = { id: "c", roofId: "a", x: 4, z: 3, width: 0.8, depth: 0.4, height: 0.5, cap: "pots" as const };
  const window = (change: Partial<Opening> = {}): Opening => ({
    id: "w",
    host: { roofId: "a", planeId: "a-1" },
    offset: 1,
    sill: 1,
    width: 0.8,
    height: 1.2,
    type: "window.roof",
    frame: "frame.upvc-white",
    pluginVersion: 1,
    params: {},
    ...change,
  });

  it("chimney on the ridge: a hole in both sides, and as high above it as wanted", () => {
    const roofs = [roof("a", "gable", OVER_ALL)];
    const scene = build(house({ roofs, chimneys: [{ ...chimney, cap: "none" }] }));
    near(covered(scene), (48 - 0.32) * Math.SQRT2);
    near(highest(scene, "chimney"), highest(scene) + 0.5, 0.25);
    assert.strictEqual(build(house({ roofs, chimneys: [chimney] })).roofs[0]?.chimneys.length, 1);
  });

  it("chimney beside its roof is named and left out", () => {
    const scene = build(house({ roofs: [roof("a", "gable", OVER_ALL)], chimneys: [{ ...chimney, x: 20 }] }));
    assert.deepStrictEqual(codes(scene), ["chimney-beside-roof c"]);
  });

  it("window: its hole, and glass facing where the roof faces", () => {
    const scene = build(house({ roofs: [roof("a", "gable", OVER_ALL)], openings: [window()] }));
    assert.deepStrictEqual(codes(scene), []);
    near(covered(scene), 48 * Math.SQRT2 - 0.8 * 1.2);
    const part = scene.parts.find(({ label }) => label === "w/leaf-1");
    assert.ok(part?.roof);
    const glass = trianglesOf(part).filter((_, index) =>
      part.groups.some(
        ({ slot, start, count }) => slot === "glass" && index >= start / 3 && index < (start + count) / 3,
      ),
    );
    const [, y, z] = faceVector(glass.sort((a, b) => triangleArea(b) - triangleArea(a))[0] as (typeof glass)[number]);
    near(Math.abs(y / z), 1);
  });

  it("windows in a row", () => {
    const openings = [window(), window({ id: "x", offset: 2.5 }), window({ id: "y", offset: 4 })];
    const scene = build(
      house({
        roofs: [roof("a", "hip", OVER_ALL)],
        openings: openings.map((one) => ({ ...one, offset: one.offset + 1 })),
      }),
    );
    near(covered(scene), 48 * Math.SQRT2 - 3 * 0.8 * 1.2);
  });

  it("window which does not fit, or lies on another one, is named and left out", () => {
    const roofs = [roof("a", "gable", OVER_ALL)];
    const openings = [
      window(),
      window({ id: "x", offset: 1.5 }),
      window({ id: "y", sill: 3.5 }),
      window({ id: "z", offset: -0.1 }),
    ];
    assert.deepStrictEqual(codes(build(house({ roofs, openings }))), [
      "openings-overlap x",
      "opening-does-not-fit y",
      "opening-does-not-fit z",
    ]);
  });
});

describe("glass, drawn by hand, beside the house", () => {
  it("a side of glass: bars and panes, the room is open up to it", () => {
    const scene = build(house({ roofs: [roof("a", "gable", OVER_ALL, { planes: { "a-1": { glass: true } } })] }));
    const part = scene.parts.find(({ label }) => label === "roof/a/a-1");
    assert.deepStrictEqual([...new Set(part?.groups.map(({ slot }) => slot))].sort(), ["conservatory.frame", "glass"]);
    assert.ok((part?.groups.filter(({ slot }) => slot === "glass").length ?? 0) >= 1);
    assert.strictEqual(scene.parts.filter(({ kind }) => kind === "ceiling").length, 0);
  });

  it("planes drawn by hand stay as they are, gaps between them are measured", () => {
    const plane = (id: string, z: number, fallDirectionDeg: number, baseHeight: number) => ({
      id,
      outline: corners(id, 0, z, 8, 3),
      pitchDeg: 45,
      fallDirectionDeg,
      baseHeight,
    });
    const custom = (second: number): Roof => ({
      ...roof("a", "custom", OVER_ALL),
      footprint: [],
      customPlanes: [plane("p", 0, 0, HEIGHT), plane("q", 3, 180, second)],
    });
    const scene = build(house({ roofs: [custom(HEIGHT)] }));
    near(covered(scene), 48 * Math.SQRT2);
    near(volume(scene, "gable"), 2 * 0.3 * 9 + 2 * 7.4 * 0.3 * 0.15, 0.01);
    assert.deepStrictEqual(gapsOf(custom(HEIGHT)), []);
    const [gap, ...more] = gapsOf(custom(HEIGHT + 0.12));
    assert.strictEqual(more.length, 0);
    near(gap?.gap ?? 0, 0.12);
    near(gap?.from.z ?? 0, 3);
  });

  it("porch and conservatory: open to the house, roof ends at its wall", () => {
    const annex = (type: AnnexRoof["type"], highEdgeId: string): AnnexRoof => ({
      ...looks,
      type,
      pitchDeg: 10,
      thickness: 0.1,
      highEdgeId,
    });
    for (const support of ["pillars", "walls", "glass"] as const) {
      const design = house({
        porches: [
          {
            id: "p",
            level: "l0",
            footprint: corners("p", 2, 5.85, 2, 1.65),
            height: 2,
            support,
            texture: "primary",
            roof: annex("mono", "p-3"),
          },
        ],
        conservatories: [
          {
            id: "k",
            level: "l0",
            footprint: corners("k", 7.85, 1, 3, 4),
            height: 2,
            sill: 0.5,
            bay: 0.8,
            texture: "secondary",
            roof: annex("mono", "k-0"),
          },
        ],
      });
      const scene = build(design);
      assert.deepStrictEqual(codes(scene), []);
      near(covered(scene, "p"), (2 * 1.5) / Math.cos(Math.PI / 18), 0.01);
      const slots = scene.parts.find(({ label }) => label === "k")?.groups.map(({ slot }) => slot) ?? [];
      assert.ok(slots.includes("glass") && slots.includes("wall.exterior.secondary"));
      const pillars = scene.parts.find(({ label }) => label === "p")?.groups.some(({ slot }) => slot === "pillar");
      assert.strictEqual(pillars, support === "pillars");
    }
  });

  it("what cannot be a roof is named with everything on it, the house stays", () => {
    const slanted = roof("a", "gable", OVER_ALL);
    (slanted.footprint[0] as Point).x = -1;
    const design = house({
      roofs: [slanted, roof("b", "hip", OVER_ALL, { pitchDeg: 85 })],
      chimneys: [{ id: "c", roofId: "a", x: 4, z: 3, width: 0.8, depth: 0.4, height: 0.5, cap: "slab" }],
    });
    const scene = build(design);
    assert.deepStrictEqual(codes(scene), ["roof-not-rectangular a", "roof-too-flat-or-steep b"]);
    assert.match(scene.problems[0]?.message ?? "", /with its 1 chimney/);
    assert.strictEqual(scene.counts.rooms, 1);
  });
});

describe("wing beside a gable", () => {
  it("its eaves end where the other roof begins: no strip of tiles on the wall", () => {
    const scene = buildScene(readDefault("example-family-house"));
    const [main, wing] = scene.roofs.filter(({ level }) => level.id === "level-2");
    const edge = (roof: typeof main, upTo: number) =>
      Math.min(
        ...(roof?.planes ?? []).flatMap(({ regions }) => regions.flat(2).flatMap(({ x, z }) => (z < upTo ? [x] : []))),
      );
    // main roof reaches 25 cm over its gable, eaves of the wing 40 cm: these only outside of it
    assert.ok(edge(wing, 5) >= edge(main, 5) - 0.01);
    assert.ok(edge(wing, 100) < edge(main, 100) - 0.1);
  });
});

describe("gutters", () => {
  const house = readDefault("example-family-house");
  const gutters = () => buildScene(house).parts.filter(({ kind }) => kind === "gutter" || kind === "pipe");

  it("along the lower edges, a pipe down to the ground, none where they are switched off", () => {
    const parts = gutters();
    assert.strictEqual(parts.filter(({ kind }) => kind === "gutter").length, house.roofs.length);
    const lowest = Math.min(...parts.flatMap(({ positions }) => positions.filter((_, index) => index % 3 === 1)));
    assert.ok(lowest > 0 && lowest < 0.1, String(lowest));
    const off = { ...house, roofs: house.roofs.map((roof) => ({ ...roof, gutters: false })) };
    assert.ok(buildScene(off).parts.every(({ kind }) => kind !== "gutter" && kind !== "pipe"));
  });

  it("they leave with their roof", () => {
    assert.ok(gutters().every(({ roof, level }) => roof === true && level === "level-2"));
  });
});
