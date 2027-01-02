/* Street as one element: the road in the middle with a line, kerbs and pavements beside it. */
import type { SlotName, StreetStrip } from "../../../plugin-api/index.ts";
import { defineStreet } from "../../../plugin-api/index.ts";

const KERB = { width: 0.15, top: 0.13 };
const ROAD_TOP = 0.045;

/** names of surfaces: a theme gives each its own look */
const SURFACES: Record<string, SlotName> & { blocks: SlotName } = {
  blocks: "street.driveway",
  slabs: "street.pavement",
  gravel: "ground.gravel",
  concrete: "ground.concrete",
  asphalt: "street.road",
};

export default defineStreet({
  id: "street.road",
  kind: "street",
  version: 1,
  defaults: {
    pavement: "both",
    roadWidth: 5,
    pavementWidth: 1.6,
    line: true,
    fade: 5,
    driveway: true,
    drivewaySurface: "blocks",
    drivewayWidth: 3.2,
    drivewayLength: 4,
    drivewayShift: 0,
    drivewaySpread: 0,
    drivewaySlant: 0,
    drivewayTilt: 0,
  },
  fade: ({ fade }) => fade,
  driveway: (params) =>
    params.driveway
      ? {
          width: params.drivewayWidth,
          length: params.drivewayLength,
          shift: params.drivewayShift,
          spread: params.drivewaySpread,
          slant: params.drivewaySlant,
          tilt: params.drivewayTilt,
          top: 0.065,
          slot: SURFACES[params.drivewaySurface] ?? SURFACES.blocks,
        }
      : null,
  shaped: (shape) =>
    shape
      ? {
          drivewayWidth: shape.width,
          drivewayLength: shape.length,
          drivewayShift: shape.shift,
          drivewaySpread: shape.spread,
          drivewaySlant: shape.slant,
          drivewayTilt: shape.tilt,
        }
      : { driveway: false },
  profile({ pavement, roadWidth, pavementWidth, line }): StreetStrip[] {
    const edge = roadWidth / 2;
    const kerb = edge + KERB.width;
    const far = kerb + pavementWidth;
    return [
      ...(pavement === "both" || pavement === "left"
        ? [
            { from: -far, to: -kerb, top: KERB.top, slot: "street.pavement" as const, crossed: true as const },
            { from: -kerb, to: -edge, top: KERB.top, slot: "street.kerb" as const, crossed: true as const },
          ]
        : []),
      { from: -edge, to: edge, top: ROAD_TOP, slot: "street.road" },
      ...(line
        ? [{ from: -0.06, to: 0.06, top: ROAD_TOP + 0.006, slot: "street.line" as const, dash: { on: 1.6, off: 1.8 } }]
        : []),
      ...(pavement === "both" || pavement === "right"
        ? [
            { from: edge, to: kerb, top: KERB.top, slot: "street.kerb" as const, crossed: true as const },
            { from: kerb, to: far, top: KERB.top, slot: "street.pavement" as const, crossed: true as const },
          ]
        : []),
    ];
  },
});
