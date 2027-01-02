import * as v from "valibot";

import { defineEditor, step } from "../../../plugin-api/editor.ts";
import runtime from "./runtime.ts";

const metres = (min: number, max: number, by: number) => v.pipe(v.number(), v.minValue(min), v.maxValue(max), step(by));

export default defineEditor(runtime, {
  label: "Street",
  about: "Road with pavements, drawn as one line. Both ends fade away.",
  params: v.strictObject({
    pavement: v.picklist(["both", "left", "right", "none"]),
    roadWidth: metres(2, 14, 0.1),
    pavementWidth: metres(0.5, 6, 0.1),
    line: v.boolean(),
    fade: metres(0.5, 20, 0.5),
    driveway: v.boolean(),
    drivewaySurface: v.picklist(["blocks", "slabs", "gravel", "concrete", "asphalt"]),
    drivewayWidth: metres(1.5, 14, 0.1),
    drivewayLength: metres(0, 40, 0.1),
    drivewayShift: metres(-200, 200, 0.1),
    drivewaySpread: metres(-14, 30, 0.1),
    drivewaySlant: metres(-60, 60, 0.1),
    drivewayTilt: metres(-40, 40, 0.1),
  }),
  help: {
    pavement: { label: "Pavement", what: "On which side, looking the way the street was drawn.", how: "Pick one." },
    roadWidth: { label: "Road (m)", what: "From kerb to kerb.", how: "Metres, 2-14." },
    pavementWidth: { label: "Pavement (m)", what: "Width of one pavement.", how: "Metres, 0.5-6." },
    line: { label: "Line in the middle", what: "Broken white line.", how: "Switch it on or off." },
    fade: { label: "Ends fade over (m)", what: "How long the street dissolves at both ends.", how: "Metres, 0.5-20." },
    driveway: {
      label: "Driveway",
      what: "Way through the pavement, on the side where the house is.",
      how: "Switch it on or off.",
    },
    drivewaySurface: {
      label: "Driveway surface",
      what: "What it is covered with. Asphalt is the same as the road, slabs the same as the pavement.",
      how: "Pick one.",
    },
    drivewayWidth: {
      label: "Driveway width (m)",
      what: "At the street. Or drag its corners on the plan.",
      how: "Metres, 1.5-14.",
    },
    drivewayLength: {
      label: "Driveway length (m)",
      what: "How far it goes on behind the pavement, towards the house.",
      how: "Metres, 0-40. 0 = only through the pavement.",
    },
    drivewayShift: {
      label: "Driveway moved (m)",
      what: "Along the street. 0 = opposite the middle of the house.",
      how: "Metres, minus = the other way.",
    },
    drivewaySpread: {
      label: "Wider at its end by (m)",
      what: "It opens towards the house, or gets narrower.",
      how: "Metres, minus = narrower, 0 = the same.",
    },
    drivewaySlant: {
      label: "End moved aside (m)",
      what: "It goes to the house slanted.",
      how: "Metres along the street, 0 = straight.",
    },
    drivewayTilt: {
      label: "One side longer by (m)",
      what: "Its end is cut slanted.",
      how: "Metres, 0 = both sides are equal.",
    },
  },
});
