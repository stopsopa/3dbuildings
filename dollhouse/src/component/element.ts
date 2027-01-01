/*
 * Custom elements are thin wrappers of create...() functions: connected -> create, disconnected -> destroy.
 * No shadow DOM. Registration is idempotent, so the same bundle may be on a page twice.
 *
 * Mounting waits one microtask, so properties set right after createElement() are seen.
 * Changing project-key or settings mounts again.
 */
import type { DollhouseSettings } from "../settings/settings.ts";

export type MountOptions = { projectKey?: string | undefined; settings?: string | DollhouseSettings | undefined };

/** address of a project, made from what the host gave: "/editor?project={key}" */
export const fillKey = (template: string, key: string): string => template.replaceAll("{key}", encodeURIComponent(key));

export type Handle = { ready: Promise<void>; destroy(): void };

export interface DollhouseElement<O extends MountOptions, H extends Handle> extends HTMLElement {
  projectKey: string | undefined;
  settings: string | DollhouseSettings | undefined;
  /** remaining mount options (config, design...), set before the element is connected */
  options: Partial<O>;
  readonly ready: Promise<void>;
  /** what create...() returned, null before mounting */
  readonly component: H | null;
}

/** methods: names of handle methods available directly on the element */
export function defineElement<O extends MountOptions, H extends Handle>(
  tag: string,
  create: (el: HTMLElement, options: O) => H,
  methods: readonly (keyof H & string)[],
): void {
  if (customElements.get(tag)) {
    return;
  }

  class Element extends HTMLElement implements DollhouseElement<O, H> {
    static observedAttributes = ["project-key", "settings"];
    options: Partial<O> = {};
    #settings: string | DollhouseSettings | undefined;
    #handle: H | null = null;
    #scheduled = false;
    #waiting: ((handle: H) => void)[] = [];

    get projectKey(): string | undefined {
      return this.getAttribute("project-key") ?? undefined;
    }

    set projectKey(key: string | undefined) {
      if (key === undefined) {
        this.removeAttribute("project-key");
      } else {
        this.setAttribute("project-key", key);
      }
    }

    get settings(): string | DollhouseSettings | undefined {
      return this.#settings ?? this.getAttribute("settings") ?? undefined;
    }

    set settings(settings: string | DollhouseSettings | undefined) {
      this.#settings = settings;
      this.#schedule();
    }

    get component(): H | null {
      return this.#handle;
    }

    get ready(): Promise<void> {
      if (this.#handle && !this.#scheduled) {
        return this.#handle.ready;
      }
      return new Promise((resolve) => {
        this.#waiting.push((handle) => resolve(handle.ready));
      });
    }

    connectedCallback(): void {
      this.#schedule();
    }

    disconnectedCallback(): void {
      this.#unmount();
    }

    attributeChangedCallback(_name: string, before: string | null, after: string | null): void {
      if (before !== after) {
        this.#schedule();
      }
    }

    #schedule(): void {
      if (this.#scheduled || !this.isConnected) {
        return;
      }
      this.#scheduled = true;
      queueMicrotask(() => {
        this.#scheduled = false;
        this.#unmount();
        if (this.isConnected) {
          const options = { ...this.options, projectKey: this.projectKey, settings: this.settings };
          const handle = create(this, options as unknown as O);
          this.#handle = handle;
          this.#waiting.splice(0).forEach((tell) => tell(handle));
        }
      });
    }

    #unmount(): void {
      this.#handle?.destroy();
      this.#handle = null;
    }
  }

  for (const method of methods) {
    Object.defineProperty(Element.prototype, method, {
      value(this: Element, ...args: unknown[]) {
        const handle = this.component;
        if (!handle) {
          throw new Error(`<${tag}>.${method}(): element is not mounted yet, await element.ready first`);
        }
        return (handle[method] as (...args: unknown[]) => unknown)(...args);
      },
    });
  }
  customElements.define(tag, Element);
}
