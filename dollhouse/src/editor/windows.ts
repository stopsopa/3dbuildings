/*
 * List of shortcuts of the editor, made from the registry they work by.
 */
import { detectPlatform, formatShortcutValue } from "../../vendor/keys/keys.js";
import type { Ui } from "../ui/controls.ts";
import { h } from "../ui/dom.ts";
import { KEYBINDINGS } from "../ui/keybindings.ts";
import { EDITOR_HELP } from "./help.ts";

export function openShortcuts(ui: Ui): void {
  const platform = detectPlatform();
  const rows = Object.entries(KEYBINDINGS).flatMap(([id, keys]) => {
    const help = EDITOR_HELP[id];
    return help
      ? [h("tr", {}, h("td", {}, help.name), h("td", {}, h("kbd", {}, formatShortcutValue(keys, platform))))]
      : [];
  });
  rows.push(
    h(
      "tr",
      {},
      h("td", {}, "Move the selected room by 10 cm (with Shift by 1 m)"),
      h("td", {}, h("kbd", {}, "arrows")),
    ),
  );
  rows.push(
    h(
      "tr",
      {},
      h("td", {}, "No snapping while it is held"),
      h("td", {}, h("kbd", {}, platform === "mac" ? "⌥" : "Alt")),
    ),
  );
  rows.push(
    h(
      "tr",
      {},
      h("td", {}, "Dragged corner moves alone, otherwise angles of walls are kept"),
      h("td", {}, h("kbd", {}, platform === "mac" ? "⇧" : "Shift")),
    ),
  );
  rows.push(
    h(
      "tr",
      {},
      h("td", {}, "Lines in any direction, otherwise they stick to horizontal and vertical"),
      h("td", {}, h("kbd", {}, platform === "mac" ? "⇧" : "Shift")),
    ),
  );
  const gestures: [string, string][] = [
    ["Turn the house", "drag, or arrows"],
    [
      "Move the house or the plan",
      `right or middle button, two fingers; house also Shift or ${platform === "mac" ? "⌘" : "Ctrl"} + drag or arrows`,
    ],
    ["Zoom", "wheel, pinch, + and -"],
    ["Back to the start view", "Home"],
  ];
  rows.push(...gestures.map(([what, how]) => h("tr", {}, h("td", {}, what), h("td", {}, how))));
  const close = ui.button({ testId: "shortcuts-close", label: "Close", onClick: () => window.close() });
  const window = ui.modal("shortcuts", "Keyboard shortcuts", [h("table", { class: "dh-table" }, ...rows)], [close]);
}
