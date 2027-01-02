/*
 * Patterns of walls and floors, each a formula: place on the picture -> how much of the second colour is there and how
 * light it is. All repeat without a seam in both directions. A new pattern is one entry here, its name in names.ts, its
 * label in the editor (finishes.ts).
 *
 * u and v go from 0 to 1 over the picture, x and y are its points.
 */
import type { FloorType, WallPattern } from "./names.ts";

/** share: how much of the second colour is there. light: 1 = as it is */
type Painter = (u: number, v: number, x: number, y: number) => { share: number; light?: number };
export type PatternName = WallPattern | Exclude<FloorType, "plain">;
type Pattern = {
  /** metres one picture covers at scale 1 */
  metres: number;
  /** points of the picture along one side, for fine ones */
  size: 128 | 256;
  /** the second colour is seen */
  second: boolean;
  paint: Painter;
};

const { abs, atan2, cos, floor, hypot, max, min, PI, sin } = Math;
const part = (value: number): number => value - floor(value);
const wrap = (value: number, count: number): number => ((value % count) + count) % count;

/** from 0 to 1, always the same for the same place, repeats after 256 */
function grain(x: number, y: number, seed = 0): number {
  return part(sin((x % 256) * 127.1 + (y % 256) * 311.7 + seed * 74.7) * 43758.5453);
}

/** soft clouds from 0 to 1, cells along one side double with each layer */
function clouds(u: number, v: number, cells: number, layers = 3, seed = 20): number {
  let [sum, weight, total] = [0, 1, 0];
  for (let layer = 0; layer < layers; layer += 1) {
    const count = cells * 2 ** layer;
    const [x, y] = [u * count, v * count];
    const [left, top] = [floor(x), floor(y)];
    const ease = (value: number) => value * value * (3 - 2 * value);
    const [tx, ty] = [ease(x - left), ease(y - top)];
    const at = (dx: number, dy: number) => grain(wrap(left + dx, count), wrap(top + dy, count), seed + layer);
    const upper = at(0, 0) + (at(1, 0) - at(0, 0)) * tx;
    const lower = at(0, 1) + (at(1, 1) - at(0, 1)) * tx;
    sum += (upper + (lower - upper) * ty) * weight;
    total += weight;
    weight /= 2;
  }
  return sum / total;
}

/** nearest of points scattered one in each cell. edge: 0 on the line between two of them */
function stones(u: number, v: number, cells: number, seed: number): { id: number; near: number; edge: number } {
  const [x, y] = [u * cells, v * cells];
  let [near, next, id] = [9, 9, 0];
  for (let row = floor(y) - 1; row <= floor(y) + 1; row += 1) {
    for (let column = floor(x) - 1; column <= floor(x) + 1; column += 1) {
      const [cx, cy] = [wrap(column, cells), wrap(row, cells)];
      const far = hypot(column + 0.15 + 0.7 * grain(cx, cy, seed) - x, row + 0.15 + 0.7 * grain(cx, cy, seed + 1) - y);
      if (far < near) {
        [near, next, id] = [far, near, cy * cells + cx];
      } else {
        next = min(next, far);
      }
    }
  }
  return { id, near, edge: next - near };
}

/** one piece of wood: across and along from 0 to 1, wide: its width compared to its length */
function wood(across: number, along: number, wide: number, id: number): number {
  const line = across < 0.05 || along < 0.05 * wide;
  const streak = grain(floor(across * 9), id, 4) * 0.6 + grain(floor(across * 9), id * 7 + floor(along * 5), 5) * 0.4;
  return line ? 0.68 : 0.86 + 0.14 * grain(id, 3, 3) - 0.06 * streak;
}

/** distance to the nearest line between cells, along u and v. Rows are shifted by half */
const bricks = (u: number, v: number, columns: number, rows: number) => {
  const row = floor(v * rows);
  const x = u * columns + (row % 2) / 2;
  return { inX: part(x), inY: part(v * rows), id: row * columns + (floor(x) % columns) };
};

/** place in a cell from -0.5 to 0.5. Every second row is shifted by half */
const scattered = (u: number, v: number, count: number) => {
  const row = floor(v * count);
  const x = u * count + (row % 2) / 2;
  return { x: part(x) - 0.5, y: part(v * count) - 0.5, odd: (row + floor(x)) % 2 === 1 };
};

const petal = (u: number, v: number, cu: number, cv: number, size: number): number => {
  // nearest copy of the flower, so it goes on over the edge
  const near = (value: number, middle: number) => ((value - middle + 1.5) % 1) - 0.5;
  const [dx, dy] = [near(u, cu), near(v, cv)];
  const far = hypot(dx, dy) / size;
  const leaf = 0.62 + 0.38 * cos(5 * atan2(dy, dx));
  return far < 0.22 ? 0.35 : far < leaf ? 1 : 0;
};

/** bands of a tartan from 0 to 1 */
const band = (value: number): number => {
  const at = part(value * 2);
  return at < 0.4 ? 0.5 : abs(at - 0.7) < 0.03 ? 0.9 : 0;
};
const plaid: Painter = (u, v, x, y) => ({
  share: (band(u) + band(v)) / 2 + 0.08 * ((x + y) % 2),
});

const brick: Painter = (u, v, x, y) => {
  const { inX, inY, id } = bricks(u, v, 4, 12);
  return inX < 0.045 || inY < 0.14
    ? { share: 1, light: 0.95 }
    : { share: 0, light: 0.82 + 0.18 * grain(id, 1, 7) - 0.06 * grain(x, y, 8) };
};

const marble: Painter = (u, v) => {
  const cloud = clouds(u, v, 3, 4);
  const vein = (turns: number, width: number) => max(0, 1 - abs(sin(PI * (turns + 2.6 * cloud))) / width);
  return {
    share: min(1, 0.75 * vein(u + 2 * v, 0.12) + 0.35 * vein(2 * u - v + 0.4, 0.07) + 0.25 * max(0, cloud - 0.5)),
    light: 1,
  };
};

const terrazzo: Painter = (u, v) => {
  const { id, near, edge } = stones(u, v, 14, 9);
  const chip = near < 0.2 + 0.25 * grain(id, 2, 11) && edge > 0.08;
  const sort = grain(id, 5, 12);
  return chip ? (sort < 0.55 ? { share: 1 } : { share: 0.3, light: sort < 0.8 ? 0.7 : 1.1 }) : { share: 0 };
};

const concrete: Painter = (u, v, x, y) => ({
  share: 0,
  light: 0.84 + 0.2 * clouds(u, v, 3, 4, 30) - (grain(x, y, 13) > 0.985 ? 0.12 : 0) - 0.02 * grain(x, y, 14),
});

export const PATTERNS: Record<PatternName, Pattern> = {
  // both
  plaid: { metres: 0.5, size: 128, second: true, paint: plaid },
  brick: { metres: 1, size: 256, second: true, paint: brick },
  marble: { metres: 1.6, size: 256, second: true, paint: marble },
  terrazzo: { metres: 0.6, size: 256, second: true, paint: terrazzo },
  concrete: { metres: 2, size: 256, second: false, paint: concrete },

  // walls
  stripes: {
    metres: 0.4,
    size: 128,
    second: true,
    paint: (u) => ({ share: part(u * 2) < 0.5 ? 1 : 0 }),
  },
  pinstripe: {
    metres: 0.4,
    size: 128,
    second: true,
    paint: (u) => ({ share: part(u * 8) < 0.13 ? 1 : 0 }),
  },
  dots: {
    metres: 0.3,
    size: 128,
    second: true,
    paint(u, v) {
      const { x, y } = scattered(u, v, 4);
      return { share: hypot(x, y) < 0.2 ? 1 : 0 };
    },
  },
  floral: {
    metres: 0.6,
    size: 128,
    second: true,
    paint: (u, v) => ({
      share: max(
        petal(u, v, 0.25, 0.25, 0.14),
        petal(u, v, 0.75, 0.75, 0.14),
        petal(u, v, 0.75, 0.22, 0.07),
        petal(u, v, 0.25, 0.72, 0.07),
      ),
    }),
  },
  leaves: {
    metres: 0.5,
    size: 256,
    second: true,
    paint(u, v) {
      const { x, y, odd } = scattered(u, v, 4);
      const [along, across] = odd ? [x + y, x - y] : [x - y, x + y];
      const half = 0.24 * (1 - (along / 0.62) ** 2);
      return { share: abs(across) > half ? 0 : abs(across) < 0.025 ? 0.45 : 1 };
    },
  },
  geometric: {
    metres: 0.4,
    size: 128,
    second: true,
    paint(u, v) {
      const [a, b] = [part(u * 2 + v * 2), part(u * 2 - v * 2)];
      return { share: min(a, 1 - a, b, 1 - b) < 0.07 ? 1 : 0 };
    },
  },
  triangles: {
    metres: 0.5,
    size: 128,
    second: true,
    paint(u, v) {
      const { x, y } = scattered(u, v, 4);
      return { share: abs(x) < (0.5 - y) / 2 ? 1 : 0 };
    },
  },
  zigzag: {
    metres: 0.4,
    size: 128,
    second: true,
    paint: (u, v) => ({ share: part(v * 4 + abs(part(u * 4) - 0.5) * 2) < 0.5 ? 1 : 0 }),
  },
  gingham: {
    metres: 0.25,
    size: 128,
    second: true,
    paint: (u, v) => ({ share: ((floor(u * 4) % 2) + (floor(v * 4) % 2)) / 2 }),
  },
  scales: {
    metres: 0.5,
    size: 256,
    second: true,
    paint(u, v) {
      // the disc above lies over the one under it, heights in widths of a scale
      const [x, y] = [u * 4, v * 4];
      for (let row = floor(y * 2) + 1; ; row -= 1) {
        const far = hypot(part(x + wrap(row, 2) / 2) - 0.5, y - row / 2);
        if (far <= 0.5) {
          return { share: far > 0.43 ? 1 : far > 0.24 && far < 0.28 ? 0.5 : 0 };
        }
      }
    },
  },
  stars: {
    metres: 0.5,
    size: 256,
    second: true,
    paint(u, v) {
      const { x, y } = scattered(u, v, 4);
      const [outer, inner, step] = [0.3, 0.13, PI / 5];
      const angle = abs(wrap(atan2(x, y) + step, 2 * step) - step);
      const edge = (outer * inner * sin(step)) / (outer * sin(angle) + inner * sin(step - angle));
      return { share: hypot(x, y) < edge ? 1 : 0 };
    },
  },
  hearts: {
    metres: 0.5,
    size: 256,
    second: true,
    paint(u, v) {
      const place = scattered(u, v, 4);
      const [x, y] = [place.x * 4.6, place.y * 4.6 + 0.1];
      return { share: (x * x + y * y - 1) ** 3 - x * x * y ** 3 < 0 ? 1 : 0 };
    },
  },
  linen: {
    metres: 0.25,
    size: 128,
    second: true,
    paint: (_u, _v, x, y) => ({ share: 0.5 * grain(x, 0, 1) + 0.5 * grain(0, y, 2) }),
  },
  panels: {
    metres: 0.9,
    size: 256,
    second: false,
    paint(u) {
      const at = part(u * 6);
      return { share: 0, light: at < 0.05 ? 0.7 : at < 0.09 ? 0.86 : at > 0.96 ? 1.04 : 0.97 };
    },
  },
  metro: {
    metres: 0.8,
    size: 256,
    second: false,
    paint(u, v) {
      const { inX, inY, id } = bricks(u, v, 4, 8);
      // edges are cut: light from above
      const light = inX < 0.02 || inY < 0.04 ? 0.78 : inY < 0.14 || inX < 0.07 ? 0.9 : inY > 0.9 ? 1.03 : 0.97;
      return { share: 0, light: light + 0.02 * grain(id, 0, 15) };
    },
  },

  // floors
  boards: {
    metres: 1.2,
    size: 128,
    second: false,
    paint(u, v, x, y) {
      // along v, four in a row, joints of each at another place
      const board = floor(u * 4);
      const inBoard = (u * 4) % 1;
      const joint = (v + [0.1, 0.6, 0.35, 0.85][board % 4]!) % 1;
      const line = inBoard < 0.05 || joint < 0.012;
      return {
        share: 0,
        light: line ? 0.72 : 0.94 + 0.1 * grain(board, floor(joint), 3) - 0.05 * grain(x, floor(y / 16), 4),
      };
    },
  },
  planks: {
    metres: 2,
    size: 256,
    second: false,
    paint(u, v) {
      const board = floor(u * 8);
      const along = v + grain(board, 9, 16);
      return { share: 0, light: wood(part(u * 8), part(along), 0.125, board * 2) };
    },
  },
  parquet: {
    metres: 1,
    size: 256,
    second: false,
    paint(u, v) {
      const [column, row] = [floor(u * 4), floor(v * 4)];
      const [a, b] = (column + row) % 2 === 0 ? [part(u * 4), part(v * 4)] : [part(v * 4), part(u * 4)];
      return { share: 0, light: wood(part(a * 4), b, 0.25, row * 16 + column * 4 + floor(a * 4)) };
    },
  },
  herringbone: {
    metres: 0.9,
    size: 256,
    second: false,
    paint(u, v) {
      const LONG = 4;
      const [x, y] = [u * LONG * 2, v * LONG * 2];
      const [column, row] = [floor(x), floor(y)];
      const step = wrap(column - row, LONG * 2);
      const light =
        step < LONG
          ? wood(part(y), (step + part(x)) / LONG, 1 / LONG, wrap(column - step, LONG * 2) * 8 + row)
          : wood(
              part(x),
              (LONG * 2 - 1 - step + part(y)) / LONG,
              1 / LONG,
              64 + wrap(row - (LONG * 2 - 1 - step), LONG * 2) * 8 + column,
            );
      return { share: 0, light };
    },
  },
  chevron: {
    metres: 1,
    size: 256,
    second: false,
    paint(u, v) {
      const column = floor(u * 2);
      const along = part(u * 2);
      const at = v * 8 + (column === 0 ? along : 1 - along) * 3;
      return { share: 0, light: wood(part(at), along, 0.25, column * 8 + (floor(at) % 8)) };
    },
  },
  cork: {
    metres: 0.6,
    size: 128,
    second: false,
    paint: (u, v, x, y) => ({
      share: 0,
      light: 0.84 + 0.16 * clouds(u, v, 16, 2, 40) - (grain(floor(x / 2), floor(y / 2), 17) > 0.9 ? 0.16 : 0),
    }),
  },
  tiles: {
    metres: 0.8,
    size: 128,
    second: false,
    paint(u, v) {
      const line = min((u * 2) % 1, (v * 2) % 1) < 0.035;
      return { share: 0, light: line ? 0.82 : 0.98 + 0.03 * grain(floor(u * 2), floor(v * 2), 5) };
    },
  },
  checkerboard: {
    metres: 0.8,
    size: 128,
    second: true,
    paint(u, v) {
      const line = min(part(u * 2), part(v * 2)) < 0.02;
      return { share: (floor(u * 2) + floor(v * 2)) % 2, light: line ? 0.85 : 1 };
    },
  },
  hexagons: {
    metres: 1,
    size: 256,
    second: true,
    paint(u, v) {
      // 7 in a row and 8 rows: nearly regular, and it repeats
      const LOW = Math.sqrt(3) / 2;
      const [x, y] = [u * 7, v * 8];
      let [near, next, id] = [9, 9, 0];
      for (let row = floor(y) - 1; row <= floor(y) + 1; row += 1) {
        const shift = wrap(row, 2) / 2;
        for (let column = floor(x) - 1; column <= floor(x) + 1; column += 1) {
          const far = hypot(column + shift - x + 0.5, (row + 0.5 - y) * LOW);
          if (far < near) {
            [near, next, id] = [far, near, wrap(row, 8) * 7 + wrap(column, 7)];
          } else {
            next = min(next, far);
          }
        }
      }
      return { share: grain(id, 6, 18) < 0.28 ? 1 : 0, light: next - near < 0.07 ? 0.8 : 1 };
    },
  },
  mosaic: {
    metres: 0.5,
    size: 256,
    second: true,
    paint(u, v) {
      const [x, y] = [part(u * 12), part(v * 12)];
      const line = min(x, y) < 0.12;
      const tone = grain(floor(u * 12), floor(v * 12), 19);
      return line ? { share: 0, light: 0.84 } : { share: tone < 0.3 ? 1 : tone < 0.6 ? 0.5 : 0, light: 1 };
    },
  },
  slate: {
    metres: 1.6,
    size: 256,
    second: true,
    paint(u, v) {
      const { id, edge } = stones(u, v, 4, 21);
      return edge < 0.07
        ? { share: 1, light: 0.95 }
        : { share: 0, light: 0.8 + 0.16 * grain(id, 4, 22) + 0.08 * clouds(u, v, 8, 3, 50) };
    },
  },
  carpet: {
    metres: 0.3,
    size: 128,
    second: false,
    paint: (_u, _v, x, y) => ({ share: 0, light: 0.9 + 0.14 * grain(x, y, 6) }),
  },
  sisal: {
    metres: 0.25,
    size: 128,
    second: true,
    paint(u, v) {
      const [x, y] = [u * 16, v * 16];
      const over = (floor(x) + floor(y)) % 2 === 0;
      return { share: over ? 0 : 0.6, light: 0.78 + 0.22 * sin(PI * part(over ? y : x)) };
    },
  },
};
