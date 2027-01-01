import assert from "node:assert";
import { describe, it } from "node:test";

import { buildScene } from "../../core/build.ts";
import { createSequentialIds } from "../../core/ids.ts";
import { emptyDesign, idsOf, validateDesign } from "../../core/schema/index.ts";
import type { Design, Point } from "../../core/schema/types.ts";
import { addRoom, deleteRoom, duplicateRoom, moveRoom, splitEdge } from "./commands.ts";
import {
  addFurniture,
  dragFurniture,
  duplicateFurniture,
  furnitureAt,
  keepInside,
  placeUnder,
  startOfFurniture,
  turnFurniture,
  updateFurniture,
} from "./furniture-commands.ts";

const LEVEL = "level-ground";
const ids = createSequentialIds();
const corners = [0, 5].flatMap((x) => [0, 4].map((z): Point => ({ x, z })));
const [a, b, d, c] = corners as [Point, Point, Point, Point];
const made = addRoom(emptyDesign(), ids, LEVEL, [a, b, c, d]);
const empty = made.design;
const roomId = made.roomId as string;
const options = { reach: 0.3, grid: true, free: false };
const wallsOf = (design: Design) => buildScene(design).walls;

const put = (design: Design, type: string, point: Point, more: object = {}, rotationDeg = 0) => {
  const kind = startOfFurniture(type);
  const where = placeUnder(design, wallsOf(design), LEVEL, kind, point, { rotationDeg }, { ...options, ...more });
  assert.ok(where);
  return addFurniture(design, ids, kind, where);
};
const placeOf = (design: Design) => design.furniture.at(-1)?.place as { x: number; z: number; rotationDeg: number };

describe("putting furniture down", () => {
  it("turns its back to a near wall and touches it, in every corner it stays inside", () => {
    // sofa: 90 cm deep, wall reaches 15 cm into the room
    const atLeft = placeOf(put(empty, "furniture.sofa", { x: 0.7, z: 2 }).design);
    assert.deepStrictEqual([atLeft.x, atLeft.rotationDeg], [0.6, 90]);
    const below = placeOf(put(empty, "furniture.sofa", { x: 2.5, z: 3.5 }).design);
    assert.deepStrictEqual([below.z, below.rotationDeg], [3.4, 0]);
    for (const point of [
      { x: 0.1, z: 0.1 },
      { x: 4.9, z: 0.2 },
      { x: 4.8, z: 3.9 },
      { x: 0.3, z: 3.7 },
    ]) {
      for (const type of ["furniture.sofa", "furniture.table", "furniture.kitchen-run", "living.cat"]) {
        const { design } = put(empty, type, point);
        assert.deepStrictEqual(validateDesign(design).findings, [], `${type} ${JSON.stringify(point)}`);
      }
    }
    assert.strictEqual(
      placeUnder(
        empty,
        wallsOf(empty),
        LEVEL,
        startOfFurniture("living.cat"),
        { x: 9, z: 9 },
        { rotationDeg: 0 },
        options,
      ),
      null,
    );
    assert.deepStrictEqual(placeOf(put(empty, "furniture.sofa", { x: 0.71, z: 2.02 }, { free: true }).design), {
      x: 0.71,
      z: 2.02,
      rotationDeg: 0,
    });
  });

  it("a picture takes the nearest wall, slides along it and goes round the corner", () => {
    const added = put(empty, "furniture.picture", { x: 2, z: 0.4 });
    const place = added.design.furniture[0]?.place;
    assert.ok(place && "edgeId" in place && place.up === 1.3);
    const drag = (to: Point) => {
      const { design, furnitureId } = added;
      return dragFurniture(design, wallsOf(design), LEVEL, furnitureId, { x: 2, z: 0.2 }, to, options);
    };
    const end = drag({ x: 4.6, z: 0.3 }).furniture[0]?.place as typeof place & { offset: number };
    assert.ok(end.offset >= 0.4);
    const other = drag({ x: 4.8, z: 2 }).furniture[0]?.place as typeof place;
    assert.notStrictEqual(other.edgeId, place.edgeId);
    assert.deepStrictEqual(validateDesign(turnFurniture(added.design, added.furnitureId)).findings, []);
  });

  it("made bigger it is pushed back into the room", () => {
    const { design, furnitureId } = put(empty, "furniture.kitchen-run", { x: 1.8, z: 0.4 });
    const longer = updateFurniture(design, furnitureId, { params: { ...design.furniture[0]?.params, length: 4.2 } });
    assert.ok(validateDesign(longer).findings.length > 0);
    assert.deepStrictEqual(validateDesign(keepInside(longer, wallsOf(longer), furnitureId)).findings, []);
  });

  it("is picked where it stands, the cat before the rug under it", () => {
    const rug = put(empty, "furniture.rug", { x: 2.5, z: 2 });
    const cat = put(rug.design, "living.cat", { x: 2.5, z: 2 });
    const { furniture } = buildScene(cat.design);
    const at = (x: number, z: number) => {
      const found = furnitureAt(furniture, LEVEL, { x, z });
      return found?.kind === "furniture" ? found.furnitureId : null;
    };
    assert.deepStrictEqual([at(2.5, 2), at(1.6, 2), at(4.5, 3.5)], [cat.furnitureId, rug.furnitureId, null]);
  });
});

describe("rooms and what is in them", () => {
  const full = put(put(empty, "furniture.picture", { x: 2, z: 0.4 }).design, "furniture.table", { x: 2, z: 2 }).design;

  it("moved and copied together, gone together", () => {
    const moved = moveRoom(full, roomId, { x: 1, z: 0 });
    assert.strictEqual(placeOf(moved).x, placeOf(full).x + 1);
    const copy = duplicateRoom(full, ids, roomId).design;
    assert.strictEqual(copy.furniture.length, 4);
    assert.strictEqual(new Set(idsOf(copy)).size, idsOf(copy).length);
    assert.deepStrictEqual(validateDesign(copy).findings, []);
    assert.strictEqual(deleteRoom(full, roomId).furniture.length, 0);
  });

  it("a picture stays where it is in the world when its wall is split", () => {
    const [picture] = full.furniture;
    const edgeId = (picture?.place as { edgeId: string }).edgeId;
    const split = splitEdge(full, ids, roomId, edgeId, { x: 3.5, z: 0 });
    assert.notStrictEqual(split, full);
    const at = (design: Design) => buildScene(design).furniture.find(({ item }) => item.id === picture?.id)?.at;
    assert.deepStrictEqual(at(split), at(full));
  });

  it("a copy stands beside", () => {
    const id = full.furniture.at(-1)?.id as string;
    const { design } = duplicateFurniture(full, ids, id);
    assert.ok(Math.abs(placeOf(design).x - placeOf(full).x) > 1);
  });
});
