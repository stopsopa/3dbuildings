import assert from "node:assert";
import { describe, it } from "node:test";

import { allHouses } from "../../tests/helpers/fixtures.ts";
import { buildScene } from "./build.ts";
import { createSequentialIds } from "./ids.ts";
import { repairDesign } from "./repair.ts";
import type { Design } from "./schema/index.ts";
import { validateDesign } from "./schema/index.ts";

/** the same house with every outline listed the other way round, settings of walls following their walls */
function clockwise(design: Design): Design {
  return {
    ...design,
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
      assert.strictEqual(changes.length, design.rooms.length);
      assert.deepStrictEqual(repaired, design);
      assert.deepStrictEqual(buildScene(repaired), buildScene(design));
    }
  });

  it("missing and repeated ids, settings of unknown walls", () => {
    const { design } = allHouses().find(({ key }) => key === "example-cottage") as { design: Design };
    const broken = structuredClone(design) as unknown as { rooms: { id?: string; walls: Record<string, unknown> }[] };
    delete broken.rooms[0]?.id;
    (broken.rooms[1] as { id: string }).id = "room-3";
    (broken.rooms[2] as { walls: Record<string, unknown> }).walls["nowhere"] = { kind: "low" };
    const { design: repaired, changes } = repairDesign(broken, createSequentialIds);
    assert.strictEqual(changes.length, 3);
    assert.ok(validateDesign(repaired).ok);
  });

  it("older format and nonsense", () => {
    const old = { schemaVersion: 0, levels: [], rooms: [] };
    assert.match(repairDesign(old, createSequentialIds).changes.join(), /format 0 converted/);
    for (const input of [null, 5, "x", [], { rooms: "x" }]) {
      assert.strictEqual(validateDesign(repairDesign(input, createSequentialIds).design).ok, false);
    }
  });
});
