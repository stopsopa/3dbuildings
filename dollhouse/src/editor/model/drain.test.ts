import assert from "node:assert";
import { describe, it } from "node:test";

import { readDefault } from "../../../tests/helpers/fixtures.ts";
import { buildScene } from "../../core/build.ts";
import { buildDrain, centreOf, cornerBetween, DRAIN, lineOf } from "../../core/drains.ts";
import { createSequentialIds } from "../../core/ids.ts";
import type { Vec3 } from "../../core/parts.ts";
import { canonicalizeDesign } from "../../core/schema/canonical.ts";
import type { Design } from "../../core/schema/types.ts";
import { validateDesign } from "../../core/schema/validate.ts";
import type { Place, Target } from "./drain-commands.ts";
import {
  deleteDrain,
  drainsOf,
  findDrain,
  insertPoint,
  joinPoint,
  leadPipe,
  removePoint,
  removeRun,
  resizeRuns,
  runsAt,
  straightened,
} from "./drain-commands.ts";

const house = readDefault("example-family-house");
/** outside of the south wall, and of the west one: both 15 cm from the line of the house */
const south = (x: number, y: number): Place => ({ x, y, z: 9.15, out: [0, 0, 1] });
const west = (z: number, y: number): Place => ({ x: -0.15, y, z, out: [-1, 0, 0] });
const at = (place: Place, hole = false): Target => ({ kind: "place", place, hole });

function start() {
  const ids = createSequentialIds();
  const first = leadPipe(house, ids, at(south(2, 3), true), at(south(2, 1)));
  assert.ok(first);
  return { ids, ...first };
}
const only = (design: Design) => {
  const [drain, ...more] = drainsOf(design);
  assert.ok(drain && more.length === 0);
  return drain;
};
const isFine = (design: Design) => {
  const checked = validateDesign(JSON.parse(JSON.stringify(canonicalizeDesign(design))));
  assert.ok(checked.ok, JSON.stringify(checked));
  assert.deepStrictEqual(canonicalizeDesign(checked.value), canonicalizeDesign(design));
};

describe("waste pipes", () => {
  it("led with clicks: out of the wall, down, along, into the ground. Saved and read again", () => {
    const { ids, design, drainId, pointId } = start();
    const next = leadPipe(design, ids, { kind: "point", drainId, pointId }, at(south(1, 1)));
    assert.ok(next);
    const drain = only(next.design);
    assert.deepStrictEqual([drain.points.length, drain.runs.length], [3, 2]);
    assert.deepStrictEqual(
      drain.points.map(({ hole }) => hole),
      [true, false, false],
    );
    isFine(next.design);
    const parts = buildScene(next.design).parts.filter(({ kind }) => kind === DRAIN);
    assert.ok(parts.length > 0);
    // it touches the wall, and only its end and the clamps go into it
    for (const point of drain.points) {
      assert.ok(Math.abs(centreOf(drain, point)[2] - 9.15 - 0.055 - 0.015) < 1e-6);
    }
    assert.deepStrictEqual(canonicalizeDesign(deleteDrain(next.design, drainId)), canonicalizeDesign(house));
  });

  it("pieces belong to the floors they are on: they go away with them", () => {
    const ids = createSequentialIds();
    const long = leadPipe(house, ids, at(south(2, 4.5), true), at(south(2, 0.3)));
    assert.ok(long);
    const levels = new Set(
      buildScene(long.design)
        .parts.filter(({ kind }) => kind === DRAIN)
        .map(({ level }) => level),
    );
    assert.strictEqual(levels.size, 2);
  });

  it("from wall to wall it goes around the corner, outside of both", () => {
    const ids = createSequentialIds();
    const made = leadPipe(house, ids, at(south(1, 2), true), at(west(8, 1)));
    assert.ok(made);
    const drain = only(made.design);
    const [a, corner, b] = lineOf(drain, drain.runs[0] as (typeof drain.runs)[0]) as [Vec3, Vec3, Vec3];
    assert.ok(corner && b);
    assert.ok(Math.abs(corner[0] - b[0]) < 1e-6 && Math.abs(corner[2] - a[2]) < 1e-6, String(corner));
    assert.ok(corner[1] < 2 && corner[1] > 1);
    assert.strictEqual(cornerBetween([0, 1, 0], [0, 0, 1], [4, 1, 0], [0, 0, 1]), null);
  });

  it("two and three are joined in one dot, and become one pipe", () => {
    const { ids, design, drainId, pointId } = start();
    const second = leadPipe(design, ids, at(south(0.5, 2), true), { kind: "point", drainId, pointId });
    assert.ok(second);
    const third = leadPipe(second.design, ids, at(south(3, 2), true), { kind: "point", drainId, pointId });
    assert.ok(third);
    const drain = only(third.design);
    assert.strictEqual(runsAt(drain, pointId).length, 3);
    isFine(third.design);
    // taken apart they are three again
    const cut = removePoint(third.design, ids, drainId, pointId);
    assert.strictEqual(drainsOf(cut).length, 0);
    const [run] = runsAt(drain, pointId);
    assert.ok(run);
    const two = removeRun(third.design, ids, drainId, run.id);
    assert.strictEqual(only(two).runs.length, 2);
  });

  it("led onto the middle of another pipe it splits it there", () => {
    const { ids, design, drainId } = start();
    const made = leadPipe(design, ids, at(south(3.5, 2.5), true), { kind: "run", drainId, at: [2, 2, 9.3] });
    assert.ok(made);
    const drain = only(made.design);
    assert.deepStrictEqual([drain.points.length, drain.runs.length], [4, 3]);
    assert.strictEqual(runsAt(drain, made.pointId).length, 3);
    const dot = drain.points.find(({ id }) => id === made.pointId);
    assert.ok(dot && Math.abs(dot.y - 2) < 1e-6 && Math.abs(dot.z - 9.15) < 1e-6);
  });

  it("a dot pulled onto another pipe joins them, one in the middle taken away leaves it straight", () => {
    const { ids, design, drainId, pointId } = start();
    const other = leadPipe(design, ids, at(south(4, 3), true), at(south(4, 1)));
    assert.ok(other);
    assert.strictEqual(drainsOf(other.design).length, 2);
    const joined = joinPoint(other.design, ids, other.drainId, other.pointId, { kind: "point", drainId, pointId });
    assert.ok(joined);
    assert.strictEqual(only(joined.design).runs.length, 2);
    const without = only(removePoint(joined.design, ids, joined.drainId, pointId));
    assert.deepStrictEqual([without.points.length, without.runs.length], [2, 1]);
  });

  it("taking away the piece between two joints makes two pipes", () => {
    const { ids, design, drainId, pointId } = start();
    const on = leadPipe(design, ids, { kind: "point", drainId, pointId }, at(south(4, 1)));
    const more = on && leadPipe(on.design, ids, { kind: "point", ...on }, at(south(4, 3)));
    assert.ok(more);
    const middle = only(more.design).runs[1];
    assert.ok(middle);
    const cut = removeRun(more.design, ids, drainId, middle.id);
    assert.deepStrictEqual(
      drainsOf(cut).map(({ runs }) => runs.length),
      [1, 1],
    );
    isFine(cut);
  });

  it("a dot is added where the pipe was touched, and nothing moves. A thin piece goes into a thick one", () => {
    const { ids, design, drainId } = start();
    const added = insertPoint(design, ids, drainId, [2.05, 2.2, 9.28]);
    assert.ok(added);
    const drain = only(added.design);
    const dot = drain.points.find(({ id }) => id === added.pointId);
    assert.ok(dot && Math.abs(dot.x - 2) < 1e-6 && Math.abs(dot.y - 2.2) < 1e-6 && Math.abs(dot.z - 9.15) < 1e-6);
    const thin = resizeRuns(added.design, drainId, drain.runs[0]?.id, 0.05);
    assert.deepStrictEqual(
      only(thin).runs.map(({ size }) => size),
      [0.05, 0.11],
    );
    const parts = buildDrain(only(thin), house.levels, new Set());
    assert.ok(parts.every(({ positions }) => positions.every(Number.isFinite)));
  });

  it("snaps level, upright and to 45 degrees", () => {
    const last = { ...south(2, 2) };
    const pulled = (x: number, y: number) => {
      const place = straightened(south(x, y), [last], 0.15);
      return [place.x, place.y].map((value) => Math.round(value * 1000) / 1000);
    };
    assert.deepStrictEqual(pulled(3, 2.1), [3, 2]);
    assert.deepStrictEqual(pulled(2.1, 1), [2, 1]);
    assert.deepStrictEqual(pulled(3, 1.1), [3, 1]);
    assert.deepStrictEqual(pulled(3, 1.5), [3, 1.5]);
    // around a corner only its height
    assert.deepStrictEqual(straightened(west(8, 2.1), [last], 0.15).y, 2);
  });
});
