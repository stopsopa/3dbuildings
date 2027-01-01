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
  "tuner-inside": {
    name: "Furniture seen through windows",
    what: "While the house is closed. On weak phones it is never drawn then.",
    how: "Switch it off for a house which should be seen only from outside.",
  },
  "tuner-openings": {
    name: "Doors and windows open",
    what: "A visitor can click a door or a window of the house, or a door of a car: it opens, and closes with the next click.",
    how: "Switch it on or off.",
  },
  "tuner-play": {
    name: "Things to play with",
    what: "A visitor can kick balls, toss the hose, push bicycles over and bend trees. Nothing of it is saved.",
    how: "Switch it on or off.",
  },
  "tuner-spin": {
    name: "House turns by itself",
    what: "When nobody does anything the camera goes back to the start view, then slowly around the house.",
    how: "Any move of the mouse over the picture stops it. Who asked the system for less movement never sees it.",
  },
  "tuner-spin-delay": {
    name: "Starts after",
    what: "How long it stands still after the page is opened and after the last move of a visitor.",
    how: "Seconds, 0-600.",
  },
  "tuner-spin-speed": { name: "Speed", what: "6 = one turn in a minute.", how: "Degrees in a second, 0.5-90." },
  "tuner-spin-direction": { name: "Direction", what: "Which way the house seems to turn.", how: "Pick one." },
  "tuner-frame": {
    name: "At the start fits",
    what: "What fills the picture when the distance is 1.",
    how: "The house alone, or with garden and neighbour.",
  },
  "tuner-ghost": {
    name: "House of the neighbour",
    what: "How the other half of a shared house is shown. Rooms are marked as his in the editor.",
    how: "Fading is the usual one. Pale is safer on old devices.",
  },
  "tuner-ghost-distance": {
    name: "Gone after",
    what: "How far from your house the neighbour is nearly invisible.",
    how: "Metres, 0.5-50. Counts only when it fades away.",
  },
  "tuner-base": {
    name: "Under everything",
    what: "A slab under house and garden, as under a model on a table.",
    how: "Pick one.",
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
    name: "Floors fly off and fall back",
    what: "Floors fly up out of the picture and slam back, with a shake and a few bricks falling. Otherwise it is at once.",
    how: "Who asked the system for less movement never sees it.",
  },
  "tuner-distance": {
    name: "Distance",
    what: "How much of the picture the house fills: 1 = it just fits, smaller = closer.",
    how: "Multiple of the size of the house, within the zoom limits.",
  },
};
