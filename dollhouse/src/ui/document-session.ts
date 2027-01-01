/*
 * What editor and tuner do the same way around the saver: status line, events for the host, the browser's "changes may
 * be lost" warning, and the question when the document was changed elsewhere.
 */
import type { ComponentBase } from "../component/base.ts";
import type { Environment } from "../component/environment.ts";
import type { Ui } from "./controls.ts";
import { h } from "./dom.ts";
import type { Saver } from "./saver.ts";
import { createSaver, statusText } from "./saver.ts";

type SessionOptions<T> = {
  base: ComponentBase;
  ui: Ui;
  environment: Environment;
  /** "design" or "config" */
  document: string;
  projectKey: string;
  revision: string | undefined;
  write: (document: T, revision: string | undefined) => Promise<string>;
  reload: () => void;
  testId: string;
};

export function createDocumentSession<T>(options: SessionOptions<T>): { saver: Saver<T>; status: HTMLElement } {
  const { base, ui, environment, projectKey, document, testId } = options;
  const status = h("output", { class: "dh-status", "data-testid": testId, "data-state": "saved" }, "Saved");
  let asking = false;
  let dirty = false;

  const saver = createSaver<T>({
    revision: options.revision,
    write: options.write,
    after: (ms, run) => environment.after(ms, run),
    onStatus(next) {
      status.textContent = statusText(next);
      status.dataset["state"] = next.state;
      const nowDirty = next.state !== "saved";
      if (nowDirty !== dirty) {
        dirty = nowDirty;
        base.emit(dirty ? "dirty" : "saved", { key: projectKey, document });
      }
      if (next.state === "conflict" && !asking) {
        asking = true;
        ask();
      }
    },
  });

  function ask(): void {
    const reload = ui.button({
      testId: "conflict-reload",
      label: "Reload latest",
      secondary: true,
      onClick: () => {
        question.close();
        // the change is given up on purpose, nobody has to be warned about it any more
        dirty = false;
        base.emit("saved", { key: projectKey, document });
        options.reload();
      },
    });
    const overwrite = ui.button({
      testId: "conflict-overwrite",
      label: "Overwrite with mine",
      danger: true,
      onClick: () => {
        question.close();
        void saver.overwrite();
      },
    });
    const question = ui.modal(
      "conflict",
      "Changed elsewhere",
      [h("p", {}, `This ${document} was saved from another window since you opened it. Which version should stay?`)],
      [reload, overwrite],
      () => {
        asking = false;
      },
    );
  }

  const warn = (event: BeforeUnloadEvent) => {
    if (dirty) {
      event.preventDefault();
    }
  };
  window.addEventListener("beforeunload", warn, { signal: base.signal });
  base.onDestroy(() => saver.stop());
  return { saver, status };
}
