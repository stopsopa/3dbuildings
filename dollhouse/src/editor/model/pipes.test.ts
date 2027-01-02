import assert from "node:assert";
import { describe, it } from "node:test";

import { readDefault } from "../../../tests/helpers/fixtures.ts";
import { buildScene } from "../../core/build.ts";
import { createSequentialIds } from "../../core/ids.ts";
import { canonicalizeDesign, validateDesign } from "../../core/schema/index.ts";
import type { Design } from "../../core/schema/types.ts";
import {
  addPipe,
  deletePipe,
  gutterAt,
  isPlacedByHand,
  movePipe,
  movePipeTo,
  gutterSides,
  pipesOf,
  resetPipes,
} from "./pipe-commands.ts";
import { stillThere } from "./selection.ts";
import { dragRoof, pickRoof } from "./roof-tools.ts";
import { setSide } from "./roof-commands.ts";

const house = readDefault("example-family-house");
const ids = createSequentialIds(["pipe-1"]);
const scene = buildScene(house);
const [gutter] = scene.gutters;
const side = { roofId: gutter?.ownerId as string, planeId: gutter?.planeId as string };
const shownOn = (design: Design) =>
  buildScene(design)
    .gutters.filter(({ ownerId, planeId }) => ownerId === side.roofId && planeId === side.planeId)
    .flatMap(({ pipes }) => pipes);
const options = { reach: 0.3, grid: true, free: false };

describe("downpipes", () => {
  it("place themselves until one is changed, then all of that side stay", () => {
    assert.strictEqual(isPlacedByHand(house, side), false);
    const [first] = pipesOf(house, side);
    const moved = movePipe(house, side, first?.id as string, 5);
    assert.strictEqual(isPlacedByHand(moved, side), true);
    assert.strictEqual(shownOn(moved).find(({ id }) => id === first?.id)?.offset, 5);
    assert.deepStrictEqual(validateDesign(moved).findings, []);
    assert.deepStrictEqual(canonicalizeDesign(canonicalizeDesign(moved)), canonicalizeDesign(moved));
    assert.deepStrictEqual(shownOn(resetPipes(moved, side)), shownOn(house));
  });

  it("added where there is space, removed to the last one, side without a gutter has none", () => {
    const added = addPipe(house, ids, side);
    assert.ok(added);
    assert.strictEqual(shownOn(added.design).length, shownOn(house).length + 1);
    const none = pipesOf(added.design, side).reduce((design, { id }) => deletePipe(design, side, id), added.design);
    assert.strictEqual(shownOn(none).length, 0);
    assert.ok(buildScene(none).parts.some(({ label }) => label === `gutter/${side.roofId}`));
    const off = setSide(house, side.roofId, side.planeId, { gutter: false });
    assert.strictEqual(buildScene(off).gutters.length, scene.gutters.length - 1);
  });

  it("picked on the plan and dragged along, never past the end of its gutter", () => {
    const pipe = gutter?.pipes[0];
    assert.ok(pipe && gutter);
    const picked = pickRoof(house, scene, pipe.at, 0.2, null);
    assert.ok(picked?.kind === "pipe" && picked.pipeId === pipe.id);
    // also when its roof is selected, whose corner is near
    const roof = { kind: "roof" as const, roomId: null, roofId: side.roofId, planeId: side.planeId };
    assert.strictEqual(pickRoof(house, scene, pipe.at, 1, roof)?.kind, "pipe");
    const corner = house.roofs.find(({ id }) => id === side.roofId)?.footprint[0];
    assert.ok(corner);
    assert.strictEqual(pickRoof(house, scene, corner, 1, roof)?.kind, "roof");
    const [start, end] = gutter.line;
    const far = { x: start.x + (end.x - start.x) * 5, z: start.z + (end.z - start.z) * 5 };
    for (const to of [far, { x: start.x * 2 - far.x, z: start.z * 2 - far.z }]) {
      const { design } = dragRoof(house, scene, picked, pipe.at, to, options, "level-1");
      const offset = pipesOf(design, side).find(({ id }) => id === pipe.id)?.offset as number;
      assert.ok(offset >= gutter.from - 0.001 && offset <= gutter.to + 0.001, String(offset));
    }
    assert.strictEqual(gutterAt(scene.gutters, pipe.at, 0.3)?.gutter, gutter);
  });

  it("goes over to another side: dragged there on the plan or chosen, its selection follows", () => {
    const sides = gutterSides(house, scene.gutters, side.roofId);
    assert.deepStrictEqual(sides.map(({ name }) => name).sort(), ["Bottom", "Top"]);
    const other = scene.gutters.find(({ ownerId, planeId }) => ownerId === side.roofId && planeId !== side.planeId);
    const pipe = gutter?.pipes[0];
    assert.ok(other && pipe);
    const there = { roofId: other.ownerId, planeId: other.planeId };
    const before = pipesOf(house, there).length;
    const chosen = { kind: "pipe" as const, roomId: null, ...side, pipeId: pipe.id };
    const [a, b] = other.line;
    const to = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    for (const moved of [
      dragRoof(house, scene, chosen, pipe.at, to, options, "level-1").design,
      movePipeTo(house, side, pipe.id, there),
    ]) {
      assert.strictEqual(pipesOf(moved, there).length, before + 1);
      assert.strictEqual(pipesOf(moved, side).length, 0);
      assert.deepStrictEqual(stillThere(moved, chosen), { ...chosen, ...there });
      assert.deepStrictEqual(validateDesign(moved).findings, []);
      // the side it left places one by itself again: another one, not the same twice
      const all = buildScene(resetPipes(moved, side)).gutters.flatMap(({ pipes }) => pipes.map(({ id }) => id));
      assert.strictEqual(new Set(all).size, all.length);
    }
  });

  it("stands at the wall also when the roof is bigger or smaller than the house, or has another overhang", () => {
    const LOW = 0.1;
    const cottage = readDefault("example-cottage");
    const zs = cottage.roofs[0]?.footprint.map(({ z }) => z) ?? [];
    const [north, south] = [Math.min(...zs), Math.max(...zs)];
    for (const shift of [-0.4, -0.15, 0, 0.35, 0.8]) {
      for (const eaves of [0.05, 0.4, 1.2]) {
        const roofs = cottage.roofs.map((roof) => {
          const [top, bottom] = [
            Math.min(...roof.footprint.map(({ z }) => z)),
            Math.max(...roof.footprint.map(({ z }) => z)),
          ];
          const footprint = roof.footprint.map((at) => ({
            ...at,
            z: at.z === top ? top - shift : at.z === bottom ? bottom + shift : at.z,
          }));
          return { ...roof, footprint, overhang: { ...roof.overhang, eaves } };
        });
        const { parts } = buildScene({
          ...cottage,
          porches: [],
          openings: [],
          chimneys: [],
          icons: [],
          roofs: roofs.slice(0, 1),
        });
        const pipes = parts.filter(({ kind }) => kind === "pipe");
        assert.strictEqual(pipes.length, 2);
        for (const { positions } of pipes) {
          const lowest = Math.min(...positions.filter((_value, index) => index % 3 === 1));
          const foot = positions.filter(
            (_v, index) => index % 3 === 2 && (positions[index - 1] as number) < lowest + LOW,
          );
          // the roof of the example stands exactly on its walls
          const away = Math.min(...foot) < (north + south) / 2 ? north - Math.max(...foot) : Math.min(...foot) - south;
          assert.ok(away > 0.03 && away < 0.08, `shift ${shift}, overhang ${eaves}: ${away}`);
        }
        const channel = parts.find(({ kind }) => kind === "gutter");
        const depths = channel?.positions.filter((_value, index) => index % 3 === 2) ?? [];
        assert.ok(
          Math.min(...depths.map((z) => Math.max(north - z, z - south))) > -0.001,
          `gutter in the wall: ${shift} ${eaves}`,
        );
      }
    }
  });
});
