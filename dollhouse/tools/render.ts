/*
 * Software renderer: pictures of a house without a browser and without a GPU (z-buffer, flat colour per slot, one light).
 * Shows shape, not look: no textures, materials or theme. Same bytes on every machine.
 * Uses the camera maths of the viewer, so framing is what a visitor gets.
 */
import type { SceneDescription } from "../src/core/build.ts";
import type { Vec3 } from "../src/core/parts.ts";
import type { Triangle } from "./mesh.ts";
import { SLOTS } from "../src/theme-api/slots.ts";
import type { Camera, View } from "../src/viewer/camera.ts";
import { cameraFor, project } from "../src/viewer/camera.ts";
import { faceVector, trianglesOf } from "./mesh.ts";
import type { Picture } from "./png.ts";

const BACKGROUND: Vec3 = [238, 241, 244];
const LIGHT: Vec3 = [-0.37, 0.74, 0.56];
const AMBIENT = 0.55;

/** straight down would leave the camera without an "up" */
export const RENDER_VIEWS = {
  top: { azimuthDeg: 180, elevationDeg: 89.9, distance: 1, targetOffset: [0, 0, 0] },
  north: { azimuthDeg: 0, elevationDeg: 5, distance: 1, targetOffset: [0, 0, 0] },
  east: { azimuthDeg: 90, elevationDeg: 5, distance: 1, targetOffset: [0, 0, 0] },
  south: { azimuthDeg: 180, elevationDeg: 5, distance: 1, targetOffset: [0, 0, 0] },
  west: { azimuthDeg: 270, elevationDeg: 5, distance: 1, targetOffset: [0, 0, 0] },
  "corner-south-east": { azimuthDeg: 145, elevationDeg: 30, distance: 1, targetOffset: [0, 0, 0] },
  "corner-north-west": { azimuthDeg: 325, elevationDeg: 30, distance: 1, targetOffset: [0, 0, 0] },
} satisfies Record<string, View>;

function rgbOf(hex: string): Vec3 {
  return [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16)) as Vec3;
}

export function renderScene(scene: SceneDescription, view: View, width = 480, height = 320): Picture {
  const camera = cameraFor(view, scene.bounds, scene.northDeg, width / height, undefined, scene.siteBounds);
  const rgb = new Uint8Array(width * height * 3);
  // 1 / distance: linear on the screen, bigger = nearer
  const nearest = new Float64Array(width * height);
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    rgb.set(BACKGROUND, pixel * 3);
  }

  for (const part of scene.parts) {
    const colours = part.groups.flatMap(({ slot, count, color }) => {
      const own = rgbOf(color ?? SLOTS[slot]);
      // the neighbour is half gone
      const shown = part.ghost ? (own.map((value, at) => (value + (BACKGROUND[at] as number)) / 2) as Vec3) : own;
      return Array<Vec3>(count / 3).fill(shown);
    });
    const visible = trianglesOf(part).flatMap((triangle, index) =>
      inFront(triangle, camera).map((piece) => ({ triangle: piece, index })),
    );
    for (const { triangle, index } of visible) {
      const base = colours[index] as Vec3;
      const face = faceVector(triangle);
      const length = Math.hypot(...face);
      const lit = Math.max(0, (face[0] * LIGHT[0] + face[1] * LIGHT[1] + face[2] * LIGHT[2]) / length);
      const colour = base.map((channel) => Math.round(channel * (AMBIENT + (1 - AMBIENT) * lit)));
      const [a, b, c] = triangle.map((vertex) => {
        const { x, y, depth } = project(camera, vertex);
        return { x: ((x + 1) / 2) * width, y: ((1 - y) / 2) * height, inverse: 1 / depth };
      }) as [Corner, Corner, Corner];
      // y grows downwards on the screen, so a triangle facing the camera has a negative area. Backs are not drawn
      const area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
      if (area >= 0) {
        continue;
      }
      const left = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)));
      const right = Math.min(width - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
      const top = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)));
      const bottom = Math.min(height - 1, Math.ceil(Math.max(a.y, b.y, c.y)));
      for (let y = top; y <= bottom; y += 1) {
        for (let x = left; x <= right; x += 1) {
          const px = x + 0.5;
          const py = y + 0.5;
          const wa = ((b.x - px) * (c.y - py) - (c.x - px) * (b.y - py)) / area;
          const wb = ((c.x - px) * (a.y - py) - (a.x - px) * (c.y - py)) / area;
          const wc = 1 - wa - wb;
          if (wa < 0 || wb < 0 || wc < 0) {
            continue;
          }
          const inverse = wa * a.inverse + wb * b.inverse + wc * c.inverse;
          const pixel = y * width + x;
          if (inverse > (nearest[pixel] as number)) {
            nearest[pixel] = inverse;
            rgb.set(colour, pixel * 3);
          }
        }
      }
    }
  }
  return { width, height, rgb };
}

/** what is behind the eye (garden around the camera) cannot be projected: it is cut off */
function inFront(triangle: Triangle, { position, target, near }: Camera): Triangle[] {
  const away = target.map((value, axis) => value - (position[axis] as number)) as Vec3;
  const length = Math.hypot(...away);
  const depthOf = (corner: Vec3) =>
    corner.reduce(
      (sum, value, axis) => sum + ((value - (position[axis] as number)) * (away[axis] as number)) / length,
      0,
    ) - near;
  const depths = triangle.map(depthOf);
  if (depths.every((depth) => depth >= 0)) {
    return [triangle];
  }
  const rest = triangle.flatMap((corner, at): Vec3[] => {
    const next = triangle[(at + 1) % 3] as Vec3;
    const [here, there] = [depths[at], depths[(at + 1) % 3]] as [number, number];
    const crossing = corner.map((value, axis) => value + ((next[axis] as number) - value) * (here / (here - there)));
    return [...(here >= 0 ? [corner] : []), ...(here * there < 0 ? [crossing as Vec3] : [])];
  });
  return rest.slice(2).map((corner, at): Triangle => [rest[0] as Vec3, rest[at + 1] as Vec3, corner]);
}

type Corner = { x: number; y: number; inverse: number };
