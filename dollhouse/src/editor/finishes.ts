/*
 * Form for what a wall, a floor or a ceiling looks like inside: colours of the palette or any other, patterns shown as
 * they look in the chosen colours, and a picture of one's own.
 */
import { DEFAULT_SECOND, PASTEL, WOOD } from "../core/interior/palette.ts";
import type { Finish, FloorFinish } from "../core/interior/patterns.ts";
import { lookAddress, surfaceOfFloor, surfaceOfWall, WALL_PATTERNS } from "../core/interior/patterns.ts";
import type { Ui } from "../ui/controls.ts";
import { h } from "../ui/dom.ts";

/** colour with usual ones beside it. Returned set(): shows what is chosen now */
export function colorField(
  ui: Ui,
  testId: string,
  label: string,
  presets: Readonly<Record<string, string>>,
  onPick: (color: string) => void,
): { element: HTMLElement; set: (color: string) => void } {
  const box = ui.toggle(testId, label, "color");
  box.input.addEventListener("input", () => onPick(box.input.value));
  const buttons = Object.entries(presets).map(([title, value]) => {
    const presetId = ui.addHelp(`${testId}-${title.toLowerCase().replaceAll(" ", "-")}`, {
      name: title,
      what: `${label} in this colour.`,
      how: "Click it.",
    });
    const button = h("button", {
      type: "button",
      "aria-label": title,
      "data-testid": presetId,
      interestfor: ui.tooltip(presetId, "left"),
    });
    button.style.backgroundColor = value;
    button.addEventListener("click", () => onPick(value));
    return { button, value };
  });
  return {
    element:
      buttons.length === 0
        ? box.element
        : h(
            "div",
            {},
            box.element,
            h("div", { class: "dh-presets no-gcp-css" }, ...buttons.map(({ button }) => button)),
          ),
    set(color) {
      box.input.value = color;
      buttons.forEach(({ button, value }) => button.setAttribute("aria-pressed", String(value === color)));
    },
  };
}

const PICTURES = "image/png,image/jpeg,image/webp";

/** button which asks for a picture. upload: puts it into the project and returns its key, null = it did not work */
export function pictureButton(
  ui: Ui,
  testId: string,
  label: string,
  upload: (file: File) => Promise<string | null>,
  onDone: (key: string) => void,
): HTMLElement {
  const input = h("input", { type: "file", accept: PICTURES, hidden: true, "data-testid": `${testId}-file` });
  input.addEventListener("change", () => {
    const [file] = input.files ?? [];
    input.value = "";
    if (file) {
      void upload(file).then((key) => key !== null && onDone(key));
    }
  });
  return h("div", {}, ui.button({ testId, label, secondary: true, tip: "left", onClick: () => input.click() }), input);
}

const sample = () => h("span", { class: "dh-swatch", "aria-hidden": "true" });
function paint(element: HTMLElement, { color, look }: { color: string; look?: string }, address: string | null): void {
  const found = address ?? (look === undefined ? null : lookAddress(look));
  // the picture has its colours already, and is multiplied with what is under it
  element.style.backgroundColor = found ? "#ffffff" : color;
  element.style.backgroundImage = found ? `url("${found}")` : "";
  element.style.backgroundSize = address ? "cover" : "32px";
}

const PATTERN_LABELS = {
  plain: "Plain",
  stripes: "Stripes",
  dots: "Dots",
  floral: "Flowers",
  geometric: "Diamonds",
  linen: "Linen",
} as const;

export function wallFinishForm(
  ui: Ui,
  onPick: (finish: Finish, name: string) => void,
  pictures: { upload: (file: File) => Promise<string | null>; addressOf: (key: string) => string | null },
): { elements: HTMLElement[]; set: (finish: Finish) => void } {
  let now: Finish = { color: PASTEL.Cream };
  const pick = (patch: { [K in keyof Finish]?: Finish[K] | undefined }, name: string) => {
    const next = Object.fromEntries(Object.entries({ ...now, ...patch }).filter(([, value]) => value !== undefined));
    onPick(next as Finish, name);
  };
  const samples = {
    plain: sample(),
    ...Object.fromEntries(WALL_PATTERNS.map((name) => [name, sample()])),
    image: sample(),
  };
  const pattern = ui.radios(
    "finish-pattern",
    "Wallpaper",
    [
      ...Object.entries(PATTERN_LABELS).map(([value, label]) => ({
        value,
        label,
        picture: (samples as Record<string, HTMLElement>)[value] as HTMLElement,
      })),
      { value: "image", label: "Own picture", picture: samples.image },
    ],
    (value) => {
      if (value === "image") {
        if (lastImage) {
          pick({ image: lastImage, pattern: undefined }, "pattern");
        } else {
          (own.querySelector("input") as HTMLInputElement).click();
          pattern.set(now.pattern ?? "plain");
        }
        return;
      }
      pick({ image: undefined, pattern: value === "plain" ? undefined : (value as Finish["pattern"]) }, "pattern");
    },
  );
  let lastImage: string | undefined;
  const color = colorField(ui, "finish-color", "Colour of walls", PASTEL, (value) => pick({ color: value }, "color"));
  const second = colorField(ui, "finish-second", "Second colour", PASTEL, (value) => pick({ second: value }, "second"));
  const scale = ui.field({
    testId: "finish-scale",
    label: "Size of the pattern",
    type: "number",
    min: 0.1,
    max: 10,
    step: 0.1,
  });
  scale.input.addEventListener("input", () => {
    const value = scale.input.valueAsNumber;
    const fine = value >= 0.1 && value <= 10;
    scale.setError(fine ? null : "0.1 to 10");
    if (fine) {
      pick({ scale: value }, "scale");
    }
  });
  const own = pictureButton(ui, "finish-picture", "Upload a picture", pictures.upload, (key) =>
    pick({ image: key, pattern: undefined, scale: 1 }, "picture"),
  );
  return {
    elements: [color.element, pattern.element, second.element, scale.element, own],
    set(finish) {
      now = finish;
      lastImage = finish.image ?? lastImage;
      const chosen = finish.image === undefined ? (finish.pattern ?? "plain") : "image";
      pattern.set(chosen);
      color.set(finish.color);
      second.set(finish.second ?? DEFAULT_SECOND);
      color.element.hidden = chosen === "image";
      second.element.hidden = chosen === "plain" || chosen === "image";
      scale.element.hidden = chosen === "plain";
      if (document.activeElement !== scale.input) {
        scale.input.value = String(finish.scale ?? 1);
      }
      const { pattern: _own, image: _none, ...colors } = finish;
      paint(samples.plain, { color: finish.color }, null);
      for (const name of WALL_PATTERNS) {
        paint(
          (samples as Record<string, HTMLElement>)[name] as HTMLElement,
          surfaceOfWall({ ...colors, pattern: name }),
          null,
        );
      }
      paint(samples.image, { color: "#ffffff" }, lastImage ? pictures.addressOf(lastImage) : null);
    },
  };
}

export function floorForm(
  ui: Ui,
  onPick: (floor: FloorFinish, name: string) => void,
): { elements: HTMLElement[]; set: (floor: FloorFinish) => void } {
  let now: FloorFinish = { type: "boards", color: WOOD.Oak };
  const samples = { boards: sample(), tiles: sample(), carpet: sample(), plain: sample() };
  const type = ui.radios(
    "floor-type",
    "Floor",
    [
      { value: "boards", label: "Boards", picture: samples.boards },
      { value: "tiles", label: "Tiles", picture: samples.tiles },
      { value: "carpet", label: "Carpet", picture: samples.carpet },
      { value: "plain", label: "Plain", picture: samples.plain },
    ],
    (value) => onPick({ ...now, type: value as FloorFinish["type"] }, "type"),
  );
  const color = colorField(ui, "floor-color", "Colour of the floor", { ...WOOD, ...PASTEL }, (value) =>
    onPick({ ...now, color: value }, "color"),
  );
  return {
    elements: [type.element, color.element],
    set(floor) {
      now = floor;
      type.set(floor.type);
      color.set(floor.color);
      for (const [name, element] of Object.entries(samples)) {
        paint(element, surfaceOfFloor({ type: name as FloorFinish["type"], color: floor.color }), null);
      }
    },
  };
}
