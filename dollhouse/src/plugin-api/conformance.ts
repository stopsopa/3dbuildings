/*
 * Conformance suite: written once, run for every builtin element by three lines beside it. Checks the two halves against
 * each other and hundreds of generated params against the builder, so the editor cannot offer what cannot be built.
 *
 * Node only (tests). Complaints are collected by complaintsOf(), so the suite itself can be tested on a broken element.
 */
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import * as v from "valibot";

import { triangleArea, trianglesOf, volumeOf, isWatertight } from "../../tools/mesh.ts";
import { createRandom } from "../../tools/random-house.ts";
import { assemble } from "../core/parts.ts";
import { isSlot } from "../theme-api/slots.ts";
import type { ElementEditor, FormField, Range } from "./editor.ts";
import { formOf } from "./editor.ts";
import type { OpeningRuntime, OpeningSpace, Params, Runtime } from "./index.ts";
import { completeParams } from "./index.ts";

const MAX_TRIANGLES = 5000;
const CASES = 200;
/** sills and handles may stick out of the wall, not more */
const STICKS_OUT = 0.3;
const WALLS = [0.05, 0.1, 0.3, 1];
/** everything is snapped to 0.1 mm */
const SNAPPED = 0.0001;
const THIN = 1e-6;

/** params at all limits first, then random ones */
function* paramSets(fields: readonly FormField[], random: () => number): Generator<Params> {
  const at = (pick: (field: FormField) => number | string | boolean): Params =>
    Object.fromEntries(fields.map((field) => [field.name, pick(field)]));
  const limit = (end: "min" | "max") =>
    at((field) => {
      const last = end === "max";
      switch (field.type) {
        case "number":
          return field[end];
        case "choice":
          return field.options.at(last ? -1 : 0) as string;
        case "switch":
          return last;
        default:
          return last ? "#ffffff" : "#000000";
      }
    });
  yield limit("min");
  yield limit("max");
  for (;;) {
    yield at((field) => {
      switch (field.type) {
        case "number": {
          const steps = Math.round((field.max - field.min) / field.step);
          return Math.min(field.max, field.min + Math.floor(random() * (steps + 1)) * field.step);
        }
        case "choice":
          return field.options[Math.floor(random() * field.options.length)] as string;
        case "switch":
          return random() < 0.5;
        default:
          return `#${Math.floor(random() * 0xffffff)
            .toString(16)
            .padStart(6, "0")}`;
      }
    });
  }
}

function buildComplaints(runtime: OpeningRuntime, params: Params, space: OpeningSpace): string[] {
  const shapes = runtime.build(params, space);
  if (shapes.length === 0) {
    return [];
  }
  const part = assemble({ entityId: "x", kind: "opening", level: "l", label: "x" }, shapes, {
    point: (local) => local,
    direction: (local) => local,
  });
  const complaints: string[] = [];
  if (!part.positions.every(Number.isFinite)) {
    return ["has coordinates which are not numbers"];
  }
  const triangles = trianglesOf(part);
  const deep = space.thickness / 2 + STICKS_OUT;
  const inside = part.positions.every((value, index) => {
    const [low, high] = [
      [0, space.width],
      [0, space.height],
      [-deep, deep],
    ][index % 3] as [number, number];
    return value >= low - SNAPPED && value <= high + SNAPPED;
  });
  if (!inside) {
    complaints.push("is bigger than its opening");
  }
  if (triangles.some((triangle) => triangleArea(triangle) < THIN)) {
    complaints.push("has triangles without area");
  }
  if (!isWatertight(triangles) || volumeOf(triangles) <= 0) {
    complaints.push("is not a closed body");
  }
  if (triangles.length > MAX_TRIANGLES) {
    complaints.push(`has ${triangles.length} triangles, limit is ${MAX_TRIANGLES}`);
  }
  const unknown = part.groups.filter(({ slot }) => !isSlot(slot) || slot === "missing");
  if (unknown.length > 0) {
    complaints.push(`uses unknown slots: ${unknown.map(({ slot }) => slot).join(", ")}`);
  }
  return complaints;
}

export function complaintsOf(runtime: Runtime, editor: ElementEditor): string[] {
  const complaints: string[] = [];
  const fields = formOf(editor.params);
  if (editor.id !== runtime.id) {
    complaints.push("editor half belongs to another element");
  }
  if (!v.safeParse(editor.params, runtime.defaults).success) {
    complaints.push("defaults do not pass the schema of the form");
  }
  if (JSON.stringify(Object.keys(runtime.defaults)) !== JSON.stringify(fields.map(({ name }) => name))) {
    complaints.push("defaults and form have different params");
  }
  for (const { name } of fields) {
    const help = editor.help[name];
    if (!help?.label || !help.what || !help.how) {
      complaints.push(`param "${name}" has no complete help`);
    }
  }
  if (!editor.label || !editor.about) {
    complaints.push("has no label or description");
  }
  if (runtime.kind === "frame") {
    return complaints;
  }
  const { size } = editor;
  if (!size) {
    return [...complaints, "has no sizes"];
  }

  const random = createRandom(1);
  const between = ({ min, max }: Range) => min + random() * (max - min);
  const sets = paramSets(fields, random);
  for (let index = 0; index < CASES; index += 1) {
    const params = sets.next().value as Params;
    const pick = (range: Range) => [range.min, range.max, range.start][index] ?? between(range);
    const space: OpeningSpace = {
      width: pick(size.width),
      height: pick(size.height),
      thickness: WALLS[index % WALLS.length] as number,
      frame: { width: 0.04 + random() * 0.06, depth: 0.05 + random() * 0.05 },
      joined: { left: random() < 0.3, right: random() < 0.3 },
    };
    if (!v.safeParse(editor.params, params).success) {
      complaints.push(`form offers what its schema refuses: ${JSON.stringify(params)}`);
    }
    let found: string[];
    try {
      found = buildComplaints(runtime, params, space);
    } catch (error) {
      found = [`throws ${(error as Error).message}`];
    }
    if (found.length > 0) {
      // the first one is enough to work with
      const sizeText = `${space.width.toFixed(2)} x ${space.height.toFixed(2)} m`;
      return [...complaints, ...found.map((text) => `${text} (${sizeText}, ${JSON.stringify(params)})`)];
    }
  }
  return complaints;
}

/** url: import.meta.url of the test beside the element */
export function runPluginConformance(url: string, runtime: Runtime, editor: ElementEditor): void {
  describe(`element ${runtime.id}`, () => {
    it("lives in the directory named like it", () => {
      const [kind, name] = runtime.id.split(".");
      assert.ok(new URL(".", url).pathname.endsWith(`/plugins/${kind}/${name}/`));
      assert.strictEqual(runtime.kind, kind);
    });

    it("both halves fit together and everything offered can be built", () => {
      assert.deepStrictEqual(complaintsOf(runtime, editor), []);
    });

    it("damaged params are completed", () => {
      const damaged = Object.fromEntries(Object.keys(runtime.defaults).map((name) => [name, null as never]));
      assert.deepStrictEqual(completeParams(runtime, damaged, runtime.version), runtime.defaults);
    });

    it("public half imports only the plugin contract", () => {
      const source = readFileSync(new URL("runtime.ts", url), "utf8");
      for (const [, from] of source.matchAll(/from "([^"]+)"/g)) {
        assert.strictEqual(from, "../../../plugin-api/index.ts");
      }
    });
  });
}
