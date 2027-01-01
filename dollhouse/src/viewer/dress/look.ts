/*
 * Theme -> look of every surface, ready for the render backend. Without a theme every surface has its plain colour, which
 * is also what is seen until textures arrive.
 */
import type { SlotName } from "../../theme-api/slots.ts";
import { SLOTS } from "../../theme-api/slots.ts";
import type { TextureFiles, Theme, ThemeIndex } from "../../theme-api/theme.ts";

export type SurfaceLook = {
  color: string;
  roughness: number;
  metalness: number;
  texture?: { files: TextureFiles; repeatMeters: number };
};
export type Look = Record<SlotName, SurfaceLook>;

const PLAIN_ROUGHNESS = 0.9;

export function plainLook(): Look {
  return Object.fromEntries(
    Object.entries(SLOTS).map(([slot, color]) => [
      slot,
      slot === "mirror"
        ? { color, roughness: 0.05, metalness: 0.85 }
        : { color, roughness: PLAIN_ROUGHNESS, metalness: 0 },
    ]),
  ) as Look;
}

/** files: addresses of textures, relative to base */
export function lookOf(theme: Theme, files: ThemeIndex[string]["textures"], base: string): Look {
  const look = plainLook();
  for (const [slot, { color, texture, repeatMeters, roughness, metalness = 0 }] of Object.entries(theme.slots)) {
    const found = texture ? files[texture] : undefined;
    look[slot as SlotName] = {
      color,
      roughness,
      metalness,
      ...(found && repeatMeters
        ? {
            texture: {
              repeatMeters,
              files: { albedo: base + found.albedo, normal: base + found.normal, roughness: base + found.roughness },
            },
          }
        : {}),
    };
  }
  return look;
}
