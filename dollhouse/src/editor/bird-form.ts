/*
 * Right side of the editor for a bird: how it looks, when it comes, and what it does, one thing under another as it
 * happens. The chosen one is open and can be changed, under it stands what may come next.
 */
import type { Bird, BirdAction, Design } from "../core/schema/types.ts";
import { h } from "../ui/dom.ts";
import type { Ui } from "../ui/controls.ts";
import type { ActionType } from "./model/bird-commands.ts";
import {
  birdName,
  canRemoveStop,
  findAction,
  findBird,
  isPerch,
  pathOf,
  possibleAfter,
  updateAction,
  updateBird,
} from "./model/bird-commands.ts";
import type { BirdType } from "../viewer/birds/pigeon.ts";
import { COATS, typeOfCoat } from "../viewer/birds/pigeon.ts";
import type { Selection } from "./model/selection.ts";

export type ChosenBird = Extract<Selection, { kind: "bird" }>;
/** when each action begins and ends, seconds from when the bird comes */
export type BirdTimes = ReadonlyMap<string, { from: number; to: number }>;

export type BirdActions = {
  apply: (design: Design, merge: string) => void;
  current: () => Design;
  selectBird: (selection: ChosenBird) => void;
  addAction: (after: string, type: ActionType) => void;
  addStop: () => void;
  removeStop: () => void;
  /** from: id of an action, null = from the beginning. Playing it stops */
  playBird: (from: string | null) => void;
  birdState: () => { times: BirdTimes; playing: boolean; now: string | null };
};

export type NumberField = (options: {
  testId: string;
  label: string;
  min: number;
  max: number;
  step: number;
  optional?: boolean;
  read: (inspected: { design: Design }) => number | undefined;
  write: (design: Design, value: number | undefined) => Design;
}) => HTMLElement;

const TITLES: Record<ActionType, string> = {
  arrive: "Flies in",
  wait: "Waits",
  turn: "Turns",
  walk: "Walks",
  fly: "Flies on",
  leave: "Flies away",
};
const ADDED: Record<ActionType, string> = {
  arrive: "Fly in",
  wait: "Wait",
  turn: "Turn",
  walk: "Walk",
  fly: "Fly on",
  leave: "Fly away",
};
const TYPE_LABELS: Record<BirdType, string> = { pigeon: "Pigeon", crow: "Crow" };
const COAT_LABELS: Record<Bird["coat"], string> = {
  ...{ grey: "Grey", white: "White", brown: "Brown" },
  ...{ crow: "Black", "crow-hooded": "Hooded" },
};

const clock = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${Math.floor(seconds % 60)
    .toString()
    .padStart(2, "0")}`;

/** more than its name says */
function detailOf(action: BirdAction): string {
  switch (action.type) {
    case "wait":
      return `${Number(action.seconds.toFixed(1))} s`;
    case "turn":
      return `${Math.round(Math.abs(action.degrees))}° ${action.degrees < 0 ? "left" : "right"}`;
    default: {
      const count = action.path.length;
      return `${count} ${count === 1 ? "dot" : "dots"}`;
    }
  }
}

/** kind of the bird, ids and kinds of all actions: when they change the form is made again */
export const shapeOfBird = (design: Design, { birdId }: ChosenBird): string => {
  const bird = findBird(design, birdId);
  return bird ? [typeOfCoat(bird.coat), ...bird.actions.map(({ id, type }) => `${id}:${type}`)].join() : "";
};

export function birdForm(
  ui: Ui,
  chosen: ChosenBird,
  actions: BirdActions,
  numberField: NumberField,
  /** called with every change */
  follow: (fill: (inspected: { design: Design }) => void) => void,
): HTMLElement[] {
  const { birdId, actionId, stopId } = chosen;
  const birdOf = (design: Design) => findBird(design, birdId);
  const bird = birdOf(actions.current());
  if (!bird) {
    return [];
  }
  const field = (
    testId: string,
    label: string,
    limits: { min: number; max: number; step: number },
    name: "size" | "delaySec" | "againSec",
  ) =>
    numberField({
      ...{ testId, label, ...limits },
      read: ({ design }) => birdOf(design)?.[name],
      write: (design, value) => updateBird(design, birdId, { [name]: value as number }),
    });
  const ofAction = (
    testId: string,
    label: string,
    limits: { min: number; max: number; step: number },
    name: string,
    id: string,
  ) =>
    numberField({
      ...{ testId, label, ...limits },
      read: ({ design }) => (findAction(birdOf(design), id) as Record<string, number> | undefined)?.[name],
      write: (design, value) => updateAction(design, birdId, id, { [name]: value as number }),
    });

  const play = ui.button({
    ...{ testId: "bird-play", label: "Play", icon: "play", secondary: true },
    onClick: () => actions.playBird(null),
  });
  const title = h("h2", { class: "dh-bird-title" }, h("span", {}, birdName(actions.current(), bird)), play);

  const type = ui.radios(
    "bird-type",
    "Kind",
    Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label })),
    (value) =>
      actions.apply(
        updateBird(actions.current(), birdId, { coat: COATS[value as BirdType][0] }),
        `bird-type-${birdId}`,
      ),
  );
  follow(({ design }) => type.set(typeOfCoat(birdOf(design)?.coat ?? "grey")));
  const coat = ui.radios(
    "bird-coat",
    "Colour",
    COATS[typeOfCoat(bird.coat)].map((value) => ({ value, label: COAT_LABELS[value] })),
    (value) =>
      actions.apply(updateBird(actions.current(), birdId, { coat: value as Bird["coat"] }), `bird-coat-${birdId}`),
  );
  follow(({ design }) => coat.set(birdOf(design)?.coat ?? ""));
  // always there, always the last: how long until all of it begins again
  const last = h(
    "li",
    { class: "dh-bird-action dh-bird-last" },
    h(
      "div",
      { class: "dh-bird-head" },
      h("span", { class: "gcp-icon", "data-icon": "bird-wait", "aria-hidden": "true" }),
      h("strong", {}, "Waits, then all again"),
    ),
    field("bird-again-sec", "For how long (s)", { min: 0, max: 600, step: 1 }, "againSec"),
  );

  const openAction = (action: BirdAction): HTMLElement[] => {
    const path = pathOf(action);
    const stop = path.find(({ id }) => id === stopId);
    const isFlight = action.type === "arrive" || action.type === "fly" || action.type === "leave";
    return [
      ...(action.type === "wait"
        ? [ofAction("bird-seconds", "For how long (s)", { min: 0, max: 600, step: 0.5 }, "seconds", action.id)]
        : []),
      ...(action.type === "turn"
        ? [
            ofAction(
              "bird-degrees",
              "How far (°), minus = left",
              { min: -720, max: 720, step: 5 },
              "degrees",
              action.id,
            ),
            ofAction("bird-turning", "How fast (° in a second)", { min: 10, max: 720, step: 10 }, "speed", action.id),
          ]
        : []),
      ...(action.type === "walk"
        ? [ofAction("bird-speed", "How fast (m in a second)", { min: 0.05, max: 2, step: 0.05 }, "speed", action.id)]
        : []),
      ...(isFlight
        ? [ofAction("bird-step", "From dot to dot (s)", { min: 0.2, max: 20, step: 0.1 }, "stepSec", action.id)]
        : []),
      ...(stop && isFlight && !isPerch(action, stop.id)
        ? [
            numberField({
              ...{ testId: "bird-height", label: "Height of this dot (m)", min: 0, max: 100, step: 0.1 },
              read: ({ design }) => pathOf(findAction(birdOf(design), action.id)).find(({ id }) => id === stop.id)?.y,
              write: (design, value) =>
                updateAction(design, birdId, action.id, {
                  path: pathOf(findAction(birdOf(design), action.id)).map((one) =>
                    one.id === stop.id ? { ...one, y: value as number } : one,
                  ),
                }),
            }),
          ]
        : []),
      ...(path.length > 0
        ? [
            h(
              "div",
              { class: "dh-bird-row gcp-small" },
              ui.button({ testId: "bird-stop-add", label: "Add a dot", secondary: true, onClick: actions.addStop }),
              ...(stop && canRemoveStop(action)
                ? [
                    ui.button({
                      ...{ testId: "bird-stop-remove", label: "Remove this dot", secondary: true },
                      onClick: actions.removeStop,
                    }),
                  ]
                : []),
            ),
          ]
        : []),
    ];
  };

  const rows = bird.actions.map((action) => {
    const isOpen = action.id === actionId;
    const head = h(
      "div",
      {
        ...{ role: "button", tabindex: 0, class: "dh-bird-head" },
        ...{ "data-testid": `bird-action:${action.type}`, "data-action": action.id },
        "aria-expanded": String(isOpen),
      },
      h("span", { class: "gcp-icon", "data-icon": `bird-${action.type}`, "aria-hidden": "true" }),
      h("strong", {}, TITLES[action.type]),
      h("span", { class: "dh-bird-detail" }),
      h("span", { class: "dh-bird-time" }),
    );
    const open = () =>
      actions.selectBird({ kind: "bird", roomId: null, birdId, ...(isOpen ? {} : { actionId: action.id }) });
    head.addEventListener("click", open);
    head.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        open();
      }
    });
    const row = h("li", { class: isOpen ? "dh-bird-action dh-open" : "dh-bird-action" }, head);
    follow(({ design }) => {
      const now = findAction(birdOf(design), action.id);
      const { times, now: playing } = actions.birdState();
      const time = times.get(action.id);
      (head.children[2] as HTMLElement).textContent = now ? detailOf(now) : "";
      (head.children[3] as HTMLElement).textContent = time ? clock(time.from) : "";
      row.classList.toggle("dh-now", playing === action.id);
    });
    if (isOpen) {
      const next = possibleAfter(bird, action.id);
      row.append(
        h("div", { class: "dh-bird-open" }, ...openAction(action)),
        h(
          "div",
          { class: "dh-bird-row gcp-small" },
          ui.button({
            ...{ testId: "bird-play-from", label: "Play from here", secondary: true },
            onClick: () => actions.playBird(action.id),
          }),
        ),
        ...(next.length > 0
          ? [
              h(
                "div",
                { class: "dh-bird-next gcp-small" },
                h("span", {}, "Then:"),
                ...next.map((type) =>
                  ui.button({
                    ...{ testId: "bird-then", row: type, label: ADDED[type], secondary: true },
                    onClick: () => actions.addAction(action.id, type),
                  }),
                ),
              ),
            ]
          : []),
      );
    }
    return row;
  });
  follow(() => {
    const { playing } = actions.birdState();
    const icon = play.button.querySelector<HTMLElement>(".gcp-icon");
    play.button.setAttribute("aria-label", playing ? "Stop" : "Play");
    if (icon) {
      icon.dataset["icon"] = playing ? "stop" : "play";
    }
  });

  return [
    title,
    type.element,
    coat.element,
    field("bird-size", "Size (1 = as in life)", { min: 0.5, max: 5, step: 0.1 }, "size"),
    field("bird-delay", "Comes after (s)", { min: 0, max: 600, step: 0.5 }, "delaySec"),
    h("h2", {}, "What it does"),
    h("ol", { class: "dh-bird-actions", "data-testid": "bird-actions" }, ...rows, last),
  ];
}
