/*
 * What editor and tuner do the same way around the saver: status line, events for the host, the browser's "changes may
 * be lost" warning, and what happens when the project was changed elsewhere: a bar when it is noticed in time, a
 * question when a save was refused.
 */
import type { ComponentBase } from "../component/base.ts";
import type { Environment } from "../component/environment.ts";
import type { Ui } from "./controls.ts";
import { h } from "./dom.ts";
import type { Saver } from "./saver.ts";
import { createSaver, statusText } from "./saver.ts";

const LOOK_EVERY_MS = 30_000;

type SessionOptions<T> = {
  base: ComponentBase;
  ui: Ui;
  environment: Environment;
  /** "design" or "config" */
  document: string;
  projectKey: string;
  revision: string | undefined;
  /** was something this tool shows changed by somebody else. Asked on focus and every 30 s */
  isChanged: (revision: string) => Promise<boolean>;
  write: (document: T, revision: string | undefined) => Promise<string>;
  reload: () => void;
  testId: string;
};

export function createDocumentSession<T>(options: SessionOptions<T>): {
  saver: Saver<T>;
  status: HTMLElement;
  /** the button: sends what is waiting, and says so when there is nothing to send */
  saveNow: () => void;
  /** empty until there is something to say */
  notice: HTMLElement;
  /** the document was closed or loaded again */
  stop: () => void;
} {
  const { base, ui, environment, projectKey, document, testId } = options;
  const status = h("output", { class: "dh-status", "data-testid": testId, "data-state": "saved" }, "Saved");
  const notice = h("div", { class: "dh-notice", "data-testid": "changed-elsewhere" });
  let asking = false;
  let dirty = false;
  /** when the last change reached the server, as the clock of the user shows it */
  let savedAt: string | null = null;

  const saver = createSaver<T>({
    revision: options.revision,
    write: options.write,
    after: (ms, run) => environment.after(ms, run),
    onStatus(next) {
      if (next.state === "saved") {
        savedAt = new Date().toLocaleTimeString();
      }
      status.textContent = next.state === "saved" ? `Saved at ${savedAt}` : statusText(next);
      status.dataset["state"] = next.state;
      const nowDirty = next.state !== "saved";
      if (nowDirty !== dirty) {
        dirty = nowDirty;
        base.emit(dirty ? "dirty" : "saved", { key: projectKey, document });
      }
      if (next.state === "conflict" && !asking) {
        asking = true;
        base.emit("conflict", { key: projectKey, document });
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
        base.emit("saved", { key: projectKey, document });
        giveUp();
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

  const giveUp = () => {
    // the change is given up on purpose, nobody has to be warned about it any more
    dirty = false;
    options.reload();
  };

  async function look(): Promise<void> {
    // a pending change will find out by itself when it is saved
    if (dirty || asking || notice.childElementCount > 0 || window.document.visibilityState === "hidden") {
      return;
    }
    const revision = saver.revision();
    const changed = await options.isChanged(revision ?? "").catch(() => false);
    // our own save may have finished while the question was on its way
    if (changed && !dirty && revision === saver.revision() && !base.destroyed()) {
      notice.append(
        h("span", {}, "This house was changed in another window."),
        ui.button({ testId: "notice-reload", label: "Reload", secondary: true, onClick: giveUp }),
      );
      notice.setAttribute("role", "alert");
    }
  }

  let cancelLook: (() => void) | null = null;
  const keepLooking = () => {
    cancelLook = environment.after(LOOK_EVERY_MS, () => {
      void look();
      keepLooking();
    });
  };
  keepLooking();
  window.addEventListener("focus", () => void look(), { signal: base.signal });

  const warn = (event: BeforeUnloadEvent) => {
    if (dirty) {
      event.preventDefault();
    }
  };
  window.addEventListener("beforeunload", warn, { signal: base.signal });
  base.onDestroy(() => {
    saver.stop();
    cancelLook?.();
  });
  return {
    saver,
    status,
    saveNow() {
      if (status.dataset["state"] === "saved") {
        ui.toast(
          savedAt
            ? `Nothing is waiting: your last change was saved at ${savedAt}`
            : "Nothing to save yet. Every change is saved by itself a second after you make it",
        );
        return;
      }
      void saver.flush();
    },
    notice,
    stop() {
      saver.stop();
      cancelLook?.();
    },
  };
}
