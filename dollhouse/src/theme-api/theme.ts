/*
 * What a theme is. So far its first layer: a look for every surface. Shapes, decorations and render modes join in
 * stage 9, additively.
 */
import type { SlotName } from "./slots.ts";
import { ENGINE_SLOTS, SLOTS } from "./slots.ts";

export type ThemedSlot = Exclude<SlotName, (typeof ENGINE_SLOTS)[number]>;

export type SlotLook = {
  /** of the surface, or multiplied with the texture */
  color: string;
  /** name of a set in textures/: <name>.albedo.webp, <name>.normal.webp, <name>.roughness.webp */
  texture?: string;
  /** size of one picture of the texture in the real world */
  repeatMeters?: number;
  roughness: number;
  metalness?: number;
};

export type Theme = {
  id: string;
  label: string;
  apiVersion: 1;
  slots: Record<ThemedSlot, SlotLook>;
};

/** forgetting a surface is a type error, and a conformance error for who does not check types */
export const defineTheme = (theme: Theme): Theme => theme;

export const themedSlots = (Object.keys(SLOTS) as SlotName[]).filter(
  (slot): slot is ThemedSlot => !(ENGINE_SLOTS as readonly string[]).includes(slot),
);

/** addresses of the three pictures of a texture */
export type TextureFiles = { albedo: string; normal: string; roughness: string };
export const TEXTURE_MAPS = ["albedo", "normal", "roughness"] as const;

/** themes/index.json made by the build */
export type ThemeIndex = Record<string, { label: string; script: string; textures: Record<string, TextureFiles> }>;
