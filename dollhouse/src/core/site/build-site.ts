/*
 * Garden as parts. It belongs to no floor: its level is SITE, which is never taken off.
 *
 * Fences and things are put together from equal pieces. The pieces are kept beside the finished mesh, so the viewer can
 * draw many of them at once.
 */
import type { FenceRuntime, Params, PropRuntime } from "../../plugin-api/index.ts";
import { completeParams, packedTurn } from "../../plugin-api/index.ts";
import { findRuntime, skinName, THEME_MODEL } from "../../plugins/registry.ts";
import type { SlotName } from "../../theme-api/slots.ts";
import { grow, level } from "../geometry/convex.ts";
import type { Region } from "../geometry/regions.ts";
import { cutOut } from "../geometry/regions.ts";
import { directionOf, distance } from "../geometry/plane.ts";
import type { Bounds, Copies, Part, Place, Shape, Vec3 } from "../parts.ts";
import { assemble, box, copied, joined, placing, prism } from "../parts.ts";
import type { Point } from "../schema/types.ts";
import type { PlacedFence, PlacedGround, PlacedProp, PlacedSite } from "./place.ts";
import { GROUND_TOP, groundAt, groundTop, propRuntime, SITE } from "./place.ts";
import { both, plus, turned, turnOnPlan } from "../turn.ts";
import { buildStreet } from "./street.ts";

export { SITE };

/** random numbers from a name: the same tree looks the same everywhere and always */
export function randomFrom(name: string): () => number {
  let state = 2166136261;
  for (const letter of name) {
    state = Math.imul(state ^ letter.charCodeAt(0), 16777619) >>> 0;
  }
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const MOST_KEPT = 200;
/** what was built stays for the next time: a garden is not calculated again with every change of the house */
function remember<T>(kept: Map<string, T>, key: string, make: () => T): T {
  const known = kept.get(key);
  if (known !== undefined) {
    return known;
  }
  if (kept.size >= MOST_KEPT) {
    kept.clear();
  }
  const made = make();
  kept.set(key, made);
  return made;
}
const built = new Map<string, Shape | null>();
const standing = new Map<string, Part[]>();

/** one broken element must not take the house with it. null = a stand-in is needed */
function attempt(key: string, build: () => Shape[]): Shape | null {
  return remember(built, key, () => {
    try {
      const made = joined(build());
      return made.indices.length > 0 && made.positions.every(Number.isFinite) ? made : null;
    } catch {
      return null;
    }
  });
}

const keyOf = (id: string, params: Params, colors: readonly string[] = []) =>
  `${id} ${JSON.stringify(Object.entries(params).filter(([name]) => !colors.includes(name)))} ${skinName()}`;

function buildGround({ ground, regions }: PlacedGround): Part[] {
  const runtime = findRuntime(ground.type);
  const look = runtime?.kind === "ground" ? runtime : null;
  const slab = (rings: Region, slot: SlotName, top: number) =>
    prism({ rings, bottom: level(0), top: level(top), side: () => slot, slots: { top: slot, bottom: slot } });
  const surface = (rings: Region) => slab(rings, look?.slot ?? "missing", look?.top ?? GROUND_TOP);
  const shapes = regions.flatMap((region) => {
    const [outline = [], ...holes] = region;
    const { edge } = look ?? {};
    const inner = edge ? grow(outline, () => -edge.width) : null;
    // too narrow for a border: then all of it is water
    return edge && inner
      ? [
          ...cutOut(region, [inner]).map((rings) => slab(rings, edge.slot, edge.height)),
          ...cutOut([inner], holes).map(surface),
        ]
      : [surface(region)];
  });
  const info = { entityId: ground.id, kind: "ground", level: SITE, label: ground.id };
  return shapes.length > 0 ? [{ ...info, ...joined(shapes) }] : [];
}

const STAND_IN: Pick<FenceRuntime, "step"> & { post: Shape; panel: Shape } = {
  step: 2,
  post: box("missing", [-0.05, 0, -0.05], [0.05, 1, 0.05]),
  panel: box("missing", [0.05, 0.1, -0.02], [1.95, 0.9, 0.02]),
};

/** stand-in for a line which cannot be built */
function lineOf(from: Point, to: Point): Shape {
  const along = directionOf(from, to);
  const turnDeg = (Math.atan2(along.z, along.x) * 180) / Math.PI;
  const place: Place = { at: [from.x, 0, from.z], turnDeg, scale: [1, 1, 1] };
  const bar = box("missing", [0, 0, -0.02], [distance(from, to), 0.04, 0.02]);
  return assemble({ entityId: "", kind: "", level: "", label: "" }, [bar], placing(place));
}

function buildFence({ fence, sections, wall, house }: PlacedFence, patches: readonly PlacedGround[]): Part {
  const found = findRuntime(fence.type);
  if (found?.kind === "hose") {
    const own = completeParams(found, fence.params, fence.pluginVersion);
    const rings = patches.map(({ ground }) => ({ ring: ground.outline, top: groundTop(ground.type) }));
    let line: Vec3[] = [];
    try {
      line = found.line(own, fence.path, wall, (x, z) => groundAt({ x, z }, rings));
    } catch {
      // shown as a line, see below
    }
    const shape = attempt(`${fence.id} ${JSON.stringify([fence, wall, rings])}`, () => found.build(own, line, wall));
    const info = { entityId: fence.id, kind: "fence", level: SITE, label: fence.id };
    return shape
      ? {
          ...info,
          ...shape,
          ...(line.length > 2 ? { play: { kind: "hose", type: fence.type, params: own, line, wall } } : {}),
        }
      : { ...info, ...joined(sections.map(([from, to]) => lineOf(from, to))) };
  }
  if (found?.kind === "street") {
    const info = { entityId: fence.id, kind: "fence", level: SITE, label: fence.id };
    const shape = buildStreet(found, completeParams(found, fence.params, fence.pluginVersion), fence.path, house);
    return { ...info, ...(shape ?? joined(sections.map(([from, to]) => lineOf(from, to)))) };
  }
  const runtime = found?.kind === "fence" ? found : null;
  const params = runtime ? completeParams(runtime, fence.params, fence.pluginVersion) : {};
  const whole = keyOf(fence.type, params);
  const post = runtime && attempt(`${whole} post`, () => runtime.post(params));
  const panel = runtime && attempt(`${whole} panel`, () => runtime.panel(params));
  const { step, ...shapes } = runtime && post && panel ? { step: runtime.step, post, panel } : STAND_IN;
  const places = sections.flatMap(([from, to]) => {
    const along = directionOf(from, to);
    const turnDeg = (Math.atan2(along.z, along.x) * 180) / Math.PI;
    const count = Math.max(1, Math.round(distance(from, to) / step));
    const each = distance(from, to) / count;
    return Array.from({ length: count }, (_, index): Place => ({
      at: [from.x + along.x * each * index, 0, from.z + along.z * each * index],
      turnDeg,
      scale: [each / step, 1, 1],
    }));
  });
  const posts = places.map((place): Place => ({ ...place, scale: [1, 1, 1] }));
  if (!fence.closed) {
    const [, end] = sections.at(-1) as PlacedFence["sections"][number];
    posts.push({ ...(posts.at(-1) as Place), at: [end.x, 0, end.z] });
  }
  const key = keyOf(fence.type, params, runtime?.colors);
  return copied({ entityId: fence.id, kind: "fence", level: SITE, label: fence.id }, [
    { key: `${key} post`, shape: shapes.post, places: posts },
    { key: `${key} panel`, shape: shapes.panel, places },
  ]);
}

/** box of its size: for what is not installed, and until a model is loaded */
export const boxOf = (slot: SlotName, { width, depth, height }: PlacedProp["size"], color?: string): Shape =>
  box(slot, [-width / 2, 0, -depth / 2], [width / 2, height, depth / 2], color);

function buildProp(placed: PlacedProp): Part[] {
  const { prop, height } = placed;
  const runtime = propRuntime(prop.type);
  const still = buildStill(placed);
  const params = runtime ? completeParams(runtime, prop.params, prop.pluginVersion) : {};
  const place = placing({ at: [prop.x, height, prop.z], turnDeg: prop.rotationDeg, scale: [1, 1, 1] });
  const lid = runtime?.lid?.(params);
  const turn = turnOnPlan(prop.rotationDeg);
  const info = { entityId: prop.id, kind: "prop", level: SITE };
  return [
    { ...still, ...playOf(placed, params) },
    ...(lid
      ? [
          {
            ...assemble({ ...info, label: `${prop.id}/lid` }, lid.shapes, place),
            play: {
              ...{ kind: "lid" as const, of: prop.id, at: place.point(lid.at), degrees: lid.degrees },
              axis: place.direction(lid.axis === "x" ? [1, 0, 0] : [0, 1, 0]),
            },
          },
        ]
      : []),
    ...(runtime?.contents?.(params, randomFrom(prop.id)) ?? []).map((content, order): Part => {
      const packed = both(turn, packedTurn(content));
      const at = place.point(content.packed.at);
      const { lands } = content;
      return {
        ...assemble({ ...info, label: `${prop.id}/thing-${order + 1}` }, content.shapes, {
          point: (local) => plus(at, turned(packed, local)),
          direction: (local) => turned(packed, local),
        }),
        play: {
          ...{ kind: "spills", of: prop.id, order, at, turn: packed, to: place.point(lands.at) },
          lies: both(turn, turnOnPlan(lands.turnDeg)),
          ...(content.rolls ? { rolls: true } : {}),
        },
      };
    }),
    ...(runtime?.hanging?.(params) ?? []).map(({ shapes, at, axis, degrees }, index): Part => {
      const label = `${prop.id}/hanging-${index + 1}`;
      return {
        ...assemble({ entityId: prop.id, kind: "prop", level: SITE, label }, shapes, place),
        swing: {
          key: label,
          kind: "rocks",
          at: place.point(at),
          axis: place.direction(axis === "x" ? [1, 0, 0] : [0, 1, 0]),
          degrees,
        },
      };
    }),
    // a shed: each door opens by itself and stays open
    ...(runtime?.doors?.(params) ?? []).map(({ shapes, at, axis, degrees }, index): Part => {
      const label = `${prop.id}/door-${index + 1}`;
      return {
        ...assemble({ entityId: prop.id, kind: "prop", level: SITE, label }, shapes, place),
        swing: {
          key: label,
          kind: "opens",
          at: place.point(at),
          axis: place.direction(axis === "x" ? [1, 0, 0] : [0, 1, 0]),
          degrees,
        },
      };
    }),
  ];
}

/** what a visitor of the viewer can do with it */
function playOf({ prop, size, height }: PlacedProp, params: Params): Pick<Part, "play"> {
  const at: Vec3 = [prop.x, height, prop.z];
  const runtime = propRuntime(prop.type);
  switch (runtime?.plays) {
    case "rolls":
      return { play: { kind: "rolls", at: [at[0], height + size.height / 2, at[2]], radius: size.height / 2 } };
    case "bends":
      return {
        play: { kind: "bends", at, height: size.height, ...(runtime.sheds === "needles" ? { needles: true } : {}) },
      };
    case "tips": {
      // always on its front: behind it is a wall, most of the time
      const axis = placing({ at, turnDeg: prop.rotationDeg, scale: [1, 1, 1] }).direction([-1, 0, 0]);
      return { play: { kind: "falls", at, axis, blocked: -1, pivot: size.depth / 2 } };
    }
    case "falls": {
      const { lean } = params;
      const axis = placing({ at, turnDeg: prop.rotationDeg, scale: [1, 1, 1] }).direction([0, 0, -1]);
      const blocked = lean === "right" ? { blocked: 1 as const } : lean === "left" ? { blocked: -1 as const } : {};
      return { play: { kind: "falls", at, axis, ...blocked } };
    }
    default:
      return {};
  }
}

/** shape of an element, kept for the next time. null = it cannot be built */
export function builtShape(runtime: PropRuntime, params: Params, id: string): Shape | null {
  const variant = Math.floor(randomFrom(id)() * (runtime.variants ?? 1));
  return attempt(
    `${keyOf(runtime.id, params)} ${variant}`,
    () => runtime.build?.(params, randomFrom(`${runtime.id} ${variant}`)) ?? [],
  );
}

function buildStill({ prop, size, height }: PlacedProp): Part {
  const info = { entityId: prop.id, kind: "prop", level: SITE, label: prop.id };
  const place: Place = { at: [prop.x, height, prop.z], turnDeg: prop.rotationDeg, scale: [1, 1, 1] };
  const runtime = propRuntime(prop.type);
  if (!runtime) {
    return assemble(info, [boxOf("missing", size)], placing(place));
  }
  const params = completeParams(runtime, prop.params, prop.pluginVersion);
  if (runtime.model !== undefined) {
    const colors = runtime.paint?.(params) ?? {};
    const [painted] = Object.entries(colors) as [SlotName, string][];
    const [slot, color]: [SlotName, string | undefined] = painted ?? ["plastic", undefined];
    const file = runtime.model.startsWith(THEME_MODEL)
      ? runtime.model
      : `${runtime.id.replace(".", "/")}/${runtime.model}`;
    const scale: Vec3 = runtime.stretched ? [size.width, size.height, size.depth] : [1, 1, 1];
    return {
      ...assemble(info, [boxOf(slot, size, color)], placing(place)),
      model: { file, place: { ...place, scale }, colors },
    };
  }
  const variant = Math.floor(randomFrom(prop.id)() * (runtime.variants ?? 1));
  const random = randomFrom(`${runtime.id} ${variant}`);
  const shape = attempt(`${keyOf(runtime.id, params)} ${variant}`, () => runtime.build?.(params, random) ?? []);
  return shape
    ? copied(info, [
        { key: `${keyOf(runtime.id, params, runtime.colors)} ${variant}`, shape, places: [place] } satisfies Copies,
      ])
    : assemble(info, [boxOf("missing", size)], placing(place));
}

export function buildSite({ ground, fences, props }: PlacedSite): Part[] {
  return [
    ...ground.flatMap(buildGround),
    ...fences.flatMap((placed) => {
      const under = ground.map(({ ground: { outline, type } }) => [outline, type]);
      return remember(standing, JSON.stringify([skinName(), placed, under]), () => [buildFence(placed, ground)]);
    }),
    ...props.flatMap((placed) => remember(standing, JSON.stringify([skinName(), placed]), () => buildProp(placed))),
  ];
}

/** slab under everything. Not a part of the design: whether there is one is decided by its presentation */
export function buildBase({ min, max }: Bounds, margin: number, thickness: number): Part {
  const part = box("base.side", [min[0] - margin, -thickness, min[2] - margin], [max[0] + margin, 0, max[2] + margin]);
  // box() goes axis by axis, the last but two faces are bottom and top
  const groups = part.groups.flatMap(({ count }) => {
    const face = count / 6;
    return [
      { slot: "base.side" as const, start: 0, count: face * 3 },
      { slot: "base.top" as const, start: face * 3, count: face },
      { slot: "base.side" as const, start: face * 4, count: face * 2 },
    ];
  });
  return { entityId: SITE, kind: "base", level: SITE, label: "base", ...part, groups };
}
