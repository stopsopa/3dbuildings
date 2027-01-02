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
  "tuner-start-view": {
    name: "Go to start view",
    what: "Shows what a visitor sees first.",
    how: "Click it to check the result.",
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
  "tuner-play-things": {
    name: "Things to play with",
    what: "A visitor can kick balls, toss the hose, push bicycles over and bend trees. Nothing of it is saved.",
    how: "Switch it on or off.",
  },
  "tuner-spin": {
    name: "House turns by itself",
    what: "When nobody does anything it begins to turn from where it was left, slowly faster, and keeps turning.",
    how: "Any move of the mouse over the picture stops it. Who asked the system for less movement never sees it.",
  },
  "tuner-spin-delay": {
    name: "Starts after",
    what: "How long it stands still after the page is opened, and after anything a visitor does.",
    how: "Seconds, 0-600.",
  },
  "tuner-spin-speed": {
    name: "Speed",
    what: "Reached slowly, in a few seconds.",
    how: "Pull the bar. In this tab the house shows it after the waiting.",
  },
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
  "tuner-icon-scale": {
    name: "Size of icons",
    what: "1 = usual size, which already follows the size of the picture.",
    how: "0.5-3. Below 1 they are hard to hit with a finger.",
  },
  "tuner-icon-occlusion": {
    name: "Icons behind the house",
    what: "What happens to an icon when something stands in front of it.",
    how: "Hidden is the usual one. Pale ones can still be clicked.",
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
  "tuner-history": {
    name: "History",
    what: "Earlier versions of this presentation.",
    how: "Open it to go back to one of them, or to keep the current one under a name.",
  },
  "tuner-fov": {
    name: "Angle of view",
    what: "Small: flat and calm, as through a telescope. Big: near and dramatic, edges lean.",
    how: "Degrees, 10-80. 35 is the usual one.",
  },
  "tuner-light-morning": {
    name: "Morning",
    what: "Low sun from the east, warm light.",
    how: "Fills the fields below, change them as you like.",
  },
  "tuner-light-noon": {
    name: "Noon",
    what: "High sun, short shadows.",
    how: "Fills the fields below, change them as you like.",
  },
  "tuner-light-golden": {
    name: "Golden hour",
    what: "Just before sunset: long shadows, golden walls.",
    how: "Fills the fields below, change them as you like.",
  },
  "tuner-light-night": {
    name: "Night",
    what: "Moonlight, lamps are on in the house.",
    how: "Fills the fields below, change them as you like.",
  },
  "tuner-light-overcast": {
    name: "Cloudy",
    what: "Even light, hardly any shadow.",
    how: "Fills the fields below, change them as you like.",
  },
  "tuner-sun-mode": {
    name: "The sun",
    what: "Where its light comes from.",
    how: "Put it yourself for a light like in a studio, or choose an hour. Going through the day keeps the device busy all the time.",
  },
  "tuner-sun-azimuth": {
    name: "Sun shines from",
    what: "Side of the world: 90 = east, 180 = south.",
    how: "Degrees, 0-360. Easier: drag the sun on the round map.",
  },
  "tuner-sun-elevation": {
    name: "Height of the sun",
    what: "0 = at the horizon, 90 = straight above.",
    how: "Degrees, 0-90.",
  },
  "tuner-hour": {
    name: "Hour",
    what: "Sun, colours and sky follow it. North is set in the editor.",
    how: "0-24, 13.5 = half past one.",
  },
  "tuner-season": {
    name: "Season",
    what: "How high the sun gets and how long the day is.",
    how: "0 = winter, 1 = summer.",
  },
  "tuner-day-length": { name: "A day takes", what: "How many seconds 24 hours last.", how: "Seconds, 5-3600." },
  "tuner-day-from": { name: "From hour", what: "Where the day begins.", how: "0-24. 5 and 21 leave the night out." },
  "tuner-day-to": { name: "To hour", what: "Where the day ends.", how: "0-24, later than the beginning." },
  "tuner-day-loop": {
    name: "At the end",
    what: "What happens when the last hour is reached.",
    how: "Pick one. Going back has no jump.",
  },
  "tuner-day-direction": { name: "Time goes", what: "Shadows sweep this way.", how: "Pick one." },
  "tuner-day-restart": {
    name: "Begin the day again",
    what: "Shows it as a visitor sees it after opening the page.",
    how: "Click it.",
  },
  "tuner-sun-relative": {
    name: "When the house is turned",
    what: "The sun over the ground lights one side and leaves the other in shade. One which goes with the eye lights what is seen.",
    how: "The second is good for a house which turns by itself.",
  },
  "tuner-sun-intensity": {
    name: "Strength of the sun",
    what: "How strong light and shadow are.",
    how: "0-10, 3 is the usual one.",
  },
  "tuner-sun-color": {
    name: "Colour of the sun",
    what: "By the hour: warm when it is low, white at noon.",
    how: "Pick one.",
  },
  "tuner-ambient": {
    name: "Light from everywhere",
    what: "How bright the shaded sides are.",
    how: "0-5, 0.65 is the usual one.",
  },
  "tuner-exposure": {
    name: "Brightness of the picture",
    what: "Of everything together, like on a camera.",
    how: "0.2-3, 1 is the usual one.",
  },
  "tuner-shadows": {
    name: "Shadows",
    what: "Without them the house seems to float, but weak devices have less work.",
    how: "Switch them on or off.",
  },
  "tuner-softness": {
    name: "Softness of shadows",
    what: "0 = sharp as at noon, 8 = blurred as on a cloudy day.",
    how: "0-8.",
  },
  "tuner-sky": {
    name: "Behind the house",
    what: "The page, the sky of that hour, or one colour.",
    how: "Pick one. The page is best on a page with a colour of its own.",
  },
  "tuner-glow": {
    name: "Windows at night",
    what: "A warm light in all windows when it gets dark.",
    how: "Is seen only with an hour in the evening or at night.",
  },
  "tuner-glass": {
    name: "Windows",
    what: "How glass is drawn.",
    how: "When windows flicker or look wrong take the second or the third.",
  },
  "tuner-glass-reflectivity": {
    name: "How much it mirrors",
    what: "Seen from the side glass is a mirror of the sky.",
    how: "0-1. Turn the house to judge it.",
  },
  "tuner-glass-glint": { name: "Sparkle of the sun", what: "How sharp the sun is seen in a pane.", how: "0-1." },
  "tuner-glass-opacity": {
    name: "How dark it is",
    what: "Little: rooms are well seen through the windows.",
    how: "0-1.",
  },
  "tuner-glass-tint": {
    name: "Colour of glass",
    what: "A little blue or green looks natural.",
    how: "Click the field.",
  },
  "tuner-fit": {
    name: "On every screen",
    what: "What happens when the picture has another shape than the house.",
    how: "The first never cuts anything.",
  },
  "tuner-padding": {
    name: "Free margin",
    what: "Space around the house when it fits.",
    how: "Share of the picture, 0-0.5.",
  },
  "tuner-quality": {
    name: "Quality of the picture",
    what: "Sharpness, shadows and details.",
    how: "Leave it to the device, unless you want to see how it looks on others.",
  },
  "tuner-sharpness": {
    name: "Sharpness",
    what: "Phones have up to 3 points for each pixel: all of them cost a lot.",
    how: "0.5-4, 2 is enough for everybody.",
  },
  "tuner-target": {
    name: "What is changed",
    what: "Values for all screens, or other ones for narrow screens only.",
    how: "Pick one, then change anything in any tab.",
  },
  "tuner-width": {
    name: "Up to",
    what: "Width of the place the house has on a page, not of the whole screen.",
    how: "Pixels. 600 = phones.",
  },
  "tuner-width-add": {
    name: "Settings for narrow screens",
    what: "Starts with nothing changed. What you change then counts only there.",
    how: "Write the width above first.",
  },
  "tuner-width-remove": {
    name: "Remove these settings",
    what: "Narrow screens are as all others again.",
    how: "Click it.",
  },
  "tuner-all-screens": { name: "Back to all screens", what: "Changes count everywhere again.", how: "Click it." },
  "tuner-screen-fill": { name: "Fill", what: "As big as there is room here.", how: "Click it." },
  "tuner-screen-phone": {
    name: "Phone",
    what: "390 × 760 pixels.",
    how: "Click it: you see what a visitor sees there.",
  },
  "tuner-screen-tablet": {
    name: "Tablet",
    what: "820 × 1100 pixels.",
    how: "Click it: you see what a visitor sees there.",
  },
  "tuner-screen-laptop": {
    name: "Laptop",
    what: "1280 × 720 pixels.",
    how: "Click it: you see what a visitor sees there.",
  },
  "tuner-screen-desktop": {
    name: "Desktop",
    what: "1920 × 1000 pixels, shown smaller.",
    how: "Click it: you see what a visitor sees there.",
  },
  "tuner-screen-width": { name: "Width", what: "Of the place the house has.", how: "Pixels, 100-5000." },
  "tuner-screen-height": { name: "Height", what: "Of the place the house has.", how: "Pixels, 100-5000." },
  "tuner-screen-turn": { name: "Turn the screen", what: "A phone lying on its side.", how: "Click it." },
  "tuner-retune-show": {
    name: "Show start view",
    what: "What a visitor sees first, with the house as it is now.",
    how: "Click it.",
  },
  "tuner-retune-good": {
    name: "Looks good",
    what: "The presentation fits the changed house, the message goes away.",
    how: "Look at the start view first.",
  },
  "tuner-view-undo": {
    name: "Take the last move back",
    what: "The start view is the one before. Every click goes one move further back.",
    how: "Click it. Moves made since this page was opened are remembered.",
  },
  "tuner-view-usual": {
    name: "Back to the usual start view",
    what: "Forgets what was chosen here: the house starts as all others.",
    how: "Click it. Can be taken back.",
  },
};
