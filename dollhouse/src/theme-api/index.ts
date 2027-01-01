/*
 * Public surface for themes: the only thing a theme directory may import.
 * Shapes, decorations and render modes join in stage 9.
 */
export { isSlot, SLOTS } from "./slots.ts";
export type { SlotName } from "./slots.ts";
export { defineTheme } from "./theme.ts";
export type { SlotLook, Theme } from "./theme.ts";
