/*
 * Controls of the admin UI. Every control is created with a data-testid, and its tooltip (name, what, how) and shortcut
 * come from the registries under that id. A control without a help entry throws, so "every element has a tooltip" is
 * enforced in every test which mounts the component.
 *
 * Everything (tooltips, confirmations, modals, toasts) lives inside the root of the component and leaves with it.
 */
import "../../vendor/popover/modal.js";
import type { ModalElement } from "../../vendor/popover/modal.js";
import "../../vendor/popover/popover.js";
import "../../vendor/popover/toast.js";
import type { ToasterElement } from "../../vendor/popover/toast.js";
import { closePopover, h, openPopover } from "./dom.ts";
import { keybindingOf } from "./keybindings.ts";
import { enableNumberDragging } from "./numbers.ts";

export type Help = { name: string; what: string; how: string };
export type HelpRegistry = Record<string, Help>;

/** dragging a number: this many pixels sideways are one step. One pixel per step is too nervous */
const PIXELS_PER_STEP = 5;

/** ids of popovers must be unique on the whole page, and every bundle on it has its own copy of this counter */
const COPY = crypto.randomUUID().slice(0, 8);
let lastId = 0;
function uniqueId(prefix: string): string {
  lastId += 1;
  return `dh-${prefix}-${COPY}-${lastId}`;
}

type ButtonOptions = {
  testId: string;
  label: string;
  onClick: (button: HTMLButtonElement) => void;
  secondary?: boolean;
  danger?: boolean;
  /** name in gcp-css-icons.css: shown instead of the label, which is then read aloud only */
  icon?: string;
  /** where the tooltip goes */
  tip?: "left";
  /** tells apart the same button of many rows: added to data-testid after a colon */
  row?: string;
};

type LinkOptions = {
  testId: string;
  label: string;
  /** null = leads nowhere now, looks like a disabled button */
  href: string | null;
  secondary?: boolean;
  icon?: string;
  /** the label is read aloud only, as with buttons */
  iconOnly?: boolean;
  /** as in ButtonOptions */
  row?: string;
};

type FieldOptions = {
  testId: string;
  label: string;
  type?: "text" | "number";
  min?: number;
  max?: number;
  step?: number;
  maxLength?: number;
  helper?: string;
};

export type Field = {
  element: HTMLElement;
  input: HTMLInputElement;
  /** null = no error */
  setError(message: string | null): void;
};

export type Ui = ReturnType<typeof createUi>;

export function createUi(root: HTMLElement, help: HelpRegistry) {
  // one element per tooltip text, shared by all rows which use it
  const tips = new Map<string, string>();
  const added = new Map<string, Help>();
  const toaster = document.createElement("popover-toaster") as ToasterElement;
  // buttons of toasts have their own look
  toaster.classList.add("no-gcp-css");
  root.append(toaster);

  /** left: for controls of side panels, below it would cover the next field. No room there: css flips it */
  function tooltip(testId: string, place: "bottom" | "left" = "bottom"): string {
    const known = tips.get(testId);
    if (known) {
      return known;
    }
    const entry = added.get(testId) ?? help[testId];
    if (!entry) {
      throw new Error(`no help entry for data-testid "${testId}"`);
    }
    const id = uniqueId("tip");
    const card = h(
      "div",
      { id, popover: "hint", "data-popover": true, class: `${place} gcp-popover-card dh-tip` },
      h("strong", {}, entry.name),
      h("div", {}, entry.what),
      h("div", {}, entry.how),
    );
    card.addEventListener("toggle", (event) => {
      if ((event as ToggleEvent).newState === "open") {
        raiseKeyTips();
      }
    });
    closeWhenLeft(card);
    root.append(card);
    tips.set(testId, id);
    return id;
  }

  /**
   * A line of a list which was clicked is made again under the mouse. Then the browser tells nobody that the mouse has
   * left it, and its card would stay for ever. So while a card is open it is looked at where the mouse really is.
   */
  function closeWhenLeft(card: HTMLElement): void {
    const GRACE = 500;
    let leaving: ReturnType<typeof setTimeout> | undefined;
    const isHeld = () => {
      const owners = [...document.querySelectorAll(`[popovertarget="${card.id}"][data-popover-hover]`)];
      // others are opened by somebody else, who closes them too
      return (
        owners.length === 0 ||
        card.matches(":hover") ||
        owners.some((owner) => owner.matches(":hover, :focus-visible") || owner.querySelector(":focus-visible"))
      );
    };
    const look = () => {
      if (isHeld()) {
        clearTimeout(leaving);
        leaving = undefined;
        return;
      }
      leaving ??= setTimeout(() => {
        leaving = undefined;
        if (!isHeld()) {
          closePopover(card);
        }
      }, GRACE);
    };
    card.addEventListener("toggle", (event) => {
      clearTimeout(leaving);
      leaving = undefined;
      if ((event as ToggleEvent).newState === "open") {
        document.addEventListener("mousemove", look, { passive: true });
        look();
      } else {
        document.removeEventListener("mousemove", look);
      }
    });
  }

  /** what is opened last is on top: a shortcut shown already would be covered by the card, so it is opened again */
  function raiseKeyTips(): void {
    for (const tip of root.querySelectorAll<HTMLElement>(".keybinding-tip:popover-open")) {
      closePopover(tip);
      openPopover(tip, tip.previousElementSibling as HTMLElement);
    }
  }

  /** the browser tells nothing about a mouse over a disabled button, so the element around it listens */
  function explainDisabled(el: HTMLButtonElement | HTMLAnchorElement, around: HTMLElement, testId: string): void {
    const DELAY = 300;
    let waiting: ReturnType<typeof setTimeout> | undefined;
    let shown: HTMLElement | null = null;
    around.addEventListener("mouseenter", () => {
      waiting = setTimeout(() => {
        const disabled = el.matches(":disabled, [aria-disabled=true]");
        const card = disabled ? document.getElementById(tips.get(testId) ?? "") : null;
        if (card && around.isConnected) {
          openPopover(card, around);
          shown = card;
        }
      }, DELAY);
    });
    around.addEventListener("mouseleave", () => {
      clearTimeout(waiting);
      if (shown) {
        closePopover(shown);
        shown = null;
      }
    });
  }

  /** shortcut shown on hover. The tip stands beside the button, so it leaves together with it */
  function withKeybinding(button: HTMLButtonElement | HTMLAnchorElement, testId: string): HTMLElement {
    const keybinding = keybindingOf(testId);
    if (!keybinding) {
      return button;
    }
    button.setAttribute("data-keybinding", keybinding);
    const id = uniqueId("key");
    const wrap = h(
      "span",
      { class: "keybinding-wrap", popovertarget: id, popovertargetaction: "hide", "data-popover-hover": true },
      button,
    );
    // manual: it has to stand next to the tooltip, two hints would close each other
    const tip = h("span", { id, popover: "manual", "data-popover": true, class: "bottomright keybinding-tip" });
    return h("span", { class: "dh-key" }, wrap, tip);
  }

  function button(options: ButtonOptions): HTMLElement & { button: HTMLButtonElement } {
    const { testId, label, onClick, secondary, danger, icon, row } = options;
    const el = h(
      "button",
      {
        type: "button",
        "data-testid": row === undefined ? testId : `${testId}:${row}`,
        class: [secondary ? "secondary" : "", danger ? "gcp-error" : ""].join(" ").trim() || null,
        interestfor: tooltip(testId, options.tip),
        "aria-label": icon ? label : null,
      },
      icon ? h("span", { class: "gcp-icon", "data-icon": icon }) : label,
    );
    el.addEventListener("click", () => onClick(el));
    return Object.assign(withTips(el, testId), { button: el });
  }

  /** looks like a button, but leads to another address: it can be opened in a new tab, copied, seen before the click */
  function link({ testId, label, href, secondary, icon, iconOnly, row }: LinkOptions): HTMLElement {
    const el = h(
      "a",
      {
        href,
        "aria-disabled": href === null ? "true" : null,
        "data-testid": row === undefined ? testId : `${testId}:${row}`,
        class: secondary ? "gcp-css secondary" : "gcp-css",
        interestfor: tooltip(testId),
        "aria-label": iconOnly ? label : null,
      },
      icon ? h("span", { class: "gcp-icon", "data-icon": icon }) : null,
      iconOnly ? null : icon ? ` ${label}` : label,
    );
    return withTips(el, testId);
  }

  function withTips(el: HTMLButtonElement | HTMLAnchorElement, testId: string): HTMLElement {
    const keyed = withKeybinding(el, testId);
    const around = keyed === el ? h("span", { class: "dh-key" }, el) : keyed;
    explainDisabled(el, around, testId);
    return around;
  }

  function field(options: FieldOptions): Field {
    const { testId, label, type = "text", helper } = options;
    const id = uniqueId("field");
    if (type === "number") {
      enableNumberDragging();
    }
    const input = h("input", {
      "data-gcp-number": type === "number",
      "data-gcp-number-pixels": type === "number" ? PIXELS_PER_STEP : null,
      id,
      type,
      placeholder: " ",
      autocomplete: "off",
      "data-testid": testId,
      min: options.min,
      max: options.max,
      step: options.step,
      maxlength: options.maxLength,
    });
    const error = h("div", { class: "error", "data-testid": `${testId}-error` });
    const element = h(
      "div",
      {
        class: "input-wrapper",
        popovertarget: tooltip(testId, "left"),
        popovertargetaction: "hide",
        "data-popover-hover": "600:200",
      },
      input,
      h("label", { for: id }, label),
      error,
      helper ? h("div", { class: "helper-text" }, helper) : null,
    );
    return {
      element,
      input,
      setError(message) {
        error.textContent = message ?? "";
        element.toggleAttribute("data-error", message !== null);
        input.toggleAttribute("aria-invalid", message !== null);
      },
    };
  }

  function select(testId: string, label: string, choices: { value: string; label: string }[]): HTMLSelectElement {
    const id = uniqueId("field");
    return h(
      "select",
      { id, "data-testid": testId, "aria-label": label },
      ...choices.map((choice) => h("option", { value: choice.value }, choice.label)),
    );
  }

  /** help which is not known beforehand: params of elements bring their own. Returns the id */
  function addHelp(testId: string, entry: Help): string {
    const known = added.get(testId);
    added.set(testId, entry);
    // the same name may mean something else in another element
    const old = tips.get(testId);
    if (old && JSON.stringify(known) !== JSON.stringify(entry)) {
      document.getElementById(old)?.remove();
      tips.delete(testId);
    }
    return testId;
  }

  /** checkbox or colour with its label beside it */
  function toggle(
    testId: string,
    label: string,
    type: "checkbox" | "color",
  ): { element: HTMLElement; input: HTMLInputElement } {
    const id = uniqueId("field");
    const input = h("input", { id, type, "data-testid": testId });
    const element = h(
      "div",
      {
        class: "option-row",
        popovertarget: tooltip(testId, "left"),
        popovertargetaction: "hide",
        "data-popover-hover": "600:200",
      },
      h("div", {}, input),
      h("div", {}, h("label", { for: id }, label)),
    );
    return { element, input };
  }

  /** few choices, all visible: one click instead of two. For many use select(). With pictures: one under another */
  function radios(
    testId: string,
    label: string,
    choices: { value: string; label: string; picture?: HTMLElement }[],
    onPick: (value: string) => void,
    /** tiles: pictures side by side with the name under them, for long lists. badges: small ones, names only read aloud */
    look: "list" | "tiles" | "badges" = "list",
  ): { element: HTMLElement; set: (value: string) => void } {
    const name = uniqueId("radio");
    const inputs = choices.map(({ value }) => {
      const input = h("input", { type: "radio", name, value, "data-testid": `${testId}:${value}` });
      input.addEventListener("change", () => onPick(value));
      return input;
    });
    const element = h(
      "div",
      {
        class: [
          "dh-radios",
          ...(look === "badges"
            ? ["dh-tiles", "dh-badges"]
            : look === "tiles"
              ? ["dh-tiles"]
              : choices.some(({ picture }) => picture)
                ? ["dh-with-pictures"]
                : []),
        ].join(" "),
        role: "radiogroup",
        "aria-label": label,
        "data-testid": testId,
        popovertarget: tooltip(testId, "left"),
        popovertargetaction: "hide",
        "data-popover-hover": "600:200",
      },
      h("div", { class: "dh-radios-label" }, label),
      ...inputs.map((input, index) =>
        h("label", {}, input, choices[index]?.picture, h("span", { class: "dh-name" }, ` ${choices[index]?.label}`)),
      ),
    );
    return {
      element,
      set(value) {
        for (const input of inputs) {
          input.checked = input.value === value;
        }
      },
    };
  }

  /** wraps a select created above into the look of other fields */
  function selectField(el: HTMLSelectElement, label: string): HTMLElement {
    const testId = el.dataset["testid"] as string;
    return h(
      "div",
      {
        class: "input-wrapper",
        popovertarget: tooltip(testId, "left"),
        popovertargetaction: "hide",
        "data-popover-hover": "600:200",
      },
      el,
      h("label", { for: el.id }, label),
    );
  }

  /** small question next to the pressed button */
  function confirm(source: HTMLElement, question: string, yesLabel: string, onYes: () => void): void {
    const close = () => closePopover(box);
    const no = button({ testId: "confirm-no", label: "Cancel", secondary: true, onClick: close });
    const yes = button({
      testId: "confirm-yes",
      label: yesLabel,
      danger: true,
      onClick: () => {
        close();
        onYes();
      },
    });
    no.button.autofocus = true;
    const box = h(
      "div",
      { popover: "auto", "data-popover": true, class: "bottom dh-popconfirm", "data-testid": "popconfirm" },
      h("p", {}, question),
      h("div", { class: "dh-actions" }, no, yes),
    );
    box.addEventListener("toggle", (event) => {
      if ((event as ToggleEvent).newState === "closed") {
        box.remove();
      }
    });
    root.append(box);
    openPopover(box, source);
  }

  /** window over the page, removed after closing */
  function modal(
    testId: string,
    header: string,
    content: Node[],
    actions: Node[],
    onClosed?: () => void,
  ): { close(): void } {
    const el = document.createElement("popover-modal") as ModalElement;
    el.setAttribute("header", header);
    el.dataset["testid"] = testId;
    el.append(...content, h("div", { slot: "footer", class: "dh-actions" }, ...actions));
    el.addEventListener("toggle", (event) => {
      if (event.target === el && (event as ToggleEvent).newState === "closed") {
        el.remove();
        onClosed?.();
      }
    });
    root.append(el);
    el.show();
    return { close: () => el.close() };
  }

  return {
    button,
    link,
    field,
    select,
    selectField,
    toggle,
    radios,
    addHelp,
    withKeybinding,
    tooltip,
    confirm,
    modal,
    toast(message: string, intent: "success" | "warning" | "danger" | "none" = "none"): void {
      toaster.show({ message, intent });
    },
  };
}
