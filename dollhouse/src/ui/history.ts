/*
 * Window with earlier versions of a project, for the editor (the house) and the tuner (its presentation).
 */
import type { DollhouseClient, HistoryEntry } from "../client/client.ts";
import type { Ui } from "./controls.ts";
import { h } from "./dom.ts";

/** restore: gets the document of the chosen version */
export async function openHistory(
  ui: Ui,
  client: DollhouseClient,
  key: string,
  /** which file of the project: what the tool edits */
  kind: "design" | "config",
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
    const entries = (await client.listHistory(key)).filter(({ document }) => document === kind);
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
