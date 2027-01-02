/*
 * Conformance suite: written once, run for every builtin element by three lines beside it. Checks the two halves against
 * each other and hundreds of generated params against the builder, so the editor cannot offer what cannot be built.
 *
 * Node only (tests). Complaints are collected by complaintsOf(), so the suite itself can be tested on a broken element.
 */
import assert from "node:assert";
import { plus, turned } from "../core/turn.ts";
import { globSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import * as v from "valibot";

import { triangleArea, trianglesOf, volumeOf, isWatertight } from "../../tools/mesh.ts";
import { createRandom } from "../../tools/random-house.ts";
import { readModels } from "../../tools/models.ts";
import type { Shape } from "../core/parts.ts";
import { assemble } from "../core/parts.ts";
import { buildStreet } from "../core/site/street.ts";
import { isSlot } from "../theme-api/slots.ts";
import type { ElementEditor, FormField, Range } from "./editor.ts";
import { formOf } from "./editor.ts";
import type {
  FenceRuntime,
  OpeningRuntime,
  OpeningSpace,
  Params,
  PropRuntime,
  Runtime,
  StreetRuntime,
} from "./index.ts";
import { completeParams, packedTurn } from "./index.ts";

const MAX_TRIANGLES = 6000;
/** there are many of them in a house */
const MAX_FURNITURE = 3000;
const CASES = 200;
/** sills and handles may stick out of the wall, not more */
const STICKS_OUT = 0.3;
const WALLS = [0.05, 0.1, 0.3, 1];
/** everything is snapped to 0.1 mm */
const SNAPPED = 0.0001;
const THIN = 1e-6;
/** where a door was cut out of a model a sliver may be left, seen by nobody */
const THIN_MODEL = 1e-9;
/** wheels may sink in or hang over the ground by this much */
const STANDS = 0.02;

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
          return field.type === "image" ? (last ? "pictures.mine" : "") : last ? "#ffffff" : "#000000";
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
        case "image":
          return "";
        default:
          return `#${Math.floor(random() * 0xffffff)
            .toString(16)
            .padStart(6, "0")}`;
      }
    });
  }
}

type Limits = [low: number, high: number][];

/** limits: along x, y and z */
function shapeComplaints(shapes: readonly Shape[], limits: Limits, most = MAX_TRIANGLES, thin = THIN): string[] {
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
  const inside = part.positions.every((value, index) => {
    const [low, high] = limits[index % 3] as [number, number];
    return value >= low - SNAPPED && value <= high + SNAPPED;
  });
  if (!inside) {
    complaints.push("is bigger than its place");
  }
  if (triangles.some((triangle) => triangleArea(triangle) < thin)) {
    complaints.push("has triangles without area");
  }
  if (!isWatertight(triangles) || volumeOf(triangles) <= 0) {
    complaints.push("is not a closed body");
  }
  if (triangles.length > most) {
    complaints.push(`has ${triangles.length} triangles, limit is ${most}`);
  }
  const unknown = part.groups.filter(({ slot }) => !isSlot(slot) || slot === "missing");
  if (unknown.length > 0) {
    complaints.push(`uses unknown slots: ${unknown.map(({ slot }) => slot).join(", ")}`);
  }
  return complaints;
}

function buildComplaints(runtime: OpeningRuntime, params: Params, space: OpeningSpace): string[] {
  const deep = space.thickness / 2 + STICKS_OUT;
  const leaves = runtime.leaves?.(params, space) ?? [];
  const limits: Limits = [
    [0, space.width],
    [0, space.height],
    [-deep, deep],
  ];
  return [
    ...shapeComplaints([...runtime.build(params, space), ...leaves.flatMap(({ shapes }) => shapes)], limits),
    ...(leaves.some(
      ({ degrees, shapes, slides = [0, 0, 0] }) =>
        !(Math.abs(degrees) > 0 || Math.hypot(...slides) > 0) || Math.abs(degrees) > 180 || shapes.length === 0,
    )
      ? ["has a leaf which does not open"]
      : []),
  ];
}

function fenceComplaints(runtime: FenceRuntime, params: Params): string[] {
  const height: Limits[number] = [0, runtime.height(params)];
  const thick: Limits[number] = [-STICKS_OUT / 2, STICKS_OUT / 2];
  const [post, panel] = [runtime.post(params), runtime.panel(params)];
  return [
    ...(post.length === 0 || panel.length === 0 ? ["has no post or no panel"] : []),
    ...shapeComplaints(post, [thick, height, thick]),
    ...shapeComplaints(panel, [[0, runtime.step], height, thick]),
  ];
}

function propComplaints(runtime: PropRuntime, params: Params): string[] {
  const { width, depth, height } = runtime.size(params);
  const model = readModels().get(`${runtime.id.replace(".", "/")}/${runtime.model}`);
  const every = Array.from({ length: runtime.variants ?? 1 }, (_, index) => createRandom(index + 1));
  const built = runtime.build
    ? every.map((random) => (runtime.build as NonNullable<PropRuntime["build"]>)(params, random))
    : [model ? [model, ...model.leaves.map(({ shape }) => shape)] : []];
  const hanging = [...(runtime.hanging?.(params) ?? []), ...(runtime.doors?.(params) ?? [])];
  const lid = runtime.lid?.(params);
  const contents = (runtime.contents?.(params, createRandom(1)) ?? []).map((content) =>
    assemble({ entityId: "x", kind: "prop", level: "l", label: "x" }, content.shapes, {
      point: (local) => plus(content.packed.at, turned(packedTurn(content), local)),
      direction: (local) => turned(packedTurn(content), local),
    }),
  );
  return built.flatMap((still) => {
    const shapes = [...still, ...hanging.flatMap((piece) => piece.shapes), ...(lid?.shapes ?? []), ...contents];
    const lowest = Math.min(...shapes.flatMap(({ positions }) => positions.filter((_, index) => index % 3 === 1)));
    const painted = Object.keys(runtime.paint?.(params) ?? {});
    const slots = new Set(shapes.flatMap(({ groups }) => groups.map(({ slot }) => slot as string)));
    return [
      ...(shapes.length === 0 ? ["has nothing to show: neither build nor model"] : []),
      ...(shapes.length > 0 && Math.abs(lowest) > STANDS
        ? [`does not stand on the ground but ${lowest.toFixed(3)} m above`]
        : []),
      ...painted.filter((slot) => !slots.has(slot)).map((slot) => `paints "${slot}" which it does not have`),
      ...shapeComplaints(
        shapes,
        [
          [-width / 2, width / 2],
          [0, height],
          [-depth / 2, depth / 2],
        ],
        runtime.kind === "prop" ? MAX_TRIANGLES : MAX_FURNITURE,
        model ? THIN_MODEL : THIN,
      ),
    ];
  });
}

function streetComplaints(runtime: StreetRuntime, params: Params): string[] {
  const strips = runtime.profile(params);
  const lying = strips.filter(({ dash }) => !dash);
  const half = Math.max(0, ...strips.flatMap(({ from, to }) => [Math.abs(from), Math.abs(to)]));
  const path = [
    { x: 0, z: 0 },
    { x: 40, z: 0 },
    { x: 40, z: 40 },
  ];
  const built = buildStreet(runtime, params, path, { x: 20, z: 20 });
  // a driveway may go far to either side
  const way = runtime.driveway?.(params);
  const aside = half + 1 + (way ? way.length + Math.abs(way.slant) + Math.abs(way.spread) + Math.abs(way.tilt) : 0);
  const around: Limits[number] = [-aside, 40 + aside];
  return [
    ...(runtime.fade(params) > 0 ? [] : ["does not fade"]),
    ...(lying.some(({ from, to }, index) => from >= to || (index > 0 && from !== lying[index - 1]?.to))
      ? ["has strips which do not touch each other"]
      : []),
    ...(built ? shapeComplaints([built], [around, [0, 0.3], around], Infinity) : ["has nothing to show"]),
  ];
}

/** what is checked with every set of params. Openings have sizes too, see below */
function partComplaints(runtime: Runtime, params: Params): string[] {
  switch (runtime.kind) {
    case "fence":
      return fenceComplaints(runtime, params);
    case "prop":
    case "furniture":
    case "living":
      return propComplaints(runtime, params);
    case "hose": {
      const path = [
        { x: 0, z: 0 },
        { x: 2, z: 1 },
        { x: 2.1, z: 4 },
        { x: 2, z: 1.2 },
      ];
      const limits: Limits = [
        [-1, 3],
        [0, 1.2],
        [-1, 5],
      ];
      const wall = { x: 0, z: 0, out: { x: 1, z: 0 } };
      return [null, wall].flatMap((start) => {
        const shapes = runtime.build(
          params,
          runtime.line(params, path, start, () => 0),
          start,
        );
        return shapes.length === 0 ? ["has nothing to show"] : shapeComplaints(shapes, limits);
      });
    }
    case "street":
      return streetComplaints(runtime, params);
    case "ground":
      return isSlot(runtime.slot) && /^(?:ground|pool)\./.test(runtime.slot)
        ? []
        : [`has no surface for ground: ${runtime.slot}`];
    default:
      return [];
  }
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
  const random = createRandom(1);
  const sets = paramSets(fields, random);
  if (runtime.kind === "frame") {
    return complaints;
  }
  if (runtime.kind !== "opening" && runtime.kind !== "door" && runtime.kind !== "window") {
    for (let index = 0; index < (fields.length > 0 ? CASES / 4 : 1); index += 1) {
      const params = sets.next().value as Params;
      const allowed = v.safeParse(editor.params, params).success;
      const found = [...(allowed ? [] : ["form offers what its schema refuses"]), ...partComplaints(runtime, params)];
      if (found.length > 0) {
        return [...complaints, ...found.map((text) => `${text} (${JSON.stringify(params)})`)];
      }
    }
    return complaints;
  }
  const { size } = editor;
  if (!size) {
    return [...complaints, "has no sizes"];
  }

  const between = ({ min, max }: Range) => min + random() * (max - min);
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

    it("files have a licence", () => {
      const files = globSync("models/*", { cwd: new URL(".", url).pathname });
      const assets = files.length > 0 ? readFileSync(new URL("ASSETS.md", url), "utf8") : "";
      for (const file of files) {
        assert.ok(assets.includes(`\`${file.split("/").at(-1)}\``), `${file} is not in ASSETS.md`);
      }
    });

    it("public half imports only the plugin contract", () => {
      const source = readFileSync(new URL("runtime.ts", url), "utf8");
      for (const [, from] of source.matchAll(/from "([^"]+)"/g)) {
        assert.strictEqual(from, "../../../plugin-api/index.ts");
      }
    });
  });
}
