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
