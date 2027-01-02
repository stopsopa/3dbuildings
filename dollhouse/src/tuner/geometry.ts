/*
 * Numbers behind the widgets of the tuner, pure: places on the round map of the sun and back to
 * values, and how big a screen can be shown. The map is drawn around (0, 0), north is up.
 */
import { snap } from "../core/tolerances.ts";

export type Spot = { x: number; y: number };

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const wrap = (degrees: number) => ((degrees % 360) + 360) % 360;
export const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const rounded = (value: number, step: number) => snap(Math.round(value / step) * step);

/** compass angle to a place on a circle. 0 = up, 90 = right */
export const onCircle = (angleDeg: number, radius: number): Spot => ({
  x: Math.sin(radians(angleDeg)) * radius,
  y: -Math.cos(radians(angleDeg)) * radius,
});
export const angleOf = ({ x, y }: Spot, step = 1): number => wrap(rounded((Math.atan2(x, -y) * 180) / Math.PI, step));

/** the sun: in the middle = straight above, on the edge = at the horizon */
export const sunSpot = (azimuthDeg: number, elevationDeg: number, radius: number): Spot =>
  onCircle(azimuthDeg, radius * (1 - clamp(elevationDeg, 0, 90) / 90));
export const sunOf = (spot: Spot, radius: number): { azimuthDeg: number; elevationDeg: number } => ({
  azimuthDeg: angleOf(spot),
  elevationDeg: Math.round(90 * (1 - clamp(Math.hypot(spot.x, spot.y) / radius, 0, 1))),
});

/** biggest scale, never above 1, at which something this big fits */
export const fitting = (size: { width: number; height: number }, room: typeof size): number =>
  room.width > 0 && room.height > 0 ? Math.min(1, room.width / size.width, room.height / size.height) : 1;
