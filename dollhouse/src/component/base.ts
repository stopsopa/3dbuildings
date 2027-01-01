/*
 * What all components share after mounting: events, clean-up, and showing a failure inside the host element.
 * destroy() runs every registered clean-up once, aborts requests and empties the element. Safe to call twice.
 */
import { DollhouseApiError } from "../client/client.ts";

/** codes which are not errors of the component itself but came with a cause */
type Coded = { code?: unknown };

export type EventListenerFn = (event: CustomEvent) => void;

export type ComponentBase = {
  signal: AbortSignal;
  destroyed: () => boolean;
  emit(type: string, detail?: Record<string, unknown>): void;
  on(type: string, fn: EventListenerFn): void;
  off(type: string, fn: EventListenerFn): void;
  onDestroy(cleanup: () => void): void;
  /** component cannot work: message in the element + dollhouse:error */
  fail(error: unknown): void;
  destroy(): void;
};

export function createBase(el: HTMLElement, name: string): ComponentBase {
  const controller = new AbortController();
  const cleanups: (() => void)[] = [];
  const rootClass = `dh-${name}`;
  el.classList.add(rootClass);

  const base: ComponentBase = {
    signal: controller.signal,
    destroyed: () => controller.signal.aborted,
    emit(type, detail = {}) {
      el.dispatchEvent(new CustomEvent(`dollhouse:${type}`, { detail, bubbles: true }));
    },
    on(type, fn) {
      el.addEventListener(`dollhouse:${type}`, fn as EventListener, { signal: controller.signal });
    },
    off(type, fn) {
      el.removeEventListener(`dollhouse:${type}`, fn as EventListener);
    },
    onDestroy(cleanup) {
      cleanups.push(cleanup);
    },
    fail(error) {
      if (controller.signal.aborted) {
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      const code = (error as Coded | null)?.code;
      const box = document.createElement("pre");
      box.className = "dh-error";
      box.dataset["testid"] = `${name}-error`;
      box.setAttribute("role", "alert");
      box.textContent = message;
      el.append(box);
      base.emit("error", {
        code: typeof code === "string" ? code : "unexpected",
        message,
        ...(error instanceof DollhouseApiError && error.details !== undefined ? { details: error.details } : {}),
      });
    },
    destroy() {
      if (controller.signal.aborted) {
        return;
      }
      controller.abort();
      for (const cleanup of cleanups.reverse()) {
        cleanup();
      }
      el.replaceChildren();
      el.classList.remove(rootClass);
    },
  };
  return base;
}

/** runs the asynchronous start of a component. Failure is shown, announced, and rejects "ready" */
export function startComponent(base: ComponentBase, start: () => Promise<void>): Promise<void> {
  const ready = (async () => {
    try {
      await start();
    } catch (error) {
      base.fail(error);
      throw error;
    }
  })();
  // a host which does not look at "ready" gets dollhouse:error, not an unhandled rejection
  ready.catch(() => {});
  return ready;
}
