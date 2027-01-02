/*
 * Tooltips of the bar around the components.
 */
import type { HelpRegistry } from "../ui/controls.ts";
import { SHARED_HELP } from "../ui/help.ts";

export const PAGE_HELP: HelpRegistry = {
  ...SHARED_HELP,
  "tab-editor": {
    name: "Editor",
    what: "Changes what the house is.",
    how: "Click it, the same project stays open. What is not saved yet is saved first.",
  },
  "tab-tuner": {
    name: "Tuner",
    what: "Changes how the house is presented.",
    how: "Click it, the same project stays open. What is not saved yet is saved first.",
  },
  "tab-viewer": {
    name: "Viewer",
    what: "Shows the house as a visitor gets it.",
    how: "Click it, the same project stays open. What is not saved yet is saved first.",
  },
  "project-previous": {
    name: "Previous project",
    what: "Opens the project before this one in the list, in the same tool.",
    how: "Click it. What is not saved yet is saved first.",
  },
  "project-next": {
    name: "Next project",
    what: "Opens the project after this one in the list, in the same tool.",
    how: "Click it. What is not saved yet is saved first.",
  },
  "tour-previous": { name: "Previous page", what: "Goes one page of the tour back.", how: "Click it." },
  "tour-next": { name: "Next page", what: "Goes to the next page of the tour.", how: "Click it." },
  "tour-reset": {
    name: "Reset example",
    what: "Brings the house of this page back to how it was.",
    how: "Click and confirm. Only this example is touched.",
  },
  "quality-device": {
    name: "Pretend this is a",
    what: "How much the viewer believes this device can draw.",
    how: "Choose one. By itself = it measures and decides, as for every visitor.",
  },
  "loaded-another": {
    name: "Show another house",
    what: "As when a visitor goes on to the next house of your site.",
    how: "Click it. Only what no house before has loaded is counted.",
  },
  "verdict-copy": {
    name: "Copy my answer",
    what: "Puts everything you marked and wrote into the clipboard.",
    how: "Click it, then paste it into the chat.",
  },
  "restore-examples": {
    name: "Restore examples",
    what: "Brings missing or changed example projects back to how they came. Your own projects are not touched.",
    how: "Click and confirm.",
  },
};
