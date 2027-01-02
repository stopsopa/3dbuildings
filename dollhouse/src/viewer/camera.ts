/*
 * Camera maths of the viewer, pure: where the camera stands for a view, how gestures and keys change the view.
 * A view is stored as angles around the house and a distance relative to its size (1 = the house just fits), so the same
 * numbers frame any house in any container.
 */
import type { Bounds, Vec3 } from "../core/parts.ts";
import type { ResolvedConfig } from "../core/schema/types.ts";

export type View = Omit<ResolvedConfig["view"], "frame" | "fovDeg">;
export type Limits = ResolvedConfig["limits"];
export type Camera = { position: Vec3; target: Vec3; fovDeg: number; aspect: number; near: number; far: number };

export const FOV_DEG = 35;
export type Framing = Pick<ResolvedConfig["responsive"], "fit" | "padding">;
/** the whole house with a small margin */
export const DEFAULT_FRAMING: Framing = { fit: "contain", padding: 0.08 };
/** used when there is nothing to look at yet (empty plot) */
const EMPTY_BOUNDS: Bounds = { min: [-5, 0, -5], max: [5, 3, 5] };
/** dragging across the whole width turns the house by this much */
const DEGREES_PER_WIDTH = 270;
const DEGREES_PER_HEIGHT = 120;
const KEY_TURN_DEG = 10;
const KEY_ZOOM = 1.15;
const WHEEL_ZOOM_PER_PIXEL = 1.0015;

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** start view of a config */
export const viewOf = ({ azimuthDeg, elevationDeg, distance, targetOffset }: ResolvedConfig["view"]): View => ({
  azimuthDeg,
  elevationDeg,
  distance,
  targetOffset,
});

/** home: middle of the picture of the start view, there it stays when the house may not be moved */
export function clampView(view: View, limits: Limits, home: View["targetOffset"] = [0, 0, 0]): View {
  return {
    azimuthDeg: ((view.azimuthDeg % 360) + 360) % 360,
    elevationDeg: clamp(view.elevationDeg, limits.elevationDeg.min, limits.elevationDeg.max),
    distance: clamp(view.distance, limits.zoom.min, limits.zoom.max),
    // the middle of the picture stays within the house: it can be moved, not lost
    targetOffset: limits.pan ? (view.targetOffset.map((value) => clamp(value, -1, 1)) as Vec3) : home,
  };
}

/** towards the sun. Compass angle like the one of the camera */
export function sunDirection(azimuthDeg: number, elevationDeg: number, northDeg: number): Vec3 {
  const [azimuth, elevation] = [radians(azimuthDeg + northDeg), radians(elevationDeg)];
  const flat = Math.cos(elevation);
  return [Math.sin(azimuth) * flat, Math.sin(elevation), -Math.cos(azimuth) * flat];
}

/**
 * The house is framed by the sphere around it: whatever side is seen it stays inside the picture, and the distance does
 * not change while the camera goes round.
 * everything: what else has to be seen although it is not framed (garden), nothing of it is cut off
 */
export function cameraFor(
  view: View,
  bounds: Bounds | null,
  northDeg: number,
  aspect: number,
  { fit, padding }: Framing = DEFAULT_FRAMING,
  everything: Bounds | null = bounds,
  fovDeg = FOV_DEG,
): Camera {
  const { min, max } = bounds ?? EMPTY_BOUNDS;
  const radius = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2;
  const target = ([0, 1, 2] as const).map(
    (axis) => (min[axis] + max[axis]) / 2 + view.targetOffset[axis] * radius,
  ) as Vec3;
  const halfVertical = radians(fovDeg) / 2;
  const halfHorizontal = Math.atan(Math.tan(halfVertical) * aspect);
  // contain: the tighter direction decides, cover: the looser one and edges may be cut
  const pick = fit === "contain" ? Math.min : Math.max;
  const fitting = (radius * (1 + padding)) / Math.sin(pick(halfVertical, halfHorizontal));
  const distance = fitting * view.distance;
  // compass angle on the plan: 0 = north, clockwise. North itself is turned by northDeg from the top of the plan (-z)
  const azimuth = radians(view.azimuthDeg + northDeg);
  const elevation = radians(view.elevationDeg);
  const flat = Math.cos(elevation) * distance;
  const farthest = Math.hypot(
    ...([0, 1, 2] as const).map((axis) =>
      Math.max(
        Math.abs((everything?.min[axis] ?? target[axis]) - target[axis]),
        Math.abs((everything?.max[axis] ?? target[axis]) - target[axis]),
      ),
    ),
  );
  const reach = Math.max(radius * 2, farthest);
  return {
    position: [
      target[0] + Math.sin(azimuth) * flat,
      target[1] + Math.sin(elevation) * distance,
      target[2] - Math.cos(azimuth) * flat,
    ],
    target,
    fovDeg,
    aspect,
    near: Math.max(distance - reach, distance / 100),
    far: distance + reach * 2,
  };
}

/** pointer moved by this many pixels: the side of the house under the finger follows it */
export function dragView(view: View, dx: number, dy: number, size: { width: number; height: number }): View {
  return {
    ...view,
    azimuthDeg: view.azimuthDeg + (dx / size.width) * DEGREES_PER_WIDTH,
    elevationDeg: view.elevationDeg + (dy / size.height) * DEGREES_PER_HEIGHT,
  };
}

/**
 * House moved by this many pixels, as if it was held by the hand: the camera goes the other way, along the picture.
 * camera: the one the picture was drawn with
 */
export function panView(
  view: View,
  dx: number,
  dy: number,
  height: number,
  camera: Camera,
  bounds: Bounds | null,
): View {
  const { min, max } = bounds ?? EMPTY_BOUNDS;
  const radius = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2;
  const away = ([0, 1, 2] as const).map((axis) => camera.position[axis] - camera.target[axis]) as Vec3;
  const distance = Math.hypot(...away);
  const flat = Math.hypot(away[0], away[2]) || 1;
  const [x, z] = [away[0] / flat, away[2] / flat];
  const [rise, out] = [away[1] / distance, flat / distance];
  const right: Vec3 = [z, 0, -x];
  const up: Vec3 = [-x * rise, out, -z * rise];
  const perPixel = (2 * distance * Math.tan(radians(camera.fovDeg) / 2)) / height / radius;
  return {
    ...view,
    targetOffset: view.targetOffset.map(
      (value, axis) => value - (right[axis] as number) * dx * perPixel + (up[axis] as number) * dy * perPixel,
    ) as Vec3,
  };
}

/** arrows with Shift, Cmd or Ctrl, in pixels. null = another key */
export function keyPan(key: string): { dx: number; dy: number } | null {
  const STEP = 40;
  const moves: Record<string, { dx: number; dy: number }> = {
    ArrowLeft: { dx: -STEP, dy: 0 },
    ArrowRight: { dx: STEP, dy: 0 },
    ArrowUp: { dx: 0, dy: -STEP },
    ArrowDown: { dx: 0, dy: STEP },
  };
  return moves[key] ?? null;
}

/** factor above 1 = closer */
export function zoomView(view: View, factor: number): View {
  return { ...view, distance: view.distance / factor };
}

export function wheelZoomFactor(deltaY: number): number {
  return WHEEL_ZOOM_PER_PIXEL ** -deltaY;
}

/** null: the viewer does not use this key, the page gets it */
export function keyView(view: View, key: string, start: View): View | null {
  switch (key) {
    case "ArrowLeft":
      return { ...view, azimuthDeg: view.azimuthDeg - KEY_TURN_DEG };
    case "ArrowRight":
      return { ...view, azimuthDeg: view.azimuthDeg + KEY_TURN_DEG };
    case "ArrowUp":
      return { ...view, elevationDeg: view.elevationDeg + KEY_TURN_DEG };
    case "ArrowDown":
      return { ...view, elevationDeg: view.elevationDeg - KEY_TURN_DEG };
    case "+":
    case "=":
      return zoomView(view, KEY_ZOOM);
    case "-":
      return zoomView(view, 1 / KEY_ZOOM);
    case "Home":
      return start;
    default:
      return null;
  }
}

/** directions of the picture */
export function axesOf({
  position,
  target,
}: Pick<Camera, "position" | "target">): Record<"forward" | "right" | "up", Vec3> {
  const cross = (a: Vec3, b: Vec3): Vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const normalize = (a: Vec3): Vec3 => {
    const length = Math.hypot(...a);
    return [a[0] / length, a[1] / length, a[2] / length];
  };
  const forward = normalize([target[0] - position[0], target[1] - position[1], target[2] - position[2]]);
  const right = normalize(cross(forward, [0, 1, 0]));
  return { forward, right, up: cross(right, forward) };
}

/** metres something standing on this height has to rise, anywhere within the bounds, to be above the picture */
export function riseOutOfView(camera: Camera, { min, max }: Bounds, height: number): number {
  const { forward, up } = axesOf(camera);
  const slope = Math.tan(radians(camera.fovDeg) / 2);
  // upper edge of the picture is a plane through the eye, this points away from what is seen
  const out = up.map((value, axis) => value - (forward[axis] as number) * slope) as Vec3;
  const rises = [min[0], max[0]].flatMap((x) =>
    [min[2], max[2]].map((z) => {
      const offset: Vec3 = [x - camera.position[0], height - camera.position[1], z - camera.position[2]];
      return -(offset[0] * out[0] + offset[1] * out[1] + offset[2] * out[2]) / out[1];
    }),
  );
  return Math.max(3, ...rises) * 1.05;
}

/** the whole picture thrown aside, x and y in heights of it */
export function shakenCamera(camera: Camera, { x, y }: { x: number; y: number }): Camera {
  if (x === 0 && y === 0) {
    return camera;
  }
  const { right, up } = axesOf(camera);
  const away = Math.hypot(...camera.position.map((value, axis) => value - (camera.target[axis] as number)));
  const height = 2 * away * Math.tan(radians(camera.fovDeg) / 2);
  // the scene goes up when the camera goes down
  const moved = (place: Vec3) =>
    place.map((value, axis) => value - ((right[axis] as number) * x + (up[axis] as number) * y) * height) as Vec3;
  return { ...camera, position: moved(camera.position), target: moved(camera.target) };
}

/** point of the scene -> position in the picture, -1..1 on both axes when it is inside. For framing tests and tools */
export function project(camera: Camera, point: Vec3): { x: number; y: number; depth: number } {
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const { position } = camera;
  const { forward, right, up } = axesOf(camera);
  const offset: Vec3 = [point[0] - position[0], point[1] - position[1], point[2] - position[2]];
  const depth = dot(offset, forward);
  const scale = Math.tan(radians(camera.fovDeg) / 2) * depth;
  return { x: dot(offset, right) / (scale * camera.aspect), y: dot(offset, up) / scale, depth };
}
