/*
 * Fields of the tuner. Each one is bound to a value of the config by its path, fills itself, and says where the value
 * comes from: one changed for this house has a button which gives it back, one of all houses says so.
 */
import type { Ui } from "../ui/controls.ts";
import { h } from "../ui/dom.ts";
import type { ConfigModel } from "./model.ts";

type Range = { min: number; max: number };

export function createFields(ui: Ui, model: ConfigModel) {
  const fills: (() => void)[] = [];
  const show = () => fills.forEach((fill) => fill());

  const set = (path: string, value: unknown) => {
    model.set({ [path]: value });
    show();
  };

  /** the field with its origin beside it */
  function withSource(testId: string, label: string, path: string, field: HTMLElement): HTMLElement {
    const back = ui.button({
      testId: ui.addHelp(`${testId}-back`, {
        name: "Back to inherited",
        what: `"${label}" was changed here. Without that it is as for all houses, or as on all sizes.`,
        how: "Click it: the value set here is forgotten.",
      }),
      label: "Back to inherited",
      icon: "undo",
      secondary: true,
      tip: "left",
      onClick: () => {
        model.unset(path);
        show();
      },
    });
    const from = h("span", { class: "dh-from", "data-testid": `${testId}-from` });
    fills.push(() => {
      const source = model.sourceOf(path);
      back.hidden = source !== "own";
      from.textContent = {
        own: "",
        builtin: "",
        house: "as on all sizes",
        settings: "as all houses",
        theme: "as the style",
      }[source];
    });
    return h("div", { class: "dh-field gcp-small" }, field, back, from);
  }

  return {
    show,
    /** anything which has to follow the values */
    onShow: (fill: () => void): void => void fills.push(fill),
    number(options: {
      path: string;
      testId: string;
      label: string;
      range: () => Range;
      step: number;
      /** a bar to pull as well: for what is found by looking, not by knowing the number */
      slider?: boolean;
    }): HTMLElement {
      const { path, testId, label, range, step, slider } = options;
      const first = range();
      const { element, input, setError } = ui.field({ testId, label, type: "number", ...first, step });
      const bar = slider
        ? h("input", { type: "range", class: "dh-slider", "aria-label": label, "data-testid": `${testId}-bar`, step })
        : null;
      const take = (from: HTMLInputElement) => {
        const { min, max } = range();
        const value = from.valueAsNumber;
        const inRange = value >= min && value <= max;
        setError(inRange ? null : `${min} to ${max}`);
        if (inRange) {
          set(path, value);
        }
      };
      // "input" comes all the time while the number is dragged, so the house follows
      input.addEventListener("input", () => take(input));
      bar?.addEventListener("input", () => take(bar));
      fills.push(() => {
        const { min, max } = range();
        const value = String(model.read(path));
        for (const one of [input, ...(bar ? [bar] : [])]) {
          one.min = String(min);
          one.max = String(max);
          if (document.activeElement !== one) {
            one.value = value;
          }
        }
        if (document.activeElement !== input) {
          setError(null);
        }
      });
      const field = bar ? h("div", {}, element, bar) : element;
      return withSource(testId, label, path, field);
    },
    /** found by looking: a bar to pull, the number is only shown */
    bar(options: {
      path: string;
      testId: string;
      label: string;
      range: () => Range;
      step: number;
      shown: (value: number) => string;
    }) {
      const { path, testId, label, range, step, shown } = options;
      const { min, max } = range();
      const input = h("input", {
        type: "range",
        class: "dh-slider",
        "data-testid": testId,
        "aria-label": label,
        min,
        max,
        step,
      });
      const now = h("output", {});
      input.addEventListener("input", () => set(path, input.valueAsNumber));
      fills.push(() => {
        input.value = String(model.read(path));
        now.textContent = shown(model.read(path) as number);
      });
      const field = h(
        "div",
        {
          class: "dh-bar",
          popovertarget: ui.tooltip(testId, "left"),
          popovertargetaction: "hide",
          "data-popover-hover": "600:200",
        },
        h("span", {}, label),
        now,
        input,
      );
      return withSource(testId, label, path, field);
    },
    toggle(
      path: string,
      testId: string,
      label: string,
      values: { on: unknown; off: unknown } = { on: true, off: false },
    ) {
      const { element, input } = ui.toggle(testId, label, "checkbox");
      input.addEventListener("input", () => set(path, input.checked ? values.on : values.off));
      fills.push(() => (input.checked = model.read(path) === values.on));
      return withSource(testId, label, path, element);
    },
    radios(
      path: string,
      testId: string,
      label: string,
      choices: Record<string, string>,
      /** what has to change together with it */
      also: (value: string) => Record<string, unknown> = () => ({}),
      pictures: Record<string, HTMLElement> = {},
    ): HTMLElement {
      const group = ui.radios(
        testId,
        label,
        Object.entries(choices).map(([value, text]) => {
          const picture = pictures[value];
          return { value, label: text, ...(picture ? { picture } : {}) };
        }),
        (value) => {
          model.set({ ...also(value), [path]: value });
          show();
        },
        Object.keys(pictures).length > 0 ? "tiles" : undefined,
      );
      fills.push(() => group.set(String(model.read(path))));
      return withSource(testId, label, path, group.element);
    },
    color(path: string, testId: string, label: string): HTMLElement {
      const { element, input } = ui.toggle(testId, label, "color");
      input.addEventListener("input", () => set(path, input.value));
      fills.push(() => {
        const value = String(model.read(path));
        input.value = value.startsWith("#") ? value : input.value;
      });
      return withSource(testId, label, path, element);
    },
    /** a colour, or words in place of one */
    colorOr(path: string, testId: string, label: string, words: Record<string, string>, first: string): HTMLElement {
      const OWN = "own";
      const group = ui.radios(
        testId,
        label,
        [...Object.entries(words), [OWN, "Own colour"]].map(([value, text]) => ({
          value: value as string,
          label: text as string,
        })),
        (value) => set(path, value === OWN ? last : value),
      );
      const picker = h("input", {
        type: "color",
        "aria-label": `${label}: own colour`,
        "data-testid": `${testId}-own`,
      });
      let last = first;
      picker.addEventListener("input", () => set(path, picker.value));
      fills.push(() => {
        const value = String(model.read(path));
        const isColor = value.startsWith("#");
        last = isColor ? value : last;
        group.set(isColor ? OWN : value);
        picker.hidden = !isColor;
        picker.value = last;
      });
      return withSource(testId, label, path, h("div", { class: "dh-color-or" }, group.element, picker));
    },
  };
}
