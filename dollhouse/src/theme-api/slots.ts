/*
 * Slot registry: closed list of surfaces the core can produce. Design and builders name slots, themes give them looks.
 * Each slot has a plain fallback colour: what the software renderer draws and what a visitor sees before materials
 * arrive. A new element kind adds its slots here first. Grows with the stages (full table in PLAN.md).
 */
export const SLOTS = {
  "wall.exterior.primary": "#e8dfd0",
  "wall.exterior.secondary": "#b0715a",
  "wall.exterior.accent": "#7d8f88",
  "frame.primary": "#f4f4f2",
  "door.leaf.primary": "#3f5b66",
  sill: "#d9d6d0",
  glass: "#a9c4cf",
  metal: "#9aa0a6",
  "roof.covering.primary": "#9c4f3d",
  "roof.covering.secondary": "#59626b",
  "roof.flat": "#8b8f92",
  /** boards at the edge of a roof, and its underside */
  "roof.fascia": "#f1ede4",
  "roof.soffit": "#e9e3d6",
  chimney: "#a8654f",
  "chimney.cap": "#c9c2b6",
  pillar: "#efeae0",
  "conservatory.frame": "#f2f2ef",
  /** edge of floors where a house is open */
  "slab.edge": "#c4beb4",
  "railing.exterior": "#4a4f55",
  /** top of walls when nothing stands on them */
  "wall.cut": "#a79c8c",
  /** engine-owned: interior has one fixed style, finishes come in stage 6 */
  "interior.wall": "#f6f1e7",
  "interior.floor": "#cfae86",
  "interior.ceiling": "#fbf9f5",
  "interior.stairs": "#b98f63",
  /** engine-owned, used only by the editor: what is selected, what is being edited, what is not */
  selection: "#1a73e8",
  "selection.soft": "#a8c7fa",
  faded: "#dfe1e5",
  /** engine-owned, bright: something is unresolved */
  missing: "#ff00ff",
} as const satisfies Record<string, string>;

export type SlotName = keyof typeof SLOTS;

export function isSlot(name: string): name is SlotName {
  return Object.hasOwn(SLOTS, name);
}

/** never styled by a theme: interior has one fixed style, the rest is for tools */
export const ENGINE_SLOTS = [
  "interior.wall",
  "interior.floor",
  "interior.ceiling",
  "interior.stairs",
  "selection",
  "selection.soft",
  "faded",
  "missing",
] as const;
