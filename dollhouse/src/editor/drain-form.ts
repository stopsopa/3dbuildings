/* Right side of the editor for a waste pipe: all of it, one dot, or one piece between two dots. */
import type { Design } from "../core/schema/types.ts";
import type { Ui } from "../ui/controls.ts";
import { h } from "../ui/dom.ts";
import type { BirdActions, NumberField } from "./bird-form.ts";
import { colorField } from "./finishes.ts";
import {
  drainName,
  findDrain,
  findPoint,
  findRun,
  resizeRuns,
  runsAt,
  updateDrain,
  updatePoint,
} from "./model/drain-commands.ts";
import type { Selection } from "./model/selection.ts";

export type ChosenDrain = Extract<Selection, { kind: "drain" }>;
export type DrainActions = {
  /** the next click on the house goes on from this dot */
  leadOn: () => void;
  /** in the middle of the chosen piece */
  bendRun: () => void;
  removeRun: () => void;
};
const COLORS = { Grey: "#8d9296", Black: "#2a2c2e", White: "#f1f0ec", Brown: "#6d4a35", Terracotta: "#b0623f" };
const SIZES = { min: 0.03, max: 0.4, step: 0.01 };

/** one which ends here may open into the wall, others do not care */
export const shapeOfDrain = (design: Design, { drainId, pointId }: ChosenDrain): string => {
  const drain = findDrain(design, drainId);
  return drain && pointId ? String(runsAt(drain, pointId).length > 2) : "";
};

export function drainForm(
  ui: Ui,
  { drainId, pointId, runId }: ChosenDrain,
  actions: DrainActions & Pick<BirdActions, "apply" | "current">,
  numberField: NumberField,
  follow: (fill: (inspected: { design: Design }) => void) => void,
): HTMLElement[] {
  const drainOf = (design: Design) => findDrain(design, drainId);
  const row = (...buttons: HTMLElement[]) => h("div", { class: "dh-bird-row gcp-small" }, ...buttons);
  const size = (label: string) =>
    numberField({
      ...{ testId: "drain-size", label, ...SIZES },
      read: ({ design }) => (findRun(drainOf(design), runId) ?? drainOf(design)?.runs[0])?.size,
      write: (design, value) => resizeRuns(design, drainId, runId, value as number),
    });
  const color = colorField(ui, "drain-color", "Colour", COLORS, (value) =>
    actions.apply(updateDrain(actions.current(), drainId, { color: value }), `drain-color-${drainId}`),
  );
  follow(({ design }) => color.set(drainOf(design)?.color ?? COLORS.Grey));
  const whole = [h("h2", {}, drainName(actions.current(), drainId)), color.element];

  if (runId !== undefined) {
    return [
      h("h2", {}, "This piece"),
      size("Thickness of this piece (m)"),
      row(
        ui.button({ testId: "drain-bend", label: "Add a dot", secondary: true, onClick: actions.bendRun }).button,
        ui.button({ testId: "drain-cut", label: "Take this piece away", secondary: true, onClick: actions.removeRun })
          .button,
      ),
      ...whole,
    ];
  }
  if (pointId !== undefined) {
    const number = (
      testId: string,
      label: string,
      limits: { min: number; max: number; step: number },
      name: "y" | "away",
    ) =>
      numberField({
        ...{ testId, label, ...limits },
        read: ({ design }) => findPoint(drainOf(design), pointId)?.[name],
        write: (design, value) => updatePoint(design, drainId, pointId, { [name]: value as number }),
      });
    const hole = ui.toggle("drain-hole", "Goes into the wall here", "checkbox");
    hole.input.addEventListener("input", () =>
      actions.apply(
        updatePoint(actions.current(), drainId, pointId, { hole: hole.input.checked }),
        `drain-hole-${pointId}`,
      ),
    );
    follow(({ design }) => (hole.input.checked = findPoint(drainOf(design), pointId)?.hole ?? false));
    return [
      h("h2", {}, "This dot"),
      row(
        ui.button({ testId: "drain-lead-on", label: "Lead on from here", secondary: true, onClick: actions.leadOn })
          .button,
      ),
      hole.element,
      number("drain-height", "Height (m)", { min: -5, max: 100, step: 0.05 }, "y"),
      number("drain-away", "Further from the wall (m)", { min: 0, max: 5, step: 0.05 }, "away"),
      ...whole,
    ];
  }
  return [...whole, size("Thickness of all of it (m)")];
}
