import assert from "node:assert";
import { describe, it } from "node:test";

import { allHouses } from "../../tests/helpers/fixtures.ts";
import { buildScene } from "./build.ts";
import { createSequentialIds } from "./ids.ts";
import { repairDesign } from "./repair.ts";
import type { AnnexRoof, Design, Roof, Vertex } from "./schema/index.ts";
import { validateDesign } from "./schema/index.ts";
import { snap } from "./tolerances.ts";

/** openings measured from the other end */
function otherEnd(design: Design): Design["openings"] {
  return design.openings.map((opening) => {
    const { host } = opening;
    const inRoof = "roofId" in host;
    const { footprint } = (
      inRoof ? design.roofs.find(({ id }) => id === host.roofId) : design.rooms.find(({ id }) => id === host.roomId)
    ) as Pick<Roof, "footprint">;
    const index = footprint.findIndex(({ id }) => id === (inRoof ? host.planeId : host.edgeId));
    const [from, to] = [footprint[index], footprint[(index + 1) % footprint.length]] as [Vertex, Vertex];
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    return {
      ...opening,
      host: inRoof ? { ...host, planeId: to.id } : { ...host, edgeId: to.id },
      offset: snap(length - opening.offset - opening.width),
    };
  });
}

const turn = <T>(list: readonly T[]): T[] => [...list].reverse();

/** edges are named by the corner they start at, which is the other one then */
function turnedRoof<T extends Pick<AnnexRoof, "planes" | "highEdgeId">>(roof: T, footprint: readonly Vertex[]): T {
  const other = (edge: string) => {
    const index = footprint.findIndex(({ id }) => id === edge);
    return footprint[(index + 1) % footprint.length]?.id as string;
  };
  return {
    ...roof,
    planes: Object.fromEntries(Object.entries(roof.planes).map(([side, value]) => [other(side), value])),
    ...(roof.highEdgeId === undefined ? {} : { highEdgeId: other(roof.highEdgeId) }),
  };
}

/** the same house with every outline listed the other way round, settings of walls following their walls */
function clockwise(design: Design): Design {
  return {
    ...design,
    openings: otherEnd(design),
    icons: design.icons.map((icon) => {
      const { anchor } = icon;
      const room = design.rooms.find(({ id }) => id === anchor.entityId);
      const index = room?.footprint.findIndex(({ id }) => id === anchor.edgeId) ?? -1;
      const [from, to] = [room?.footprint[index], room?.footprint[(index + 1) % (room?.footprint.length ?? 1)]];
      const [x, y, z] = anchor.normal;
      return from && to
        ? {
            ...icon,
            anchor: {
              ...anchor,
              edgeId: to.id,
              x: snap(Math.hypot(to.x - from.x, to.z - from.z) - anchor.x),
              z: snap(0 - anchor.z),
              normal: [0 - x, y, 0 - z] as typeof anchor.normal,
            },
          }
        : icon;
    }),
    furniture: design.furniture.map((item) => {
      const { place } = item;
      const room = design.rooms.find(({ id }) => id === item.roomId);
      const index = "edgeId" in place ? (room?.footprint.findIndex(({ id }) => id === place.edgeId) ?? -1) : -1;
      const [from, to] = [room?.footprint[index], room?.footprint[(index + 1) % (room?.footprint.length ?? 1)]];
      return "edgeId" in place && from && to
        ? {
            ...item,
            place: { ...place, edgeId: to.id, offset: snap(Math.hypot(to.x - from.x, to.z - from.z) - place.offset) },
          }
        : item;
    }),
    roofs: design.roofs.map((roof) => ({
      ...turnedRoof(roof, roof.footprint),
      footprint: turn(roof.footprint),
      customPlanes: roof.customPlanes.map((plane) => ({ ...plane, outline: turn(plane.outline) })),
    })),
    porches: design.porches.map((annex) => ({
      ...annex,
      footprint: turn(annex.footprint),
      roof: turnedRoof(annex.roof, annex.footprint),
    })),
    conservatories: design.conservatories.map((annex) => ({
      ...annex,
      footprint: turn(annex.footprint),
      roof: turnedRoof(annex.roof, annex.footprint),
    })),
    rooms: design.rooms.map((room) => ({
      ...room,
      footprint: [...room.footprint].reverse(),
      walls: Object.fromEntries(
        room.footprint.flatMap(({ id }, index) => {
          const wall = room.walls[id];
          const next = room.footprint[(index + 1) % room.footprint.length];
          return wall && next ? [[next.id, wall]] : [];
        }),
      ),
    })),
  };
}

describe("repairDesign", () => {
  it("nothing to repair: nothing changes", () => {
    for (const { design } of allHouses()) {
      assert.deepStrictEqual(repairDesign(design, createSequentialIds), { design, changes: [] });
    }
  });

  it("clockwise outlines are turned and no wall moves", () => {
    for (const { design } of allHouses()) {
      const turned = clockwise(design);
      const { design: repaired, changes } = repairDesign(turned, createSequentialIds);
      const outlines = [
        ...design.rooms,
        ...design.roofs.filter(({ type }) => type !== "custom"),
        ...design.roofs.flatMap(({ customPlanes }) => customPlanes),
        ...design.porches,
        ...design.conservatories,
      ];
      assert.strictEqual(changes.length, outlines.length);
      assert.deepStrictEqual(repaired, design);
      assert.deepStrictEqual(buildScene(repaired), buildScene(design));
    }
  });

  it("missing and repeated ids, settings of unknown walls", () => {
    const { design } = allHouses().find(({ key }) => key === "example-family-house") as { design: Design };
    const broken = structuredClone(design) as unknown as { rooms: { id?: string; walls: Record<string, unknown> }[] };
    delete broken.rooms[0]?.id;
    (broken.rooms[1] as { id: string }).id = "room-3";
    (broken.rooms[2] as { walls: Record<string, unknown> }).walls["nowhere"] = { kind: "low" };
    const { design: repaired, changes } = repairDesign(broken, createSequentialIds);
    // the last two: furniture and an icon of the room which got another name
    assert.strictEqual(changes.length, 6, changes.join("; "));
    assert.ok(validateDesign(repaired).ok);
  });

  it("icons of things which are not there are dropped, events they send are listed", () => {
    const { design } = allHouses().find(({ key }) => key === "example-family-house") as { design: Design };
    const [first, second] = structuredClone(design.icons) as [Design["icons"][number], Design["icons"][number]];
    first.anchor.entityId = "gone";
    const broken = { ...design, icons: [first, { ...second, id: first.id }], events: [] };
    const { design: repaired, changes } = repairDesign(broken, createSequentialIds);
    assert.strictEqual(changes.length, 3, changes.join("; "));
    assert.ok(validateDesign(repaired).ok);
    assert.deepStrictEqual((repaired as Design).events, [second.event]);
  });

  it("older format and nonsense", () => {
    const old = { schemaVersion: 0, levels: [], rooms: [] };
    assert.match(repairDesign(old, createSequentialIds).changes.join(), /format 0 converted/);
    for (const input of [null, 5, "x", [], { rooms: "x" }]) {
      assert.strictEqual(validateDesign(repairDesign(input, createSequentialIds).design).ok, false);
    }
  });
});
