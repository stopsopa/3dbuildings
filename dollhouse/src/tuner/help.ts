/*
 * Tooltips of the tuner, keyed by data-testid.
 */
import type { HelpRegistry } from "../ui/controls.ts";
import { SHARED_HELP } from "../ui/help.ts";

export const TUNER_HELP: HelpRegistry = {
  ...SHARED_HELP,
  "tuner-save": {
    name: "Save now",
    what: "Sends the last change to the server without waiting.",
    how: "Changes are saved by themselves a second after the last one.",
  },
  "tuner-use-view": {
    name: "Use current view as start",
    what: "Visitors will see the house exactly as you see it now.",
    how: "Turn and zoom the house, then click.",
  },
  "tuner-start-view": {
    name: "Go to start view",
    what: "Shows what a visitor sees first.",
    how: "Click it to check the result.",
  },
  "tuner-azimuth": {
    name: "Direction",
    what: "Side of the world the camera stands on: 0 = north of the house, 90 = east.",
    how: "Degrees, 0-360.",
  },
  "tuner-elevation": {
    name: "Height of the eye",
    what: "How high the camera looks from: 0 = eye level, 90 = straight from above.",
    how: "Degrees, within the limits of the viewer.",
  },
  "tuner-closest": {
    name: "Set closest zoom here",
    what: "Visitors cannot come nearer than you are now.",
    how: "Zoom in as far as it still looks good, then click.",
  },
  "tuner-farthest": {
    name: "Set farthest zoom here",
    what: "Visitors cannot go farther away than you are now.",
    how: "Zoom out, then click. To go beyond the present limit raise the number below first.",
  },
  "tuner-zoom-min": { name: "Closest", what: "Smallest distance allowed.", how: "1 = the house just fits." },
  "tuner-zoom-max": { name: "Farthest", what: "Biggest distance allowed.", how: "1 = the house just fits." },
  "tuner-low": { name: "Lowest eye", what: "How low a visitor may look from.", how: "Degrees, 0 = eye level." },
  "tuner-high": { name: "Highest eye", what: "How high a visitor may look from.", how: "Degrees, 90 = from above." },
  "tuner-pan": {
    name: "House can be moved",
    what: "Visitors can move the house sideways, not only turn it.",
    how: "Right button, or Shift or Cmd (Ctrl) and drag. Off = the house always stays in the middle.",
  },
  "tuner-limits-reset": {
    name: "Back to inherited limits",
    what: "Drops the limits of this house, those set for all houses count again.",
    how: "Click it.",
  },
  "tuner-peel-start": {
    name: "Visitor starts with",
    what: "How much of the house is taken off when the page opens.",
    how: "Pick one, the house shows it at once.",
  },
  "tuner-peel-control": {
    name: "Visitor can take floors off",
    what: "Shows the two small arrows in the corner of the picture.",
    how: "Switch it off when your page has its own buttons for it.",
  },
  "tuner-peel-animate": {
    name: "Floors lift off slowly",
    what: "Floors rise before they disappear, instead of at once.",
    how: "Who asked the system for less movement never sees it.",
  },
  "tuner-distance": {
    name: "Distance",
    what: "How much of the picture the house fills: 1 = it just fits, smaller = closer.",
    how: "Multiple of the size of the house, within the zoom limits.",
  },
};
