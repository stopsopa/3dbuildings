/*
 * Public surface for themes: the only thing a theme directory may import. How to make one: src/themes/THEME_GUIDE.md.
 */
export { isSlot, SLOTS } from "./slots.ts";
export type { SlotName } from "./slots.ts";
export { defineTheme } from "./theme.ts";
export { bandOf, casementOf, freeBetween, isClear, ridgeTiles, shuttersOf } from "./pieces.ts";
export type { Decorators, FenceVariant, ModelVariant, OpeningVariant, PropVariant, SlotLook, Theme } from "./theme.ts";

/** pieces everything is made of, the same as for elements */
export {
  doorFrame,
  doorPlaces,
  glazed,
  handles,
  hinges,
  ledge,
  LEAF_THICK,
  THRESHOLD,
  windowFrame,
  windowPlaces,
} from "../plugin-api/opening-parts.ts";
export { ball, blob, box, profile, softBox, tube, turnedBody } from "../core/parts.ts";
export type { Shape, Vec3 } from "../core/parts.ts";
export type { Leaf, OpeningSpace, Params } from "../plugin-api/index.ts";
