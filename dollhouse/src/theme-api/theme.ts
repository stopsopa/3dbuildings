/*
 * What a theme (visual style) is. The design of a house says what is there, its theme says how that looks:
 *
 * 1. slots        a look for every surface (required)
 * 2. elements     an answer for every element outside of the house: its usual shape, or a shape of the theme (required)
 * 3. render       how the picture is drawn: like the real world, in facets, as a white model, as a line drawing
 * 4. config       light, glass and base the theme looks best with. What a house sets by itself wins
 * 5. decorators   things added to walls, corners, openings, roofs and the garden
 */
import type { Shape, Vec3 } from "../core/parts.ts";
import type { ConfigLayer } from "../core/schema/types.ts";
import type { Leaf, OpeningSpace, Params } from "../plugin-api/index.ts";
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

/** pbr: like the real world. flat: every face has one shade. clay: everything in one colour. lines: only edges */
export const SHADINGS = ["pbr", "flat", "clay", "lines"] as const;
export type Shading = (typeof SHADINGS)[number];
/** colours chosen by the user (paint of a car): as they are, half-and-half with the theme, or not at all */
export type UserColors = "keep" | "tint" | "ignore";

export type Render = {
  shading: Shading;
  userColors: UserColors;
  /** lines along all edges, in this colour. Always there when shading is "lines" */
  edges?: string;
  /** the one colour of clay, and what is between the lines. Missing = nearly white */
  paper?: string;
  /** behind the house. grid: lines of squared paper in this colour */
  background?: { color: string; grid?: string };
};

/** builders get the same params as the usual ones, and the same place to fill: nothing collides after a change of theme */
export type OpeningVariant = {
  build: (params: Params, space: OpeningSpace) => Shape[];
  leaves?: (params: Params, space: OpeningSpace) => Leaf[];
};
export type PropVariant = {
  build: (params: Params, random: () => number, size: { width: number; depth: number; height: number }) => Shape[];
  sheds?: "needles";
};
/** file in models/. It fills a box of 1 x 1 x 1 standing on the ground, and is stretched to the size of the element */
export type ModelVariant = {
  model: string;
  /** a pine instead of a broad-leaved tree: needles come off when it is shaken, not leaves */
  sheds?: "needles";
};
export type FenceVariant = { post: (params: Params) => Shape[]; panel: (params: Params) => Shape[] };
export type Variant = OpeningVariant | PropVariant | ModelVariant | FenceVariant;

/** always the same for the same thing in the house, from 0 to 1 */
type Random = () => number;
type Hole = { x: number; y: number; width: number; height: number };

/**
 * All of them return shapes standing where they are told, in metres. Except of the garden: x to the right as seen from
 * outside, y up, z away from the house, 0 = the surface.
 */
export type Decorators = {
  /** outer side of a piece of wall. y = 0: floor of its level */
  decorateWall?: (wall: {
    width: number;
    height: number;
    role: "primary" | "secondary" | "accent";
    ground: boolean;
    holes: readonly Hole[];
    /** where lawn touches the wall, from left to right: free of doors, paths, porches and things */
    garden: readonly { from: number; to: number }[];
    random: Random;
  }) => Shape[];
  /** what closes a wall up to the roof. y = 0: where it starts. top: how high it is at x, height: its highest place */
  decorateGable?: (gable: {
    width: number;
    height: number;
    role: "primary" | "secondary" | "accent";
    top: (x: number) => number;
    random: Random;
  }) => Shape[];
  /** right-angled corner which sticks out. x and z both lead away from the house, its edge is at 0, 0 */
  decorateCorner?: (corner: { height: number; ground: boolean; random: Random }) => Shape[];
  /** x = 0, y = 0: its lower left corner */
  decorateOpening?: (opening: {
    kind: "door" | "window" | "opening";
    width: number;
    height: number;
    random: Random;
  }) => Shape[];
  /** ridge: y = 0 on top of it, x along it. eave: y = 0 at the lower edge of the roof, x along it */
  decorateRoof?: (line: { kind: "ridge" | "eave"; length: number; random: Random }) => Shape[];
  /** in the places of the world. out: away from the house */
  decorateSite?: (site: { doors: readonly { at: Vec3; out: Vec3; width: number }[]; random: Random }) => Shape[];
};
export const DECORATORS = [
  "decorateWall",
  "decorateGable",
  "decorateCorner",
  "decorateOpening",
  "decorateRoof",
  "decorateSite",
] as const satisfies (keyof Decorators)[];

export type Theme = {
  id: string;
  label: string;
  apiVersion: 1;
  render: Render;
  slots: Record<ThemedSlot, SlotLook>;
  /** by id of the element. "usual": its usual shape, in the surfaces of this theme */
  elements: Readonly<Record<string, "usual" | Variant>>;
  config?: Pick<ConfigLayer, "lighting" | "glass" | "base">;
  decorators?: Decorators;
};

/** forgetting a surface is a type error, and a conformance error for who does not check types */
export const defineTheme = (theme: Theme): Theme => theme;

export const themedSlots = (Object.keys(SLOTS) as SlotName[]).filter(
  (slot): slot is ThemedSlot => !(ENGINE_SLOTS as readonly string[]).includes(slot),
);

/** addresses of the three pictures of a texture */
export type TextureFiles = { albedo: string; normal: string; roughness: string };
export const TEXTURE_MAPS = ["albedo", "normal", "roughness"] as const;

/** themes/index.json made by the build. Addresses are relative to it */
export type ThemeIndex = Record<
  string,
  {
    label: string;
    script: string;
    textures: Record<string, TextureFiles>;
    /** "<theme>/<file>" -> address */
    models?: Record<string, string>;
    /** small picture of a house in this style */
    thumbnail?: string;
  }
>;
