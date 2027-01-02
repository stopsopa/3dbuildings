import assert from "node:assert";
import { describe, it } from "node:test";

import { readDefault } from "../../../tests/helpers/fixtures.ts";
import { buildScene } from "../../core/build.ts";
import { createSequentialIds } from "../../core/ids.ts";
import { canonicalizeDesign } from "../../core/schema/canonical.ts";
import type { Design } from "../../core/schema/types.ts";
import { validateDesign } from "../../core/schema/validate.ts";
import { filmOf } from "../../viewer/birds/flight.ts";
import {
  addAction,
  addBird,
  bestPerch,
  deleteBird,
  findAction,
  findBird,
  insertStop,
  isPerch,
  moveStop,
  pathOf,
  pathsOf,
  possibleAfter,
  removeAction,
  removeStop,
  surfaceFor,
  toRidge,
  updateBird,
} from "./bird-commands.ts";
import { dotAt, lineAt } from "./bird-tool.ts";

const family = readDefault("example-family-house");
const { birds: _none, ...house } = family;
const scene = buildScene(house);
const surface = surfaceFor(house, scene);
const ids = createSequentialIds();
const { design, birdId } = addBird(house, ids, scene);
const own = (one: Design = design) => findBird(one, birdId) as NonNullable<Design["birds"]>[number];
const [arrive, wait, leave] = own().actions.map(({ id }) => id) as [string, string, string];

describe("birds in the editor", () => {
  it("a new one sits on the ridge, can be saved, and flies at once", () => {
    const perch = pathOf(own().actions[0]).at(-1);
    assert.ok(perch && perch.y === undefined);
    assert.ok(surface(perch.x, perch.z) > 7.6, String(surface(perch.x, perch.z)));
    assert.ok(Math.abs(perch.z - 2.5) < 0.05);
    assert.ok(validateDesign(design).ok);
    const saved = JSON.parse(JSON.stringify(canonicalizeDesign(design)));
    const read = validateDesign(saved);
    assert.ok(read.ok);
    assert.deepStrictEqual(canonicalizeDesign(read.value), canonicalizeDesign(design));
    assert.ok(filmOf(own(), surface).seconds > 10);
  });

  it("without birds a house is saved as before", () => {
    assert.ok(!("birds" in canonicalizeDesign(house)));
    assert.deepStrictEqual(canonicalizeDesign(deleteBird(design, birdId)), canonicalizeDesign(house));
  });

  it("the next ones come later, from elsewhere, and sit beside the first one", () => {
    const more = addBird(addBird(design, ids, scene).design, ids, scene).design.birds ?? [];
    const perches = more.map(({ actions }) => pathOf(actions[0]).at(-1) as { x: number; z: number });
    assert.strictEqual(new Set(more.map(({ delaySec }) => delaySec)).size, 3);
    for (const [index, a] of perches.entries()) {
      assert.ok(surface(a.x, a.z) > 7);
      for (const b of perches.slice(index + 1)) {
        assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 0.6);
      }
    }
  });

  it("actions are put after any other, a path goes on where the bird is", () => {
    assert.deepStrictEqual(possibleAfter(own(), wait), ["wait", "turn", "walk", "fly"]);
    assert.deepStrictEqual(possibleAfter(own(), leave), []);
    let next = design;
    let after = wait;
    for (const type of ["walk", "turn", "fly"] as const) {
      const added = addAction(next, ids, surface, birdId, after, type);
      assert.ok(added);
      [next, after] = [added.design, added.actionId];
      assert.ok(validateDesign(next).ok, type);
    }
    assert.deepStrictEqual(
      own(next).actions.map(({ type }) => type),
      ["arrive", "wait", "walk", "turn", "fly", "leave"],
    );
    const paths = pathsOf(own(next));
    for (const [index, path] of paths.slice(1).entries()) {
      const [start, end] = [path.points[0], paths[index]?.points.at(-1)];
      assert.deepStrictEqual([start?.own, start?.id], [false, end?.id]);
    }
    // it walks along the ridge, not down the roof
    const walk = paths.find(({ type }) => type === "walk")?.points.at(-1);
    assert.ok(walk && surface(walk.x, walk.z) > 7.6);
    assert.strictEqual(addAction(next, ids, surface, birdId, wait, "leave"), null);
    const left = removeAction(next, birdId, after);
    assert.strictEqual(own(left).actions.length, 5);
    assert.strictEqual(removeAction(next, birdId, arrive), next);
  });

  it("dots: in the middle or where it was clicked, moved, higher, removed. Two are left at least", () => {
    const added = insertStop(design, ids, surface, birdId, arrive, 0);
    assert.ok(added);
    const path = pathOf(findAction(own(added.design), arrive));
    assert.strictEqual(path[1]?.id, added.stopId);
    assert.ok((path[1]?.y ?? 0) > 1);
    // first piece of a later path: it begins where the last one ended
    const later = insertStop(design, ids, surface, birdId, leave, 0);
    assert.strictEqual(pathOf(findAction(own(later?.design), leave))[0]?.id, later?.stopId);
    const moved = moveStop(added.design, birdId, arrive, added.stopId, { x: 1, y: -5 });
    const dot = pathOf(findAction(own(moved), arrive))[1];
    assert.deepStrictEqual([dot?.x, dot?.y], [1, 0]);
    let less = design;
    for (const { id } of pathOf(own().actions[0])) {
      less = removeStop(less, birdId, arrive, id);
    }
    const rest = pathOf(findAction(own(less), arrive));
    assert.strictEqual(rest.length, 2);
    // where it lands now it stands on something
    assert.strictEqual(rest.at(-1)?.y, undefined);
    assert.ok(isPerch(findAction(own(less), arrive), rest.at(-1)?.id));
    assert.ok(validateDesign(less).ok);
  });

  it("near a ridge a dot goes onto it, elsewhere it stays", () => {
    const onRidge = toRidge(surface, { x: 2, z: 2.3 }, 0.35);
    assert.ok(Math.abs(onRidge.z - 2.5) < 0.05 && Math.abs(onRidge.x - 2) < 0.05);
    assert.deepStrictEqual(toRidge(surface, { x: 2, z: 1 }, 0.35), { x: 2, z: 1 });
    assert.deepStrictEqual(toRidge(surface, { x: -3, z: -3 }, 0.35), { x: -3, z: -3 });
    const perch = bestPerch(scene);
    assert.ok(Math.abs(perch.z - 2.5) < 0.05);
  });

  it("the hand finds dots before lines", () => {
    const [first, second] = pathOf(own().actions[0]) as [
      { id: string; x: number; z: number },
      { x: number; z: number },
    ];
    assert.strictEqual(dotAt(own(), { x: first.x + 0.05, z: first.z }, 0.2)?.stopId, first.id);
    const middle = { x: (first.x + second.x) / 2, z: (first.z + second.z) / 2 };
    assert.strictEqual(dotAt(own(), middle, 0.2), null);
    assert.deepStrictEqual([lineAt(own(), middle, 0.2)?.actionId, lineAt(own(), middle, 0.2)?.segment], [arrive, 0]);
  });

  it("nonsense is refused: two arrivals, something after leaving, a bird which never comes", () => {
    const [a, , c] = own().actions;
    const renamed = JSON.parse(JSON.stringify(a).replaceAll('"id":"', '"id":"x'));
    for (const actions of [[a, renamed], [c], [a, c, { id: "late", type: "wait", seconds: 1 }], []]) {
      const wrong = { ...design, birds: [{ ...own(), actions }] };
      assert.ok(!validateDesign(wrong).ok, JSON.stringify(actions.map((one) => one?.type)));
    }
    assert.ok(validateDesign(updateBird(design, birdId, { againSec: undefined })).ok);
  });
});
