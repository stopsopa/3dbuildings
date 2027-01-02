/*
 * Theme -> look of every surface, ready for the render backend. Without a theme every surface has its plain colour, which
 * is also what is seen until textures arrive.
 */
import type { ConfigLayer } from "../../core/schema/types.ts";
import type { SlotName } from "../../theme-api/slots.ts";
import { SLOTS } from "../../theme-api/slots.ts";
import type { Render, Shading, TextureFiles, Theme, ThemeIndex, UserColors } from "../../theme-api/theme.ts";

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

/** how everything is drawn, worked out from the theme and from what the house says about it */
export type Style = {
  shading: Shading;
  userColors: UserColors;
  /** colour of lines along edges, null = none */
  edges: string | null;
  /** the one colour of clay, and of faces between lines. null = every surface has its own */
  paper: string | null;
};
export const PLAIN_STYLE: Style = { shading: "pbr", userColors: "keep", edges: null, paper: null };
const PAPER = { clay: "#f1eee8", lines: "#ffffff" };
const INK = "#26323d";

/** drawing: "theme" = as it was made */
export function styleOf(render: Render | undefined, drawing: "theme" | Shading): Style {
  const shading = drawing === "theme" ? (render?.shading ?? "pbr") : drawing;
  const isOwn = shading === render?.shading;
  const isPaper = shading === "clay" || shading === "lines";
  return {
    shading,
    userColors: isPaper ? "ignore" : (render?.userColors ?? "keep"),
    edges: shading === "lines" ? ((isOwn ? render?.edges : undefined) ?? INK) : isOwn ? (render?.edges ?? null) : null,
    paper: isPaper ? ((isOwn ? render?.paper : undefined) ?? PAPER[shading]) : null,
  };
}

/** glass stays glass, and tools of the editor have to be seen */
const KEPT: readonly string[] = ["glass", "selection", "selection.soft", "faded", "missing"];

/** surfaces as this style draws them: paper has one colour, facets have no textures */
export function styled(look: Look, { shading, paper }: Style): Look {
  if (shading === "pbr") {
    return look;
  }
  return Object.fromEntries(
    Object.entries(look).map(([slot, surface]): [string, SurfaceLook] => {
      if (KEPT.includes(slot)) {
        return [slot, surface];
      }
      const { texture, ...plain } = surface;
      // colour of a textured surface means nothing without its texture
      const color = paper ?? (texture ? SLOTS[slot as SlotName] : plain.color);
      return [slot, paper ? { color, roughness: 1, metalness: 0 } : { ...plain, color }];
    }),
  ) as Look;
}

/** what a theme recommends: a layer of the config right after the defaults */
export const themeLayer = ({ config, render }: Theme): ConfigLayer => ({
  ...config,
  ...(render.background ? { lighting: { sky: "theme", ...config?.lighting } } : {}),
});

/** it changes the shapes of the house, not only its surfaces */
export const hasShapes = ({ elements, decorators }: Theme): boolean =>
  decorators !== undefined || Object.values(elements).some((variant) => variant !== "usual");

/**
 * One colour, said as a picture. Chrome does not paint a canvas again when its background goes from a plain colour to a
 * pattern (measured 2027-01, the old colour stays), from a picture to a picture it does
 */
export const evenly = (color: string): string => `linear-gradient(${color}, ${color})`;

const SQUARE_PX = 24;
/** for css. "" = nothing */
export function backgroundOf(render: Render | undefined): string {
  if (!render?.background) {
    return "";
  }
  const { color, grid } = render.background;
  const lines = (way: string) =>
    `linear-gradient(${way}, ${grid} 1px, transparent 1px) 0 0 / ${SQUARE_PX}px ${SQUARE_PX}px`;
  return grid ? `${lines("to bottom")}, ${lines("to right")}, ${color}` : evenly(color);
}
