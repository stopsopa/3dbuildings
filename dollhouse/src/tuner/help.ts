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
    how: "Changes are saved by themselves a second after the last one, so usually there is nothing left to send.",
  },
  "tuner-style": {
    name: "Style of the house",
    what: "Materials, shapes outside, light and background together. The rooms keep their look.",
    how: "Click one. What you have set by yourself, the sun for example, stays.",
  },
  "tuner-drawing": {
    name: "How it is drawn",
    what: "Any style can also be shown in facets, as a white model or as a line drawing.",
    how: "Choose one. As the style = the way it was made.",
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
  "tuner-sun-relative": {
    name: "The sun is fixed",
    what: "To the house: always the same walls are lit. To the picture: light comes always from the same side of the screen.",
    how: "Pick one. The light does not change by that, only what happens when the house is turned.",
  },
  "tuner-sun-intensity": {
    name: "Brightness of the sun",
    what: "How strong light and shadow are.",
    how: "3 is the usual one.",
  },
  "tuner-sun-color": {
    name: "Colour of the light",
    what: "By itself it is warm when the sun is low and white when it is high.",
    how: "Pick one.",
  },
  "tuner-ambient": {
    name: "Brightness of the shade",
    what: "How bright the sides are which the sun does not reach.",
    how: "0.65 is the usual one.",
  },
  "tuner-shadows": {
    name: "Shadows",
    what: "Without them the house seems to float, but weak devices have less work.",
    how: "Switch them on or off.",
  },
  "tuner-sky": {
    name: "Behind the house",
    what: "The page, a sky which goes with the height of the sun, what the style brings, or one colour.",
    how: "Pick one. The page is best on a page with a colour of its own.",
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
  "tuner-sun-turns": {
    name: "The sun goes round by itself",
    what: "When nobody does anything it begins to go round from where it stands, slowly faster. Shadows go with it.",
    how: "Fixed to the house it goes round the house, fixed to the picture it goes round the screen. The device draws all the time then.",
  },
  "tuner-sun-delay": {
    name: "Starts after",
    what: "How long it stands still after the page is opened, and after anything a visitor does.",
    how: "Seconds, 0-600.",
  },
  "tuner-sun-direction": { name: "Direction", what: "Which way the sun goes.", how: "Pick one." },
  "tuner-sun-speed": { name: "Speed", what: "Reached slowly, in a few seconds.", how: "Pull the bar." },
};
