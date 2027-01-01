/*
 * "Roof over rooms": outline of a floor -> roofs which cover it. Done once when asked for, afterwards the roofs live on
 * their own.
 *
 * 1. rooms are laid on an uneven grid made of their own corners. A cell counts when there is a room, no higher floor
 *    and no roof yet
 * 2. the widest rectangle gets the main roof, what is left gets wings, again the widest first
 * 3. a wing goes on into the roof it touches, up to the middle of it, so the two meet in valleys
 * 4. a wing leaning against a higher floor gets a roof with one slope
 * Terraces and balconies stay open.
 * Rooms at odd angles cannot be cut into rectangles: they get a flat roof.
 */
import { grow } from "../geometry/convex.ts";
import { directionOf, distance, dot, isInside, rightOf } from "../geometry/plane.ts";
import { joinOutlines } from "../geometry/regions.ts";
import type { Design, Level, Point, Roof, Room } from "../schema/types.ts";
import { MIN_AREA, MIN_PIER, parallel, perpendicular, SAME_POINT } from "../tolerances.ts";

export type WantedRoof = {
  type: Exclude<Roof["type"], "custom">;
  corners: Point[];
  ridge?: "long" | "short";
  /** number of the edge it rises to */
  highEdge?: number;
  pitchDeg?: number;
};

const LEAN_TO_PITCH = 15;
/** rectangle in cells of the grid, ends not included */
type Cells = { left: number; right: number; top: number; bottom: number };
type Placed = Cells & { span: { x: number; z: number } };

function unique(values: number[]): number[] {
  return values
    .sort((a, b) => a - b)
    .filter((value, index, all) => index === 0 || value - (all[index - 1] as number) > SAME_POINT);
}

export function roofsOverRooms(design: Design, level: Level, pitchDeg: number): WantedRoof[] {
  const all = design.rooms.filter((room) => room.level === level.id);
  /** terrace, balcony, carport: nothing, or only a low wall, between it and the outside */
  const isOpen = ({ footprint, walls }: Room): boolean =>
    footprint.some((from, index) => {
      if ((walls[from.id]?.kind ?? "full") === "full") {
        return false;
      }
      const to = footprint[(index + 1) % footprint.length] as Point;
      const out = rightOf(directionOf(from, to));
      const beside = { x: (from.x + to.x) / 2 + out.x * MIN_PIER, z: (from.z + to.z) / 2 + out.z * MIN_PIER };
      return !all.some((room) => isInside(beside, room.footprint));
    });
  const rooms = all.filter((room) => !isOpen(room));
  const higher = new Set(design.levels.filter(({ elevation }) => elevation > level.elevation).map(({ id }) => id));
  const above = design.rooms.filter((room) => higher.has(room.level)).map(({ footprint }) => footprint);
  const roofed = design.roofs
    .filter(({ coversLevel }) => coversLevel === level.id)
    .flatMap(({ footprint, customPlanes }) => [footprint, ...customPlanes.map(({ outline }) => outline)])
    .filter(({ length }) => length > 2);
  const half = design.walls.exteriorThickness / 2;
  const edges = rooms.flatMap(({ footprint }) =>
    footprint.map((from, index) => ({ from, to: footprint[(index + 1) % footprint.length] as Point })),
  );
  const longest = edges.reduce<(typeof edges)[number] | null>(
    (best, edge) => (!best || distance(edge.from, edge.to) > distance(best.from, best.to) + SAME_POINT ? edge : best),
    null,
  );
  if (!longest) {
    return [];
  }
  const axis = directionOf(longest.from, longest.to);
  // the same directions for all four ways an edge can run
  const along = Math.abs(axis.x) >= Math.abs(axis.z) ? axis : rightOf(axis);
  const [x, z] = [along.x < 0 ? { x: -along.x, z: -along.z } : along, { x: 0, z: 0 }];
  Object.assign(z, rightOf(x));
  const straight = edges.every(({ from, to }) => {
    const direction = directionOf(from, to);
    return parallel(direction, x) || perpendicular(direction, x);
  });
  if (!straight) {
    const free = rooms.filter(
      ({ footprint }) => ![...above, ...roofed].some((outline) => isInside(centerOf(footprint), outline)),
    );
    return joinOutlines(free.map(({ footprint }) => grow(footprint, () => half) ?? footprint)).map(
      ([corners = []]) => ({
        type: "flat",
        corners,
      }),
    );
  }

  const points = [...rooms.map(({ footprint }) => footprint), ...above, ...roofed].flat();
  const xs = unique(points.map((point) => dot(point, x)));
  const zs = unique(points.map((point) => dot(point, z)));
  const at = (u: number, w: number): Point => ({ x: x.x * u + z.x * w, z: x.z * u + z.z * w });
  const [columns, rows] = [xs.length - 1, zs.length - 1];
  const state = Array.from({ length: columns }, (_, column) =>
    Array.from({ length: rows }, (_, row): "free" | "higher" | "nothing" => {
      const middle = at(
        ((xs[column] as number) + (xs[column + 1] as number)) / 2,
        ((zs[row] as number) + (zs[row + 1] as number)) / 2,
      );
      if (above.some((outline) => isInside(middle, outline))) {
        return "higher";
      }
      const counts =
        rooms.some(({ footprint }) => isInside(middle, footprint)) &&
        !roofed.some((outline) => isInside(middle, outline));
      return counts ? "free" : "nothing";
    }),
  );
  const width = ({ left, right }: Cells) => (xs[right] as number) - (xs[left] as number);
  const depth = ({ top, bottom }: Cells) => (zs[bottom] as number) - (zs[top] as number);

  /** the widest rectangle of free cells: the widest roof is the highest, others run into it */
  function widest(): Cells | null {
    let best: Cells | null = null;
    const better = (next: Cells) => {
      const [a, b] = [next, best ?? next].map((cells) => [
        Math.min(width(cells), depth(cells)),
        width(cells) * depth(cells),
      ]) as [[number, number], [number, number]];
      return !best || a[0] > b[0] + SAME_POINT || (a[0] > b[0] - SAME_POINT && a[1] > b[1] + SAME_POINT);
    };
    for (let left = 0; left < columns; left += 1) {
      for (let top = 0; top < rows; top += 1) {
        let end = rows;
        for (let right = left + 1; right <= columns; right += 1) {
          let bottom = top;
          while (bottom < end && state[right - 1]?.[bottom] === "free") {
            bottom += 1;
          }
          end = bottom;
          if (end === top) {
            break;
          }
          const next = { left, right, top, bottom: end };
          if (better(next)) {
            best = next;
          }
        }
      }
    }
    return best;
  }

  const placed: Placed[] = [];
  const wanted: WantedRoof[] = [];
  const slope = Math.tan((pitchDeg * Math.PI) / 180);
  for (let cells = widest(); cells; cells = widest()) {
    const { left, right, top, bottom } = cells;
    for (let column = left; column < right; column += 1) {
      (state[column] as string[]).fill("nothing", top, bottom);
    }
    const own = { x: width(cells), z: depth(cells) };
    if (own.x * own.z < MIN_AREA) {
      continue;
    }
    // sides in the order of the edges: left, bottom, right, top
    const beside = [
      {
        dx: -1,
        dz: 0,
        line: left - 1,
        inside: left > 0,
        whole: (other: Cells) => other.right === left && other.top <= top && other.bottom >= bottom,
      },
      {
        dx: 0,
        dz: 1,
        line: bottom,
        inside: bottom < rows,
        whole: (other: Cells) => other.top === bottom && other.left <= left && other.right >= right,
      },
      {
        dx: 1,
        dz: 0,
        line: right,
        inside: right < columns,
        whole: (other: Cells) => other.left === right && other.top <= top && other.bottom >= bottom,
      },
      {
        dx: 0,
        dz: -1,
        line: top - 1,
        inside: top > 0,
        whole: (other: Cells) => other.bottom === top && other.left <= left && other.right >= right,
      },
    ].map(({ dx, line, inside, whole }) => {
      const against =
        inside &&
        (dx !== 0
          ? (state[line] as string[]).slice(top, bottom).every((cell) => cell === "higher")
          : state.slice(left, right).every((column) => column[line] === "higher"));
      return { against, touches: placed.find(whole), across: dx !== 0 ? ("x" as const) : ("z" as const) };
    });
    const joined = beside.filter(({ touches }) => touches);
    const leaning = beside.filter(({ against }) => against);
    const first = joined[0];
    const ends = [xs[left], zs[bottom], xs[right], zs[top]] as [number, number, number, number];
    const isMono = joined.length === 0 && leaning.length === 1;
    const reached = ends.map((end, side) => {
      const { touches, across, against } = beside[side] as (typeof beside)[number];
      const outwards = side === 0 || side === 3 ? -1 : 1;
      if (touches && first && across === first.across) {
        return end + (outwards * touches.span[across]) / 2;
      }
      return against && isMono ? end : end + outwards * half;
    }) as [number, number, number, number];
    const size = { x: reached[2] - reached[0], z: reached[1] - reached[3] };
    const corners = [
      at(reached[0], reached[3]),
      at(reached[0], reached[1]),
      at(reached[2], reached[1]),
      at(reached[2], reached[3]),
    ];
    if (isMono) {
      wanted.push({
        type: "mono",
        corners,
        highEdge: beside.findIndex(({ against }) => against),
        pitchDeg: LEAN_TO_PITCH,
      });
    } else {
      const runs = first?.across ?? (size.z >= size.x ? "z" : "x");
      const isLong = runs === "z" ? size.z >= size.x : size.x > size.z;
      // wider than what it runs into: flatter, otherwise it would stick out above
      const [span, limit] = [runs === "z" ? size.x : size.z, first?.touches?.span[first.across] ?? Infinity];
      const flatter = span > limit + SAME_POINT ? (Math.atan((limit * slope) / span) * 180) / Math.PI : pitchDeg;
      wanted.push({ type: "gable", corners, ridge: isLong ? "long" : "short", pitchDeg: flatter });
    }
    placed.push({ ...cells, span: own });
  }
  return wanted;
}

function centerOf(points: readonly Point[]): Point {
  return {
    x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
    z: points.reduce((sum, point) => sum + point.z, 0) / points.length,
  };
}
