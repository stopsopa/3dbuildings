/*
 * Pieces and small sums which several themes need: windows with any number of panes, shutters, ridge tiles, and where a
 * decoration has space. What only one theme has stays in its directory.
 */
import type { Shape, Vec3 } from "../core/parts.ts";
import { box, tube } from "../core/parts.ts";
import type { Leaf, OpeningSpace, Params } from "../plugin-api/index.ts";
import { glazed, ledge, windowFrame, windowPlaces } from "../plugin-api/opening-parts.ts";
import type { SlotName } from "./slots.ts";
import type { OpeningVariant } from "./theme.ts";

type Hole = { x: number; y: number; width: number; height: number };

/** what is left of a line when pieces are taken out of it: a band which stops at doors, a post which stops at windows */
export function freeBetween(
  from: number,
  to: number,
  taken: readonly (readonly [from: number, to: number])[],
  shortest = 0.03,
): [from: number, to: number][] {
  const free: [number, number][] = [];
  let start = from;
  for (const [low, high] of [...taken].sort(([a], [b]) => a - b)) {
    if (low - start >= shortest) {
      free.push([start, Math.min(low, to)]);
    }
    start = Math.max(start, high);
  }
  if (to - start >= shortest) {
    free.push([start, to]);
  }
  return free.filter(([low, high]) => high - low >= shortest);
}

/** nothing stands in this piece of a wall */
export const isClear = (holes: readonly Hole[], from: [x: number, y: number], to: [x: number, y: number]): boolean =>
  holes.every(
    (hole) =>
      hole.x >= to[0] - GAP ||
      hole.x + hole.width <= from[0] + GAP ||
      hole.y >= to[1] - GAP ||
      hole.y + hole.height <= from[1] + GAP,
  );
const GAP = 0.001;

/** a line along a wall which stops at doors and windows */
export const bandOf = (
  slot: SlotName,
  width: number,
  holes: readonly Hole[],
  [low, high]: readonly [low: number, high: number],
  out: number,
): Shape[] =>
  freeBetween(
    0,
    width,
    holes
      .filter((hole) => hole.y < high - GAP && hole.y + hole.height > low + GAP)
      .map((hole) => [hole.x, hole.x + hole.width] as const),
  ).map(([from, to]) => box(slot, [from, low, 0], [to, high, out]));

export type Panes = {
  /** size of one pane, as near as it gets. Missing = one big pane */
  across?: number;
  up?: number;
  /** width of the frame around everything, when it is thinner than the one of the house */
  slim?: number;
  /** width of what is around the glass of each wing */
  rail?: number;
  sill?: boolean;
};
const WINDOW_OPEN = 70;
const MOST_PANES = { across: 4, up: 6 };

/** the usual casement window with other panes: as many wings, and it opens in the same way */
export function casementOf({ across, up, slim, rail, sill = true }: Panes): OpeningVariant {
  const own = (space: OpeningSpace): OpeningSpace => ({
    ...space,
    frame: { ...space.frame, width: Math.min(space.frame.width, slim ?? Infinity) },
  });
  return {
    build(params: Params, given: OpeningSpace): Shape[] {
      const space = own(given);
      const places = windowPlaces(space);
      return [
        ...windowFrame(space, places),
        ...(sill && params["sill"]
          ? ledge(space.width, places.front, space.thickness, Number(params["sillDepth"]))
          : []),
      ];
    },
    leaves({ sashes }: Params, given: OpeningSpace): Leaf[] {
      const space = own(given);
      const { back, front, left, right, bottom, top } = windowPlaces(space);
      const count = Number(sashes);
      const each = (right - left) / count;
      const panes = (length: number, size: number | undefined, most: number) =>
        size === undefined ? 1 : Math.min(most, Math.max(1, Math.round(length / size)));
      return Array.from({ length: count }, (_, index): Leaf => {
        const [from, to] = [left + index * each, left + (index + 1) * each];
        const onLeft = index % 2 === 0;
        return {
          at: [onLeft ? from : to, 0, front - 0.006],
          axis: "y",
          degrees: onLeft ? -WINDOW_OPEN : WINDOW_OPEN,
          shapes: glazed({
            slot: "frame.primary",
            ...{ from: [from, bottom], to: [to, top], back: back + 0.01, front: front - 0.006 },
            rail: rail ?? space.frame.width * 0.7,
            columns: panes(each, across, MOST_PANES.across),
            rows: panes(top - bottom, up, MOST_PANES.up),
          }),
        };
      });
    },
  };
}

/** open shutters on both sides of windows, where there is space for both. Boards between rails */
export function shuttersOf(slot: SlotName, width: number, holes: readonly Hole[]): Shape[] {
  const [THICK, EDGE, RAIL] = [0.045, 0.02, 0.07];
  return holes
    .filter((hole) => hole.y > 0.3 && hole.width >= 0.6 && hole.width <= 2)
    .flatMap((hole) => {
      const wide = Math.min(0.6, hole.width / 2);
      const [low, high] = [hole.y, hole.y + hole.height];
      const sides = [
        [hole.x - EDGE - wide, hole.x - EDGE],
        [hole.x + hole.width + EDGE, hole.x + hole.width + EDGE + wide],
      ] as const;
      const fits = sides.every(([from, to]) => from >= 0 && to <= width && isClear(holes, [from, low], [to, high]));
      return fits
        ? sides.flatMap(([from, to]) => [
            box(slot, [from, low, 0], [to, high, THICK * 0.6]),
            ...[low, (low + high - RAIL) / 2, high - RAIL].map((y) => box(slot, [from, y, 0], [to, y + RAIL, THICK])),
            box(slot, [from, low, 0], [from + RAIL, high, THICK]),
            box(slot, [to - RAIL, low, 0], [to, high, THICK]),
          ])
        : [];
    });
}

/** half-round tiles along a ridge, each over the end of the last one */
export function ridgeTiles(slot: SlotName, length: number, radius = 0.1): Shape[] {
  const count = Math.max(1, Math.round(length / 0.35));
  const each = length / count;
  const rings = Array.from({ length: count }, (_, index) => [
    { x: index * each, wide: radius },
    { x: (index + 0.9) * each, wide: radius * 1.25 },
  ]).flat();
  const points = [...rings, { x: length, wide: radius }];
  return [
    tube(
      slot,
      points.map(({ x }): Vec3 => [x, -0.03, 0]),
      points.map(({ wide }) => wide),
      { corners: 8 },
    ),
  ];
}
