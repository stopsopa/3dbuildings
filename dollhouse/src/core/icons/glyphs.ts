/*
 * The default set of icons: every SVG file in default/ is one, its name is the name of the file. A file is added there
 * (drawn in currentColor, as icon sets have them), then: pnpm run icons:index
 *
 * A picture of one's own is an asset of the project and is never one of these: keys of assets have a dot in them.
 */
import { GLYPHS } from "./glyphs.generated.ts";

export type GlyphName = keyof typeof GLYPHS;
export const GLYPH_NAMES = Object.keys(GLYPHS) as GlyphName[];
export const isGlyph = (picture: string): picture is GlyphName => Object.hasOwn(GLYPHS, picture);

/** address for <img>, white. null = not one of the default ones */
export const glyphAddress = (picture: string): string | null =>
  isGlyph(picture)
    ? `data:image/svg+xml,${encodeURIComponent(GLYPHS[picture].replaceAll("currentColor", "#fff"))}`
    : null;
