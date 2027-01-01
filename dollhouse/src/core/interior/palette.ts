/*
 * Colours of everything inside: one soft pastel style for all houses, no theme changes it. The whole look is adjusted
 * here. Stored in a house are always the colours themselves, so a change here does not repaint houses which exist.
 */
export const PASTEL = {
  Cream: "#f6f1e7",
  Ivory: "#fbf9f5",
  Blush: "#f3d9d5",
  Rose: "#e6b8b7",
  Peach: "#f7d7bd",
  Butter: "#f6e8b8",
  Mint: "#d2e8da",
  Sage: "#b9ccb4",
  Sky: "#cfe2f0",
  "Powder blue": "#b4cbdd",
  Lavender: "#ddd5ea",
  Lilac: "#c6b8da",
  Sand: "#e3d3ba",
  Clay: "#cf9f86",
  "Pearl grey": "#dcdcd8",
  Stone: "#a9a9a4",
};

export const WOOD = { Oak: "#cfae86", Beech: "#dfc3a0", Walnut: "#8f6a4c", White: "#f1ede6" };

export const DEFAULT_INTERIOR = {
  walls: { color: PASTEL.Cream },
  floor: { type: "boards", color: WOOD.Oak },
  ceiling: PASTEL.Ivory,
};
/** second colour of a pattern until one is chosen */
export const DEFAULT_SECOND = PASTEL.Blush;
