/*
 * Makes the textures of themes by calculation: no downloads, no licences. Each one is a height map and a colour map, from
 * which the three pictures are made: colour, direction of the surface (normal), roughness. They repeat without a seam.
 *
 *   node --env-file .env dollhouse/scripts/textures.ts        writes src/themes/<theme>/textures/*.webp
 */
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

import { createRandom } from "../tools/random-house.ts";

const SIZE = 512;
type Rgb = [number, number, number];
type Surface = { height: number; color: Rgb; roughness: number };
/** u, v from 0 to 1 */
type Painter = (u: number, v: number) => Surface;

/** smooth noise which repeats after "cells" */
function createNoise(seed: number, cells: number): (u: number, v: number) => number {
  const random = createRandom(seed);
  const values = Float64Array.from({ length: cells * cells }, random);
  const at = (x: number, y: number) => values[(y % cells) * cells + (x % cells)] as number;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (u, v) => {
    const [x, y] = [u * cells, v * cells];
    const [x0, y0] = [Math.floor(x), Math.floor(y)];
    const [tx, ty] = [smooth(x - x0), smooth(y - y0)];
    const top = at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx;
    const bottom = at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx;
    return top * (1 - ty) + bottom * ty;
  };
}

const scaled = (color: Rgb, by: number): Rgb => color.map((value) => Math.min(255, Math.max(0, value * by))) as Rgb;

function plaster(): Painter {
  const [coarse, middle, fine] = [createNoise(1, 8), createNoise(2, 48), createNoise(3, 160)];
  return (u, v) => {
    const grain = 0.5 * fine(u, v) + 0.35 * middle(u, v);
    // nearly white: the theme colours it
    return {
      height: grain * 0.35,
      color: scaled([250, 250, 250], 0.93 + 0.05 * coarse(u, v) + 0.03 * grain),
      roughness: 0.9 + 0.1 * grain,
    };
  };
}

/** 8 bricks in a row, 24 rows: with 1.8 m for the picture a brick is 22.5 x 7.5 cm with its joint */
function brick(): Painter {
  const [COLUMNS, ROWS, JOINT] = [8, 24, 0.1];
  const [stain, grain] = [createNoise(4, 16), createNoise(5, 200)];
  const random = createRandom(6);
  const shades = Array.from({ length: COLUMNS * ROWS }, () => 0.82 + random() * 0.3);
  return (u, v) => {
    const row = Math.floor(v * ROWS);
    const x = u * COLUMNS + (row % 2) / 2;
    const column = Math.floor(x) % COLUMNS;
    const [inX, inY] = [x % 1, (v * ROWS) % 1];
    // joint is as thick upright as lying, a brick is three times as long as high
    const edge = Math.min(Math.min(inX, 1 - inX) * 3, Math.min(inY, 1 - inY));
    const rise = Math.min(1, Math.max(0, (edge - JOINT / 2) / 0.06));
    const shade = (shades[row * COLUMNS + column] as number) * (0.9 + 0.12 * stain(u, v) + 0.08 * grain(u, v));
    const [clay, mortar] = [scaled([168, 92, 70], shade), scaled([196, 188, 176], 0.92 + 0.1 * grain(u, v))];
    return {
      height: rise + 0.15 * grain(u, v),
      color: clay.map((value, index) => value * rise + (mortar[index] as number) * (1 - rise)) as Rgb,
      roughness: 0.85 + 0.12 * (1 - rise),
    };
  };
}

/** overlapping rows, the lower edge of each lies on the next one. Up in the picture is up the slope */
function rows(options: {
  columns: number;
  rows: number;
  /** of every other row, sideways */
  shift: number;
  /** from flat (0) to half round (1) */
  round: number;
  color: Rgb;
  spread: number;
  seed: number;
}): Painter {
  const [stain, grain] = [createNoise(options.seed, 12), createNoise(options.seed + 1, 180)];
  const random = createRandom(options.seed + 2);
  const shades = Array.from(
    { length: options.columns * options.rows },
    () => 1 - options.spread / 2 + random() * options.spread,
  );
  return (u, v) => {
    const row = Math.floor(v * options.rows);
    const x = u * options.columns + (row % 2) * options.shift;
    const column = Math.floor(x) % options.columns;
    const [inX, inY] = [x % 1, (v * options.rows) % 1];
    // v grows downwards in the file: the lower edge of a row is its end, and its highest place
    const lift = 0.35 + 0.65 * inY;
    const bow = 1 - options.round + options.round * Math.sin(Math.PI * inX);
    const joint = Math.min(1, Math.min(inX, 1 - inX) / 0.04, (1 - inY) / 0.06);
    const shade = (shades[row * options.columns + column] as number) * (0.88 + 0.14 * stain(u, v) + 0.08 * grain(u, v));
    return {
      height: lift * bow * (0.4 + 0.6 * joint) + 0.05 * grain(u, v),
      color: scaled(options.color, shade * (0.45 + 0.55 * joint) * (0.8 + 0.2 * bow)),
      roughness: 0.75 + 0.15 * grain(u, v) + 0.1 * (1 - joint),
    };
  };
}

/** short blades in all directions, seen from above */
function grass(base: Rgb = [104, 138, 68]): Painter {
  const [patches, blades, fine] = [createNoise(31, 6), createNoise(32, 90), createNoise(33, 220)];
  return (u, v) => {
    const blade = 0.55 * blades(u, v) + 0.45 * fine(u, v);
    const dry = patches(u, v);
    const color: Rgb = [base[0] + 26 * dry, base[1] + 10 * dry, base[2] + 8 * dry];
    return { height: blade, color: scaled(color, 0.66 + 0.6 * blade), roughness: 0.95 };
  };
}

/** stones of 20 x 10 cm with 1.6 m for the picture */
function paving(): Painter {
  const [COLUMNS, ROWS] = [8, 16];
  const [stain, grain] = [createNoise(41, 10), createNoise(42, 200)];
  const random = createRandom(43);
  const shades = Array.from({ length: COLUMNS * ROWS }, () => 0.84 + random() * 0.26);
  return (u, v) => {
    const row = Math.floor(v * ROWS);
    const x = u * COLUMNS + (row % 2) / 2;
    const [inX, inY] = [x % 1, (v * ROWS) % 1];
    const edge = Math.min(Math.min(inX, 1 - inX) * 2, Math.min(inY, 1 - inY));
    const rise = Math.min(1, Math.max(0, (edge - 0.03) / 0.07));
    const shade = (shades[row * COLUMNS + (Math.floor(x) % COLUMNS)] as number) * (0.86 + 0.14 * stain(u, v));
    return {
      height: rise + 0.1 * grain(u, v),
      color: scaled([168, 158, 148], shade * (0.5 + 0.5 * rise) * (0.92 + 0.12 * grain(u, v))),
      roughness: 0.9,
    };
  };
}

/** round stones of different sizes: nearest of many points */
function gravel(): Painter {
  const CELLS = 34;
  const random = createRandom(51);
  const stones = Array.from({ length: CELLS * CELLS }, () => ({
    x: random(),
    y: random(),
    shade: 0.72 + random() * 0.45,
    warm: random(),
  }));
  return (u, v) => {
    const [x, y] = [u * CELLS, v * CELLS];
    let [nearest, second] = [Infinity, Infinity];
    let stone = stones[0] as (typeof stones)[number];
    for (const dx of [-1, 0, 1]) {
      for (const dy of [-1, 0, 1]) {
        const [column, row] = [Math.floor(x) + dx, Math.floor(y) + dy];
        const other = stones[((row + CELLS) % CELLS) * CELLS + ((column + CELLS) % CELLS)] as typeof stone;
        const far = Math.hypot(column + other.x - x, row + other.y - y);
        if (far < nearest) {
          [second, nearest, stone] = [nearest, far, other];
        } else {
          second = Math.min(second, far);
        }
      }
    }
    const rise = Math.min(1, (second - nearest) / 0.35);
    return {
      height: rise * 0.9,
      color: scaled([196, 184 - 8 * stone.warm, 164 - 20 * stone.warm], stone.shade * (0.5 + 0.5 * rise)),
      roughness: 0.95,
    };
  };
}

/** nearly white: the theme colours it. Dark gaps between light leaves */
function leaves(): Painter {
  const [big, middle, small] = [createNoise(61, 14), createNoise(62, 40), createNoise(63, 90)];
  return (u, v) => {
    const leaf = 0.3 * big(u, v) + 0.4 * middle(u, v) + 0.3 * small(u, v);
    const light = Math.min(1, Math.max(0, (leaf - 0.28) / 0.4));
    return { height: light, color: scaled([255, 255, 245], 0.45 + 0.6 * light), roughness: 0.95 };
  };
}

/** nearly white, with grain running up the picture */
function wood(): Painter {
  const [wide, narrow, along] = [createNoise(71, 24), createNoise(72, 128), createNoise(73, 6)];
  return (u, v) => {
    const grain = 0.5 * wide(u, along(u, v) * 0.08) + 0.5 * narrow(u, along(u, v) * 0.05);
    return { height: grain * 0.5, color: scaled([250, 246, 240], 0.76 + 0.26 * grain), roughness: 0.85 };
  };
}

/** bright lines of light on the bottom of a pool, where waves gather it */
function water(): Painter {
  const CELLS = 7;
  const random = createRandom(81);
  const points = Array.from({ length: CELLS * CELLS }, () => ({ x: random(), y: random() }));
  const [bend, calm] = [createNoise(82, 9), createNoise(83, 5)];
  return (u, v) => {
    const [x, y] = [u * CELLS + bend(u, v) * 0.5, v * CELLS + bend(v, u) * 0.5];
    let [nearest, second] = [Infinity, Infinity];
    for (const dx of [-1, 0, 1]) {
      for (const dy of [-1, 0, 1]) {
        const [column, row] = [Math.floor(x) + dx, Math.floor(y) + dy];
        const point = points[((row + CELLS) % CELLS) * CELLS + ((column + CELLS) % CELLS)] as { x: number; y: number };
        const far = Math.hypot(column + point.x - x, row + point.y - y);
        [nearest, second] = far < nearest ? [far, nearest] : [nearest, Math.min(second, far)];
      }
    }
    const line = Math.max(0, 1 - (second - nearest) / 0.22) ** 2;
    const deep = calm(u, v);
    return {
      height: 0.5 * bend(u, v) + 0.2 * line,
      color: [62 + 20 * deep + 120 * line, 168 + 16 * deep + 66 * line, 198 + 14 * deep + 42 * line],
      roughness: 0.25,
    };
  };
}

/** upright boards of oak with a shadow between them, 12 in the picture */
function boards(): Painter {
  const COUNT = 12;
  const [narrow, along, wide] = [createNoise(91, 128), createNoise(92, 6), createNoise(93, 32)];
  const random = createRandom(94);
  const shades = Array.from({ length: COUNT }, () => 0.86 + random() * 0.24);
  return (u, v) => {
    const inX = (u * COUNT) % 1;
    const rise = Math.min(1, Math.max(0, (Math.min(inX, 1 - inX) - 0.02) / 0.03));
    const grain = 0.6 * narrow(u, along(u, v) * 0.06) + 0.4 * wide(u, v);
    const shade = (shades[Math.floor(u * COUNT)] as number) * (0.84 + 0.24 * grain) * (0.35 + 0.65 * rise);
    return { height: rise + 0.1 * grain, color: scaled([206, 164, 116], shade), roughness: 0.7 + 0.2 * grain };
  };
}

/** sheets of metal with a raised seam between them, 4 in the picture, running up the slope. Nearly white: it is coloured */
function seam(): Painter {
  const COUNT = 4;
  const cloud = createNoise(101, 6);
  return (u, v) => {
    const inX = (u * COUNT) % 1;
    const rise = Math.min(1, Math.max(0, 1 - (Math.min(inX, 1 - inX) - 0.012) / 0.016));
    return {
      height: rise,
      color: scaled([250, 250, 250], (0.9 + 0.08 * cloud(u, v)) * (1 - 0.18 * rise)),
      roughness: 0.5 + 0.1 * cloud(u, v),
    };
  };
}

/** cast in panels, with their joints and the round marks of the bolts. Nearly white: it is coloured */
function concrete(): Painter {
  const [cloud, stain, fine] = [createNoise(111, 5), createNoise(112, 22), createNoise(113, 180)];
  return (u, v) => {
    const [inX, inY] = [(u * 2) % 1, (v * 4) % 1];
    // panels are twice as wide as high
    const joint = Math.min(Math.min(inX, 1 - inX) * 2, Math.min(inY, 1 - inY)) < 0.014 ? 1 : 0;
    const bolt = Math.hypot((Math.abs(inX - 0.5) - 0.3) * 2, Math.abs(inY - 0.5) - 0.2) < 0.026 ? 1 : 0;
    const shade = 0.88 + 0.07 * cloud(u, v) + 0.05 * stain(u, v) + 0.02 * fine(u, v);
    return {
      height: 1 - Math.max(joint, bolt) + 0.06 * fine(u, v),
      color: scaled([250, 250, 249], shade * (1 - 0.3 * Math.max(joint, bolt))),
      roughness: 0.85,
    };
  };
}

/** big square slabs, 3 x 3 in the picture. Nearly white: they are coloured */
function slabs(): Painter {
  const COUNT = 3;
  const [cloud, fine] = [createNoise(121, 9), createNoise(122, 200)];
  const random = createRandom(123);
  const shades = Array.from({ length: COUNT * COUNT }, () => 0.93 + random() * 0.07);
  return (u, v) => {
    const [inX, inY] = [(u * COUNT) % 1, (v * COUNT) % 1];
    const rise = Math.min(1, Math.max(0, (Math.min(inX, 1 - inX, inY, 1 - inY) - 0.008) / 0.01));
    const shade =
      (shades[Math.floor(v * COUNT) * COUNT + Math.floor(u * COUNT)] as number) * (0.92 + 0.06 * cloud(u, v));
    return {
      height: rise + 0.05 * fine(u, v),
      color: scaled([250, 249, 246], shade * (0.55 + 0.45 * rise) * (0.97 + 0.03 * fine(u, v))),
      roughness: 0.85,
    };
  };
}

/** plywood with short slots burnt into it by a laser, rows of them shifted. Without slots: only the grain */
function plywood(hasSlots: boolean): Painter {
  const [COLUMNS, ROWS] = [16, 4];
  const [narrow, along, cloud] = [createNoise(151, 90), createNoise(152, 5), createNoise(153, 7)];
  return (u, v) => {
    const column = Math.floor(u * COLUMNS);
    const inX = (u * COLUMNS) % 1;
    const inY = (v * ROWS + (column % 2) / 2) % 1;
    const slot = hasSlots && Math.abs(inX - 0.5) < 0.1 && inY > 0.07 && inY < 0.93 ? 1 : 0;
    const burnt = hasSlots && !slot && Math.abs(inX - 0.5) < 0.17 && inY > 0.04 && inY < 0.96 ? 1 : 0;
    const grain = 0.6 * narrow(u, along(u, v) * 0.1) + 0.4 * cloud(u, v);
    return {
      height: 1 - slot + 0.05 * grain,
      color: scaled([226, 186, 132], (0.86 + 0.2 * grain) * (1 - 0.72 * slot) * (1 - 0.25 * burnt)),
      roughness: 0.85,
    };
  };
}

/** cut sand stone: rows of blocks of different width, each with a rough face */
function blocks(): Painter {
  const [COLUMNS, ROWS] = [5, 10];
  const [stain, rough, fine] = [createNoise(161, 12), createNoise(162, 50), createNoise(163, 180)];
  const random = createRandom(164);
  const shifts = Array.from({ length: ROWS }, () => random());
  const cuts = Array.from({ length: COLUMNS * ROWS }, () => (random() - 0.5) * 0.45);
  const shades = Array.from({ length: COLUMNS * ROWS }, () => 0.84 + random() * 0.26);
  return (u, v) => {
    const row = Math.floor(v * ROWS);
    const x = u * COLUMNS + (shifts[row] as number);
    // the joint at the start of every block is moved a little
    const cut = (column: number) =>
      column + (cuts[row * COLUMNS + (((column % COLUMNS) + COLUMNS) % COLUMNS)] as number);
    let column = Math.floor(x);
    column += x < cut(column) ? -1 : x >= cut(column + 1) ? 1 : 0;
    const inY = (v * ROWS) % 1;
    const edge = Math.min((x - cut(column)) * 2, (cut(column + 1) - x) * 2, inY, 1 - inY);
    const rise = Math.min(1, Math.max(0, (edge - 0.03) / 0.1));
    const shade =
      (shades[row * COLUMNS + (((column % COLUMNS) + COLUMNS) % COLUMNS)] as number) * (0.86 + 0.2 * stain(u, v));
    const grain = 0.6 * rough(u, v) + 0.4 * fine(u, v);
    return {
      height: rise * (0.75 + 0.4 * grain),
      color: scaled([222, 190, 140], shade * (0.68 + 0.32 * rise) * (0.9 + 0.16 * grain)),
      roughness: 0.95,
    };
  };
}

async function write(theme: string, name: string, painter: Painter, depth: number): Promise<void> {
  const surfaces = Array.from({ length: SIZE * SIZE }, (_, index) =>
    painter(((index % SIZE) + 0.5) / SIZE, (Math.floor(index / SIZE) + 0.5) / SIZE),
  );
  const at = (x: number, y: number) =>
    (surfaces[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)] as Surface).height * depth;
  const picture = (pixel: (surface: Surface, x: number, y: number) => Rgb) =>
    Buffer.from(
      surfaces.flatMap((surface, index) => pixel(surface, index % SIZE, Math.floor(index / SIZE)).map(Math.round)),
    );
  const maps = {
    albedo: picture(({ color }) => color),
    // three.js reads roughness from green
    roughness: picture(({ roughness }) => [255, roughness * 255, 0]),
    normal: picture((_surface, x, y) => {
      const [dx, dy] = [at(x - 1, y) - at(x + 1, y), at(x, y + 1) - at(x, y - 1)];
      const length = Math.hypot(dx, dy, 1);
      return [dx, dy, 1].map((value) => (value / length) * 127.5 + 127.5) as Rgb;
    }),
  };
  const directory = fileURLToPath(new URL(`../src/themes/${theme}/textures/`, import.meta.url));
  await mkdir(directory, { recursive: true });
  for (const [map, data] of Object.entries(maps)) {
    const image = sharp(data, { raw: { width: SIZE, height: SIZE, channels: 3 } });
    await image.webp({ quality: map === "albedo" ? 85 : 90 }).toFile(`${directory}${name}.${map}.webp`);
  }
  console.log(`${theme}/${name} written`);
}

await write("generic", "plaster", plaster(), 1.2);
await write("generic", "brick", brick(), 2.5);
await write(
  "generic",
  "tiles",
  rows({ columns: 10, rows: 8, shift: 0, round: 0.75, color: [176, 92, 66], spread: 0.22, seed: 11 }),
  3,
);
await write(
  "generic",
  "slate",
  rows({ columns: 8, rows: 10, shift: 0.5, round: 0, color: [98, 107, 116], spread: 0.3, seed: 21 }),
  1.6,
);
await write("generic", "grass", grass(), 2.2);
await write("generic", "paving", paving(), 2.2);
await write("generic", "gravel", gravel(), 2.5);
await write("generic", "leaves", leaves(), 3);
await write("generic", "wood", wood(), 1);
await write("generic", "water", water(), 2);

const COTTAGE = "english-cottage";
await write(COTTAGE, "render", plaster(), 3);
await write(COTTAGE, "brick", brick(), 3.5);
// small tiles made by hand: no two have the same colour
await write(
  COTTAGE,
  "tiles",
  rows({ columns: 14, rows: 14, shift: 0.5, round: 0.2, color: [190, 98, 58], spread: 0.55, seed: 131 }),
  4,
);
await write(
  COTTAGE,
  "shingles",
  rows({ columns: 12, rows: 12, shift: 0.5, round: 0.1, color: [142, 116, 88], spread: 0.5, seed: 141 }),
  3.5,
);
await write(COTTAGE, "grass", grass(), 2.6);
await write(COTTAGE, "cobbles", paving(), 3.5);
await write(COTTAGE, "gravel", gravel(), 2.5);
await write(COTTAGE, "leaves", leaves(), 3.5);
await write(COTTAGE, "wood", wood(), 2);
await write(COTTAGE, "water", water(), 2);

const MODERN = "modern-minimalist";
await write(MODERN, "boards", boards(), 2);
await write(MODERN, "seam", seam(), 2.5);
await write(MODERN, "concrete", concrete(), 1);
await write(MODERN, "slabs", slabs(), 1);
await write(MODERN, "grass", grass([146, 160, 120]), 1.2);
await write(MODERN, "gravel", gravel(), 1.5);
await write(MODERN, "wood", wood(), 0.6);
await write(MODERN, "water", water(), 1);

const SCANDINAVIAN = "scandinavian";
await write(SCANDINAVIAN, "slots", plywood(true), 2.5);
await write(SCANDINAVIAN, "plywood", plywood(false), 0.6);

const MEDITERRANEAN = "mediterranean";
await write(MEDITERRANEAN, "blocks", blocks(), 3.5);
await write(MEDITERRANEAN, "render", plaster(), 3);
await write(
  MEDITERRANEAN,
  "barrel",
  rows({ columns: 12, rows: 7, shift: 0, round: 1, color: [204, 112, 70], spread: 0.35, seed: 171 }),
  6,
);
await write(MEDITERRANEAN, "slabs", slabs(), 1.6);
await write(MEDITERRANEAN, "grass", grass([138, 142, 78]), 2.4);
await write(MEDITERRANEAN, "gravel", gravel(), 2.5);
await write(MEDITERRANEAN, "leaves", leaves(), 3);
await write(MEDITERRANEAN, "wood", wood(), 1.5);
await write(MEDITERRANEAN, "water", water(), 2);

const INDUSTRIAL = "industrial";
await write(INDUSTRIAL, "brick", brick(), 4);
await write(INDUSTRIAL, "seam", seam(), 2.5);
await write(INDUSTRIAL, "concrete", concrete(), 1.4);
await write(INDUSTRIAL, "boards", boards(), 2);
await write(INDUSTRIAL, "grass", grass([92, 112, 66]), 2.2);
await write(INDUSTRIAL, "paving", paving(), 2.5);
await write(INDUSTRIAL, "gravel", gravel(), 2.5);
await write(INDUSTRIAL, "leaves", leaves(), 3);
await write(INDUSTRIAL, "wood", wood(), 1.5);
await write(INDUSTRIAL, "water", water(), 2);

const TRADITIONAL = "traditional-classic";
await write(TRADITIONAL, "brick", brick(), 2);
await write(TRADITIONAL, "render", plaster(), 1);
await write(
  TRADITIONAL,
  "slate",
  rows({ columns: 9, rows: 12, shift: 0.5, round: 0, color: [92, 102, 116], spread: 0.22, seed: 181 }),
  1.6,
);
await write(TRADITIONAL, "slabs", slabs(), 1.2);
await write(TRADITIONAL, "grass", grass([88, 136, 62]), 1.6);
await write(TRADITIONAL, "gravel", gravel(), 2);
await write(TRADITIONAL, "leaves", leaves(), 2.5);
await write(TRADITIONAL, "wood", wood(), 0.8);
await write(TRADITIONAL, "water", water(), 2);
