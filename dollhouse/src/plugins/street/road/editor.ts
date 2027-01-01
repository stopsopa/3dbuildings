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
    drivewayWidth: metres(1.5, 14, 0.1),
    drivewayLength: metres(0, 40, 0.5),
    drivewayShift: metres(-60, 60, 0.5),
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
    drivewayWidth: { label: "Driveway width (m)", what: "Narrow or wide.", how: "Metres, 1.5-14." },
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
  },
});
