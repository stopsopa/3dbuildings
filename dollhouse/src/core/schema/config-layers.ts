/*
 * Config layers: every value of config.json may come from several places, later wins, merged per field.
 * Order: built-in defaults -> settings.defaults -> project config.json -> mount-time overrides.
 * Settings for narrow containers come between the last two, see breakpoints.ts. The layer of a theme joins with stage 9.
 */
import type { Config, ConfigLayer, ResolvedConfig } from "./types.ts";

export const DEFAULT_CONFIG: ResolvedConfig = {
  view: { azimuthDeg: 145, elevationDeg: 25, distance: 1, targetOffset: [0, 0, 0], frame: "house", fovDeg: 35 },
  responsive: { fit: "contain", padding: 0.08, breakpoints: [] },
  quality: { tier: "auto", maxPixelRatio: 2, adaptive: true },
  interior: { peel: { start: 0, control: "stepper", animate: true }, showWhenClosed: true },
  openings: { click: true },
  things: { play: true },
  motion: { autoRotate: { enabled: false, delaySec: 5, speedDegPerSec: 6, direction: "ccw" } },
  theme: { id: "generic" },
  lighting: {
    sun: {
      mode: "fixed",
      azimuthDeg: 200,
      elevationDeg: 45,
      hour: 15,
      season: 0.7,
      animated: { dayLengthSec: 60, direction: "forward", fromHour: 5, toHour: 21, loop: "pingpong" },
      relativeTo: "world",
      intensity: 3,
      color: "auto",
    },
    ambient: { intensity: 0.65 },
    shadows: { enabled: true, softness: 1 },
    exposure: 1,
    sky: "none",
    nightGlow: true,
  },
  glass: { mode: "shine", reflectivity: 0.8, tint: "#a9c4cf", opacity: 0.35, glint: 0.5 },
  ghost: { mode: "fade", fadeDistance: 9, opacity: 0.85, desaturate: 0.5 },
  base: { mode: "none", margin: 1, thickness: 0.4 },
  icons: { scale: 1, occlusion: "hide" },
  limits: { pan: true, zoom: { min: 0.4, max: 3 }, elevationDeg: { min: 2, max: 88 } },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function mergeDeep(base: Record<string, unknown>, over: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(over)) {
    if (value === undefined) {
      continue;
    }
    const current = out[key];
    out[key] = isRecord(current) && isRecord(value) ? mergeDeep(current, value) : value;
  }
  return out;
}

export function resolveConfig(...layers: (ConfigLayer | Config | null | undefined)[]): ResolvedConfig {
  const merged = layers.reduce<Record<string, unknown>>((sum, layer) => {
    if (layer) {
      const { schemaVersion: _version, tunedFor: _tuned, ...fields } = layer as Config;
      return mergeDeep(sum, fields);
    }
    return sum;
  }, DEFAULT_CONFIG);
  return merged as ResolvedConfig;
}
