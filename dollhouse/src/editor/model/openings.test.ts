import assert from "node:assert";
import { describe, it } from "node:test";

import { readDefault } from "../../../tests/helpers/fixtures.ts";
import { buildScene } from "../../core/build.ts";
import type { Part, Vec3 } from "../../core/parts.ts";
import { boundsOf } from "../../core/parts.ts";
import type { Design } from "../../core/schema/types.ts";
import { validateDesign } from "../../core/schema/validate.ts";
import { pickPart } from "../../viewer/pick.ts";
import { changeOpeningType, removeWall, updateOpening } from "./commands.ts";

const family = readDefault("example-family-house");
const find = (design: Design, id: string) => design.openings.find((one) => one.id === id) as Design["openings"][number];
const door = family.openings.find(
  ({ type, host }) => type === "door.panel" && "edgeId" in host,
) as Design["openings"][number];
const partsOf = (design: Design, id: string) => buildScene(design).parts.filter(({ entityId }) => entityId === id);

describe("a wall is taken away", () => {
  it("its doors and windows go too, from whichever side they were put in, the room keeps its floor", () => {
    const scene = buildScene(family);
    // a door between two rooms, taken away from the side where it was not put in
    const shared = scene.openings.find(({ wall }) => wall.edges.length > 1);
    const own = shared?.placed.opening.host as { roomId: string; edgeId: string };
    const other = shared?.wall.edges.find(({ roomId }) => roomId !== own.roomId);
    assert.ok(shared && other);
    const { design, things } = removeWall(family, scene.openings, other.roomId, other.edgeId);
    assert.ok(things >= 1);
    assert.ok(!design.openings.some(({ id }) => id === shared.placed.opening.id));
    assert.strictEqual(design.rooms.length, family.rooms.length);
    assert.ok(validateDesign(design).ok);
    const after = buildScene(design);
    assert.deepStrictEqual(after.problems, scene.problems);
    const isHere = ({ edges }: (typeof after.walls)[number]) =>
      edges.some(({ roomId, edgeId }) => roomId === other.roomId && edgeId === other.edgeId);
    assert.ok(!after.walls.some(isHere));
    // nothing left to take away
    assert.strictEqual(removeWall(design, after.openings, other.roomId, other.edgeId).design, design);
  });
});

describe("kinds of doors, windows and frames", () => {
  it("another kind: same middle, what both know is kept, what it does not know is gone", () => {
    const painted = updateOpening(family, door.id, {
      params: { ...door.params, hinges: "right", ownColor: true, color: "#123456" },
    });
    const glazed = changeOpeningType(painted, door.id, "door.glazed");
    const now = find(glazed, door.id);
    assert.ok(validateDesign(glazed).ok);
    assert.deepStrictEqual(
      [now.type, now.params["hinges"], now.params["color"], now.params["columns"], now.params["panels"]],
      ["door.glazed", "right", "#123456", 2, undefined],
    );
    assert.ok(Math.abs(now.offset + now.width / 2 - door.offset - door.width / 2) < 1e-3);
    assert.strictEqual(changeOpeningType(family, door.id, door.type), family);
    assert.strictEqual(changeOpeningType(family, door.id, "door.nobody"), family);
  });

  it("a wider kind stays between its neighbours and the corners of the wall", () => {
    for (const { id, type } of family.openings) {
      for (const next of type.startsWith("door.")
        ? ["door.garage", "door.sliding", "door.french"]
        : ["window.bay-segment", "window.sash", "window.fixed"]) {
        if (type.startsWith("door.") || type === "window.casement") {
          const before = buildScene(family).problems.length;
          const changed = changeOpeningType(family, id, next);
          const opening = find(changed, id);
          assert.strictEqual(opening.type, next);
          // it may be too wide for a short wall, then it is named. Otherwise nothing gets in its way
          const room = opening.width > (next === "door.garage" ? 1.8 : next === "door.sliding" ? 1.2 : 1);
          assert.ok(!room || buildScene(changed).problems.length === before, `${id} -> ${next}`);
        }
      }
    }
  });

  it("the frame has a surface of its own, also on what opens", () => {
    const sliding = changeOpeningType(family, door.id, "door.sliding");
    const dark = partsOf(updateOpening(sliding, door.id, { frame: "frame.aluminium-anthracite" }), door.id);
    const slots = new Set(dark.flatMap(({ groups }) => groups.map(({ slot }) => slot)));
    assert.ok(slots.has("frame.secondary") && !slots.has("frame.primary"));
  });

  it("what slides is found where it is now, a garage door lies under the ceiling", () => {
    const sliding = partsOf(changeOpeningType(family, door.id, "door.sliding"), door.id);
    const leaf = sliding.find(({ swing }) => swing) as Part;
    const by = leaf.swing?.by as Vec3;
    assert.ok(Math.hypot(...by) > 0.3 && by[1] === 0 && leaf.swing?.degrees === 0);
    const box = boundsOf([leaf]);
    assert.ok(box);
    // straight at the edge of the leaf which is left free when it is open
    const middle = [0, 1, 2].map((axis) => ((box.min[axis] as number) + (box.max[axis] as number)) / 2) as Vec3;
    const across: Vec3 = Math.abs(by[0]) > Math.abs(by[2]) ? [0, 0, 1] : [1, 0, 0];
    const at = middle.map((value, axis) => value + (by[axis] as number) * 0.95 - (across[axis] as number) * 5) as Vec3;
    const swings = new Map([[door.id, 1]]);
    const only = [{ ...leaf, swing: { ...leaf.swing, kind: "rocks" } } as Part];
    assert.strictEqual(pickPart(only, { from: at, towards: across }), null);
    assert.ok(pickPart(only, { from: at, towards: across }, new Map(), swings));

    const garage = partsOf(changeOpeningType(family, door.id, "door.garage"), door.id).find(({ swing }) => swing);
    assert.ok(garage?.swing && Math.abs(garage.swing.axis[1]) < 1e-9 && Math.abs(garage.swing.degrees) > 80);
  });
});
