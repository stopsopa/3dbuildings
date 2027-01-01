/*
 * Slot registry: closed list of surfaces the core can produce. Design and builders name slots, themes give them looks.
 * Each slot has a plain fallback colour: what the software renderer draws and what a visitor sees before materials
 * arrive. A new element kind adds its slots here first. Grows with the stages (full table in PLAN.md).
 */
export const SLOTS = {
  "wall.exterior.primary": "#e8dfd0",
  /** engine-owned, bright: something is unresolved */
  missing: "#ff00ff",
} as const satisfies Record<string, string>;

export type SlotName = keyof typeof SLOTS;

export function isSlot(name: string): name is SlotName {
  return Object.hasOwn(SLOTS, name);
}
