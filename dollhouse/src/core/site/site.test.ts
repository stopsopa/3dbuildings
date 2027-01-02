import assert from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { allHouses, readDefault, readDesign } from "../../../tests/helpers/fixtures.ts";
import { trianglesOf } from "../../../tools/mesh.ts";
import { complete, readModels } from "../../../tools/models.ts";
import type { Params } from "../../plugin-api/index.ts";
import { RUNTIMES } from "../../plugins/runtimes.generated.ts";
import { plainLook } from "../../viewer/dress/look.ts";
import { splitCopies } from "../../viewer/dress/copies.ts";
import { ghostMesh } from "../../viewer/dress/ghost.ts";
import { buildScene } from "../build.ts";
import { commonArea, outlineArea } from "../geometry/plane.ts";
import type { Part } from "../parts.ts";
import { boundsOf } from "../parts.ts";
import { resolveConfig } from "../schema/index.ts";
import type { Design } from "../schema/types.ts";
import { buildBase, SITE } from "./build-site.ts";
import { modelsOf, readModel } from "./models.ts";
import { GROUND_TOP } from "./place.ts";

const showcase = readDesign("showcase/showcase/design.json");
const semi = readDefault("example-semi-detached");
const family = { ...readDefault("example-family-house"), icons: [] };

const topArea = (part: Part): number =>
  trianglesOf(part)
    .filter((triangle) => triangle.every(([, y]) => y === GROUND_TOP))
    .reduce((sum, triangle) => sum + outlineArea(triangle.map(([x, , z]) => ({ x, z }))), 0);

describe("ground", () => {
  it("the smaller patch is seen, the larger one is cut, and nothing lies under the house", () => {
    const { parts } = buildScene(family);
    const [lawn, drive, path, pool] = parts.filter(({ kind }) => kind === "ground") as [Part, Part, Part, Part];
    assert.ok(Math.abs(topArea(drive) - 3.4 * 10.6) < 0.01);
    assert.ok(Math.abs(topArea(path) - 1.4 * 7) < 0.01);
    // both lie on it, the house takes 10 x 5 and 6 x 4
    assert.ok(Math.abs(topArea(lawn) - (20 * 22 - 3.4 * 10.6 - 1.4 * 7 - 50 - 24 - 3 * 6)) < 0.01);
    // water inside of a border
    const water = pool.groups.filter(({ slot }) => slot === "pool.water").reduce((sum, { count }) => sum + count, 0);
    assert.ok(water > 0 && water < pool.indices.length);
    assert.ok(Math.abs((boundsOf([pool])?.max[1] as number) - 0.09) < 0.001);
  });

  it("patches never share a place, whatever their order is", () => {
    const { site } = buildScene(showcase);
    const pieces = site.ground.flatMap(({ regions }, owner) => regions.map(([ring = []]) => ({ owner, ring })));
    for (const a of pieces) {
      for (const b of pieces.filter(({ owner }) => owner < a.owner)) {
        // outlines may have holes, where the other one lies
        assert.ok(commonArea(a.ring, b.ring) <= Math.min(outlineArea(a.ring), outlineArea(b.ring)) + 0.01);
      }
    }
    const turned = { ...showcase, site: { ...showcase.site, ground: [...showcase.site.ground].reverse() } };
    assert.deepStrictEqual(buildScene(turned).parts, buildScene(showcase).parts);
  });
});

describe("fences and things", () => {
  it("fence: panels fill it from end to end, one post more than panels when it is open", () => {
    const fence = { id: "f", type: "fence.timber-panel", closed: false, pluginVersion: 1, params: {} };
    const path = [
      { id: "a", x: 0, z: 0 },
      { id: "b", x: 5, z: 0 },
      { id: "c", x: 5, z: 4 },
    ];
    const build = (closed: boolean) =>
      buildScene({ ...family, site: { northDeg: 0, ground: [], props: [], fences: [{ ...fence, path, closed }] } });
    const [posts, panels] = (build(false).parts.find(({ kind }) => kind === "fence") as Part).copies ?? [];
    assert.strictEqual(panels?.places.length, 5);
    assert.strictEqual(posts?.places.length, 6);
    const closed = (build(true).parts.find(({ kind }) => kind === "fence") as Part).copies ?? [];
    assert.strictEqual(closed[0]?.places.length, closed[1]?.places.length);
  });

  it("things stand on the ground under them, look the same every time, and not like their neighbours", () => {
    const { parts, site } = buildScene(family);
    assert.ok(site.props.every(({ height }) => height === GROUND_TOP));
    assert.deepStrictEqual(buildScene(family).parts, parts);
    const keys = parts.filter(({ kind }) => kind === "prop").flatMap(({ copies = [] }) => copies.map(({ key }) => key));
    assert.ok(new Set(keys).size > 2);
  });

  it("hose: from the tap on the wall down to the ground, a yellow end; away from walls without a tap", () => {
    const hose = (x: number) => {
      const path = [
        { id: "a", x, z: 4.4 },
        { id: "b", x: -3, z: 6 },
        { id: "c", x: -1, z: 9 },
      ];
      const fence = { id: "h", type: "hose.garden", path, closed: false, pluginVersion: 1, params: {} };
      const scene = buildScene({ ...family, site: { northDeg: 0, ground: [], props: [], fences: [fence] } });
      return scene.parts.find(({ entityId }) => entityId === "h") as Part;
    };
    const [atWall, free] = [hose(-0.15), hose(-1)];
    assert.ok((boundsOf([atWall])?.max[1] as number) > 0.5);
    assert.ok((boundsOf([free])?.max[1] as number) < 0.1);
    assert.ok(free.groups.some(({ color }) => color === "#f4c20d"));
    assert.ok(Math.abs((boundsOf([atWall])?.max[0] as number) + 0.15) < 0.01);
  });

  it("street: both ends fade away, a car stands on it, it does not change how the house is framed", () => {
    const street = {
      id: "street-1",
      type: "street.road",
      path: [
        { id: "a", x: -30, z: 20 },
        { id: "b", x: 30, z: 20 },
      ],
      closed: false,
      pluginVersion: 1,
      params: {},
    };
    const car = (id: string, z: number) => ({
      id,
      type: "prop.car",
      x: 0,
      z,
      rotationDeg: 90,
      pluginVersion: 1,
      params: {},
    });
    const site = { ...family.site, fences: [street], props: [car("car-1", 20), car("car-2", 23.3)] };
    const scene = buildScene({ ...family, site });
    const part = scene.parts.find(({ entityId }) => entityId === "street-1") as Part;
    const fades = part.fades as number[];
    assert.strictEqual(fades.length, part.positions.length / 3);
    fades.forEach((clear, index) => {
      const fromEnd = 30 - Math.abs(part.positions[index * 3] as number);
      assert.ok(fromEnd < 1e-6 ? clear === 0 : fromEnd > 5 - 1e-6 ? clear > 0.999 : clear > 0 && clear < 1);
    });
    assert.deepStrictEqual(
      scene.site.props.map(({ height }) => height),
      [0.045, 0.13],
    );
    assert.ok((scene.siteBounds?.max[0] as number) < 30 && (scene.allBounds?.max[0] as number) >= 30);
  });

  it("street: a driveway goes through the pavement on the side of the house, as wide as wanted", () => {
    const drive = (z: number, params: Params, surface = "street.driveway") => {
      const path = [
        { id: "a", x: -30, z },
        { id: "b", x: 30, z },
      ];
      const fence = { id: "s", type: "street.road", path, closed: false, pluginVersion: 1, params };
      const scene = buildScene({ ...family, site: { ...family.site, fences: [fence], props: [] } });
      const part = scene.parts.find(({ entityId }) => entityId === "s") as Part;
      const own = part.groups.find(({ slot }) => slot === surface);
      const corners = own ? part.indices.slice(own.start, own.start + own.count) : [];
      const along = (axis: number) => corners.map((corner) => part.positions[corner * 3 + axis] as number);
      const size = (values: number[]) => [Math.min(...values), Math.max(...values)] as const;
      return own ? { x: size(along(0)), z: size(along(2)) } : null;
    };
    // another surface, the same place
    assert.deepStrictEqual(drive(20, { drivewaySurface: "gravel" }, "ground.gravel"), drive(20, {}));
    assert.strictEqual(drive(20, { drivewaySurface: "gravel" }), null);
    const [front, back] = [drive(20, { drivewayWidth: 4 }), drive(-20, { drivewayWidth: 6, drivewayShift: 3 })];
    assert.ok(front && back);
    assert.ok(Math.abs(front.x[1] - front.x[0] - 4) < 1e-3 && Math.abs(back.x[1] - back.x[0] - 6) < 1e-3);
    // towards the house: from the edge of the road, over the pavement, and on
    assert.ok(Math.abs(front.z[1] - 17.5) < 1e-3 && Math.abs(front.z[0] - (17.5 - 1.75 - 4)) < 1e-3);
    assert.ok(Math.abs(back.z[0] + 17.5) < 1e-3 && back.z[1] > -17);
    const middle = ({ x }: { x: readonly [number, number] }) => (x[0] + x[1]) / 2;
    assert.ok(Math.abs(Math.abs(middle(back) - middle(front)) - 3) < 1e-3);
    assert.strictEqual(drive(20, { driveway: false }), null);
  });

  it("showcase has every element there is", () => {
    const used = new Set([
      ...showcase.openings.flatMap(({ type, frame }) => [type, frame]),
      ...[...showcase.site.ground, ...showcase.site.fences, ...showcase.site.props, ...showcase.furniture].map(
        ({ type }) => type,
      ),
    ]);
    assert.deepStrictEqual(
      RUNTIMES.map(({ id }) => id).filter((id) => !used.has(id)),
      [],
    );
  });

  it("many equal ones are drawn at once, few are merged, colours stay", () => {
    const { parts } = complete(buildScene(family));
    const { single, repeated } = splitCopies(parts);
    assert.ok(repeated.some(({ key }) => key.startsWith("fence.timber-panel")));
    assert.ok(single.some(({ kind, groups }) => kind === "prop" && groups.some(({ color }) => color === "#2f5f8a")));
    const pieces = repeated.reduce((sum, { shape, places }) => sum + shape.indices.length * places.length, 0);
    const all = (list: readonly Part[]) => list.reduce((sum, { indices }) => sum + indices.length, 0);
    assert.strictEqual(all(single) + pieces, all(parts));
  });
});

describe("models", () => {
  it("a box of its size until it is there, then its real shape in the chosen paint", () => {
    const scene = buildScene(family);
    assert.deepStrictEqual(modelsOf(scene.parts), ["prop/car/models/car.glb"]);
    const box = scene.parts.find(({ model }) => model) as Part;
    const car = complete(scene).parts.find(({ model }) => model) as Part;
    assert.strictEqual(box.indices.length, 36);
    assert.ok(car.indices.length > 3000);
    assert.ok(car.groups.some(({ slot, color }) => slot === "vehicle.body" && color === "#2f5f8a"));
    const [small, big] = [boundsOf([car]), boundsOf([box])];
    for (const axis of [0, 1, 2] as const) {
      assert.ok((small?.min[axis] as number) >= (big?.min[axis] as number) - 0.001);
      assert.ok((small?.max[axis] as number) <= (big?.max[axis] as number) + 0.001);
    }
  });

  it("doors of a car are parts of their own, which turn outwards on their hinges", () => {
    const doors = complete(buildScene(family)).parts.filter(
      ({ label, kind }) => kind === "prop" && label.includes("/door-"),
    );
    assert.strictEqual(doors.length, 4);
    assert.strictEqual(new Set(doors.map(({ swing }) => swing?.key)).size, 4);
    for (const [file, { leaves }] of [...readModels()].filter(([name]) => name.startsWith("prop/"))) {
      assert.strictEqual(leaves.length, 4, file);
      for (const { shape, at, degrees } of leaves) {
        const box = boundsOf([{ ...shape, entityId: "", kind: "", level: "", label: "" }]);
        const middle = ([0, 2] as const).map((axis) => ((box?.min[axis] ?? 0) + (box?.max[axis] ?? 0)) / 2);
        const [x, z] = [(middle[0] as number) - at[0], (middle[1] as number) - at[2]];
        const turn = (degrees * Math.PI) / 180;
        const opened = {
          x: at[0] + x * Math.cos(turn) + z * Math.sin(turn),
          z: at[2] + z * Math.cos(turn) - x * Math.sin(turn),
        };
        const out = Math.abs(opened.x) > Math.abs(middle[0] as number) + 0.1 || opened.z > (middle[1] as number) + 0.1;
        assert.ok(out, file);
      }
    }
  });

  it("what is not a model is refused with a readable message", () => {
    assert.throws(() => readModel(new Uint8Array(40)), /not a GLB file/);
    assert.throws(() => readModel(new Uint8Array(4)), /not a GLB file/);
    const file = readFileSync(new URL("../../plugins/prop/car/models/car.glb", import.meta.url));
    const empty = Buffer.from(file.toString("latin1").replace('"nodes":[0]', '"nodes":[9]'), "latin1");
    assert.throws(() => readModel(empty), /nothing to show/);
    assert.strictEqual([...readModels().keys()].filter((name) => name.startsWith("prop/")).length, 4);
  });
});

describe("neighbour", () => {
  const scene = buildScene(semi);
  const ghosts = scene.parts.filter(({ ghost }) => ghost);

  it("rooms are marked, everything of them follows, the shared wall stays", () => {
    const kinds = new Set(ghosts.map(({ kind }) => kind));
    for (const kind of ["wall", "slab", "opening", "roof"]) {
      assert.ok(kinds.has(kind), kind);
    }
    assert.ok(ghosts.every(({ level }) => level !== SITE));
    const shared = scene.walls.filter(
      ({ edges }) => edges.length === 2 && edges.some(({ roomId }) => roomId === "room-3"),
    );
    assert.ok(shared.length > 0);
    for (const wall of shared) {
      // between two houses stands an outside wall
      assert.strictEqual(wall.thickness, semi.walls.exteriorThickness);
      const own = scene.parts.filter(({ label }) => wall.edges.every(({ edgeId }) => label.includes(edgeId)));
      assert.ok(own.length > 0 && own.every(({ ghost }) => !ghost));
    }
  });

  it("the house is framed alone, the neighbour and the garden are around it", () => {
    assert.ok((scene.bounds?.max[0] as number) < 7);
    assert.ok((scene.siteBounds?.max[0] as number) > 11);
    const [nothing, garden] = [
      buildScene({ ...semi, rooms: [], openings: [], roofs: [], chimneys: [], conservatories: [] }),
      scene,
    ];
    assert.deepStrictEqual(nothing.bounds, nothing.siteBounds);
    assert.ok(garden.bounds);
  });

  it("is paler and more see-through further away", () => {
    const { ghost } = resolveConfig();
    const { positions, colors, indices } = ghostMesh(ghosts, plainLook(), ghost, scene.bounds);
    assert.strictEqual(
      indices.length,
      ghosts.reduce((sum, part) => sum + part.indices.length, 0),
    );
    const clearness = (test: (x: number) => boolean) =>
      colors.filter((_, index) => index % 4 === 3 && test(positions[Math.floor(index / 4) * 3] as number));
    assert.ok(Math.min(...clearness((x) => x < 6)) > ghost.opacity * 0.8);
    assert.ok(Math.max(...clearness((x) => x > 10.9)) < ghost.opacity * 0.6);
    const flat = ghostMesh(ghosts, plainLook(), { ...ghost, mode: "flat" }, scene.bounds);
    assert.ok(flat.colors.every((value, index) => index % 4 !== 3 || value === ghost.opacity));
  });
});

describe("budget and base", () => {
  it("typical house with its garden: triangles and draw calls", () => {
    const { parts } = complete(buildScene(family));
    const { single, repeated } = splitCopies(parts);
    const surfaces = new Set(
      single.flatMap(({ level, roof, inside, groups }) =>
        groups.map(({ slot, color, look }) => {
          // flat colours of everything inside are one mesh, see FLAT in three-backend.ts
          const flat = look === undefined && (slot === "furniture" || slot.startsWith("interior."));
          return `${level} ${roof} ${inside} ${flat ? "flat" : `${slot} ${color} ${look}`}`;
        }),
      ),
    );
    const calls = surfaces.size + repeated.reduce((sum, { shape }) => sum + shape.groups.length, 0);
    const triangles = parts.reduce((sum, { indices }) => sum + indices.length / 3, 0);
    assert.ok(calls <= 100, `${calls} draw calls`);
    assert.ok(triangles <= 150_000, `${triangles} triangles`);
  });

  it("slab lies under everything, its top is a surface of its own", () => {
    const { siteBounds } = buildScene(family);
    const base = buildBase(siteBounds as NonNullable<typeof siteBounds>, 1, 0.4);
    const top = base.groups.find(({ slot }) => slot === "base.top") as Part["groups"][number];
    const heights = base.indices.slice(top.start, top.start + top.count).map((index) => base.positions[index * 3 + 1]);
    assert.ok(heights.every((height) => height === 0));
    assert.strictEqual(boundsOf([base])?.min[1], -0.4);
  });

  it("no house loses anything to its garden", () => {
    for (const { design } of allHouses()) {
      const bare: Design = { ...design, icons: [], site: { northDeg: 0, ground: [], fences: [], props: [] } };
      const inHouse = (parts: readonly Part[]) => parts.filter(({ level }) => level !== SITE);
      assert.deepStrictEqual(inHouse(buildScene(design).parts), buildScene(bare).parts);
    }
  });
});
