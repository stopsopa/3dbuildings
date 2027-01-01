/*
 * Windows of the editor: history of the project, and the list of shortcuts made from the registry they work by.
 */
import { detectPlatform, formatShortcutValue } from "../../vendor/keys/keys.js";
import type { DollhouseClient, HistoryEntry } from "../client/client.ts";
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

/** restore: gets the document of the chosen version */
export async function openHistory(
  ui: Ui,
  client: DollhouseClient,
  key: string,
  restore: (document: unknown) => void,
  report: (error: unknown) => void,
): Promise<void> {
  const table = h("table", { class: "dh-table", "data-testid": "history-list" });
  const name = ui.field({ testId: "history-name", label: "Name", maxLength: 60 });

  const row = (entry: HistoryEntry) =>
    h(
      "tr",
      {},
      h("td", {}, new Date(entry.at).toLocaleString()),
      h("td", {}, entry.name ? h("strong", {}, entry.name) : ""),
      h("td", {}, `${(entry.size / 1024).toFixed(1)} kB`),
      h(
        "td",
        {},
        ui.button({
          testId: "history-restore",
          row: entry.id,
          label: "Restore",
          secondary: true,
          onClick: () => {
            client.readHistory(key, entry.id).then((document) => {
              window.close();
              restore(document);
            }, report);
          },
        }),
      ),
    );
  const fill = async () => {
    const entries = (await client.listHistory(key)).filter(({ document }) => document === "design");
    table.replaceChildren(
      ...(entries.length > 0 ? entries.map(row) : [h("tr", {}, h("td", {}, "No earlier versions yet."))]),
    );
  };
  await fill();
  const keep = ui.button({
    testId: "history-keep",
    label: "Keep this version",
    onClick: () => {
      const wanted = name.input.value.trim();
      name.setError(wanted === "" ? "Give it a name" : null);
      if (wanted !== "") {
        name.input.value = "";
        client.createCheckpoint(key, wanted).then(fill).catch(report);
      }
    },
  });
  const close = ui.button({ testId: "history-close", label: "Close", secondary: true, onClick: () => window.close() });
  const window = ui.modal(
    "history",
    "History",
    [h("div", { class: "dh-scroll" }, table), h("div", { class: "dh-keep" }, name.element, keep)],
    [close],
  );
}
