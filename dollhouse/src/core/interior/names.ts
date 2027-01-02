/*
 * Names of patterns as they are stored in a house, in the order of the lists in the editor. Without the formulas, so
 * checking a document does not need them.
 */
export const WALL_PATTERNS = [
  "stripes",
  "pinstripe",
  "dots",
  "floral",
  "leaves",
  "geometric",
  "triangles",
  "zigzag",
  "gingham",
  "plaid",
  "scales",
  "stars",
  "hearts",
  "linen",
  "panels",
  "metro",
  "brick",
  "marble",
  "terrazzo",
  "concrete",
] as const;

export const FLOOR_TYPES = [
  "boards",
  "planks",
  "parquet",
  "herringbone",
  "chevron",
  "cork",
  "tiles",
  "checkerboard",
  "hexagons",
  "mosaic",
  "slate",
  "brick",
  "marble",
  "terrazzo",
  "concrete",
  "carpet",
  "sisal",
  "plaid",
  "plain",
] as const;

export type WallPattern = (typeof WALL_PATTERNS)[number];
export type FloorType = (typeof FLOOR_TYPES)[number];
