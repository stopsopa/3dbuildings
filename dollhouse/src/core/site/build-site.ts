/*
 * Garden as parts. It belongs to no floor: its level is SITE, which is never taken off.
 *
 * Fences and things are put together from equal pieces. The pieces are kept beside the finished mesh, so the viewer can
 * draw many of them at once.
 */
import type { FenceRuntime, Params } from "../../plugin-api/index.ts";
import { completeParams } from "../../plugin-api/index.ts";
import { findRuntime } from "../../plugins/registry.ts";
import type { SlotName } from "../../theme-api/slots.ts";
import { level } from "../geometry/convex.ts";
import { directionOf, distance } from "../geometry/plane.ts";
import type { Bounds, Copies, Part, Place, Shape } from "../parts.ts";
import { assemble, box, copied, joined, placing, prism } from "../parts.ts";
import type { PlacedFence, PlacedGround, PlacedProp, PlacedSite } from "./place.ts";
import { GROUND_TOP, propRuntime } from "./place.ts";

export const SITE = "site";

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
const standing = new Map<string, Part>();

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
  `${id} ${JSON.stringify(Object.entries(params).filter(([name]) => !colors.includes(name)))}`;

function buildGround({ ground, regions }: PlacedGround): Part[] {
  const runtime = findRuntime(ground.type);
  const slot: SlotName = runtime?.kind === "ground" ? runtime.slot : "missing";
  const shapes = regions.map((rings) =>
    prism({ rings, bottom: level(0), top: level(GROUND_TOP), side: () => slot, slots: { top: slot, bottom: slot } }),
  );
  const info = { entityId: ground.id, kind: "ground", level: SITE, label: ground.id };
  return shapes.length > 0 ? [{ ...info, ...joined(shapes) }] : [];
}

const STAND_IN: Pick<FenceRuntime, "step"> & { post: Shape; panel: Shape } = {
  step: 2,
  post: box("missing", [-0.05, 0, -0.05], [0.05, 1, 0.05]),
  panel: box("missing", [0.05, 0.1, -0.02], [1.95, 0.9, 0.02]),
};

function buildFence({ fence, sections }: PlacedFence): Part {
  const found = findRuntime(fence.type);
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
const boxOf = (slot: SlotName, { width, depth, height }: PlacedProp["size"], color?: string): Shape =>
  box(slot, [-width / 2, 0, -depth / 2], [width / 2, height, depth / 2], color);

function buildProp({ prop, size, height }: PlacedProp): Part {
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
    const file = `${runtime.id.replace(".", "/")}/${runtime.model}`;
    return { ...assemble(info, [boxOf(slot, size, color)], placing(place)), model: { file, place, colors } };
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
    ...fences.map((placed) => remember(standing, JSON.stringify(placed), () => buildFence(placed))),
    ...props.map((placed) => remember(standing, JSON.stringify(placed), () => buildProp(placed))),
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
