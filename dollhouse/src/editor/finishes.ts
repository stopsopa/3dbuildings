/*
 * Form for what a wall, a floor or a ceiling looks like inside: colours of the palette or any other, patterns shown as
 * they look in the chosen colours, and a picture of one's own.
 */
import { DEFAULT_SECOND, PASTEL, WOOD } from "../core/interior/palette.ts";
import type { FloorType, WallPattern } from "../core/interior/names.ts";
import { FLOOR_TYPES, WALL_PATTERNS } from "../core/interior/names.ts";
import type { Finish, FloorFinish, Surface } from "../core/interior/patterns.ts";
import { hasSecond, lookAddress, surfaceOfFloor, surfaceOfWall } from "../core/interior/patterns.ts";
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
const DRAWINGS = "image/svg+xml";

/** button which asks for a picture. upload: puts it into the project and returns its key, null = it did not work */
export function pictureButton(
  ui: Ui,
  testId: string,
  label: string,
  upload: (file: File) => Promise<string | null>,
  onDone: (key: string) => void,
  /** SVG too: for what is small and has to be sharp */
  drawings = false,
): HTMLElement {
  const accept = drawings ? `${DRAWINGS},${PICTURES}` : PICTURES;
  const input = h("input", { type: "file", accept, hidden: true, "data-testid": `${testId}-file` });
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

const SAMPLE_POINTS = 128;
const SAMPLE_SIZE = "64px";
const MOST_KEPT = 200;
/** look -> address of its picture */
const addresses = new Map<string, string | null>();
/** samples which wait for their picture. One after another, so dragging a colour stays smooth */
const waiting = new Map<HTMLElement, string>();
let timer: ReturnType<typeof setTimeout> | undefined;

function show(element: HTMLElement, address: string | null, size: string): void {
  // the picture has its colours already, and is multiplied with what is under it
  element.style.backgroundColor = "#ffffff";
  element.style.backgroundImage = address ? `url("${address}")` : "";
  element.style.backgroundSize = size;
}

function paintNext(): void {
  timer = undefined;
  const [next] = waiting;
  if (!next) {
    return;
  }
  const [element, look] = next;
  waiting.delete(element);
  if (addresses.size > MOST_KEPT) {
    addresses.clear();
  }
  const address = addresses.get(look) ?? lookAddress(look, SAMPLE_POINTS);
  addresses.set(look, address);
  show(element, address, SAMPLE_SIZE);
  timer = waiting.size > 0 ? setTimeout(paintNext) : undefined;
}

function paint(element: HTMLElement, { color, look }: Surface): void {
  waiting.delete(element);
  if (look === undefined) {
    show(element, null, "");
    element.style.backgroundColor = color;
    return;
  }
  const known = addresses.get(look);
  if (known) {
    show(element, known, SAMPLE_SIZE);
    return;
  }
  waiting.set(element, look);
  timer ??= setTimeout(paintNext, 60);
}

const LABELS: Record<WallPattern | FloorType, string> = {
  plain: "Plain",
  stripes: "Stripes",
  pinstripe: "Thin stripes",
  dots: "Dots",
  floral: "Flowers",
  leaves: "Leaves",
  geometric: "Diamonds",
  triangles: "Triangles",
  zigzag: "Zigzag",
  gingham: "Checks",
  plaid: "Tartan",
  scales: "Scales",
  stars: "Stars",
  hearts: "Hearts",
  linen: "Linen",
  panels: "Panelling",
  metro: "Metro tiles",
  brick: "Bricks",
  marble: "Marble",
  terrazzo: "Terrazzo",
  concrete: "Concrete",
  boards: "Boards",
  planks: "Planks",
  parquet: "Parquet",
  herringbone: "Herringbone",
  chevron: "Chevron",
  cork: "Cork",
  tiles: "Tiles",
  checkerboard: "Chessboard",
  hexagons: "Hexagons",
  mosaic: "Mosaic",
  slate: "Stone slabs",
  carpet: "Carpet",
  sisal: "Sisal",
};

/** what both forms work with. chosen: name of the pattern, also while a picture is shown in its place */
type Look = {
  chosen: string;
  color: string;
  second?: string | undefined;
  scale?: number | undefined;
  rotationDeg?: number | undefined;
  image?: string | undefined;
};
export type Pictures = { upload: (file: File) => Promise<string | null>; addressOf: (key: string) => string | null };
type Form<T> = { elements: HTMLElement[]; set: (value: T) => void };

const OWN = "image";

function lookForm(
  ui: Ui,
  about: {
    ids: { list: string; color: string; second: string; scale: string; direction?: string; picture: string };
    listLabel: string;
    colorLabel: string;
    names: readonly string[];
    presets: Readonly<Record<string, string>>;
    surfaceOf: (look: Look) => Surface;
  },
  onPick: (look: Look, name: string) => void,
  pictures: Pictures,
): Form<Look> {
  const { ids, names } = about;
  let now: Look = { chosen: names[0] as string, color: PASTEL.Cream };
  let lastImage: string | undefined;
  const pick = (patch: Partial<Look>, name: string) => onPick({ ...now, ...patch }, name);

  const samples = new Map([...names, OWN].map((name) => [name, sample()]));
  const list = ui.radios(
    ids.list,
    about.listLabel,
    [...samples].map(([value, picture]) => ({
      value,
      label: value === OWN ? "Own picture" : LABELS[value as FloorType],
      picture,
    })),
    (value) => {
      if (value !== OWN) {
        pick({ chosen: value, image: undefined }, "pattern");
      } else if (lastImage) {
        pick({ image: lastImage }, "pattern");
      } else {
        (own.querySelector("input") as HTMLInputElement).click();
        list.set(now.chosen);
      }
    },
    "tiles",
  );
  const color = colorField(ui, ids.color, about.colorLabel, about.presets, (value) => pick({ color: value }, "color"));
  const second = colorField(ui, ids.second, "Second colour", about.presets, (value) =>
    pick({ second: value }, "second"),
  );
  const scale = ui.field({
    testId: ids.scale,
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
  const direction = ids.direction
    ? ui.radios(
        ids.direction,
        "Direction",
        [0, 45, 90, 135].map((value) => ({ value: String(value), label: `${value}°` })),
        (value) => pick({ rotationDeg: Number(value) }, "direction"),
      )
    : null;
  const own = pictureButton(ui, ids.picture, "Upload a picture", pictures.upload, (key) =>
    pick({ image: key, scale: 1 }, "picture"),
  );
  return {
    elements: [
      list.element,
      color.element,
      second.element,
      scale.element,
      ...(direction ? [direction.element] : []),
      own,
    ],
    set(look) {
      now = look;
      lastImage = look.image ?? lastImage;
      const isPicture = look.image !== undefined;
      const isPlain = !isPicture && look.chosen === "plain";
      list.set(isPicture ? OWN : look.chosen);
      color.set(look.color);
      second.set(look.second ?? DEFAULT_SECOND);
      direction?.set(String(look.rotationDeg ?? 0));
      color.element.hidden = isPicture;
      second.element.hidden = isPicture || !hasSecond(look.chosen);
      scale.element.hidden = isPlain;
      if (direction) {
        direction.element.hidden = isPlain;
      }
      if (document.activeElement !== scale.input) {
        scale.input.value = String(look.scale ?? 1);
      }
      for (const name of names) {
        // always in the same size and direction, to compare them
        const shown = about.surfaceOf({ chosen: name, color: look.color, second: look.second });
        paint(samples.get(name) as HTMLElement, shown);
      }
      show(samples.get(OWN) as HTMLElement, lastImage ? pictures.addressOf(lastImage) : null, "cover");
    },
  };
}

/** without what is not set: a missing field is not stored */
const filled = <T extends object>(value: { [K in keyof T]: T[K] | undefined }): T =>
  Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;

const finishOf = ({ chosen, color, second, scale, image }: Look): Finish =>
  filled<Finish>({
    color,
    pattern: chosen === "plain" || image !== undefined ? undefined : (chosen as WallPattern),
    second,
    scale,
    image,
  });
const floorOf = ({ chosen, rotationDeg, ...rest }: Look): FloorFinish =>
  filled<FloorFinish>({
    type: chosen as FloorType,
    second: undefined,
    scale: undefined,
    image: undefined,
    ...rest,
    rotationDeg: rotationDeg === 0 ? undefined : rotationDeg,
  });

export function wallFinishForm(
  ui: Ui,
  onPick: (finish: Finish, name: string) => void,
  pictures: Pictures,
): Form<Finish> {
  const { elements, set } = lookForm(
    ui,
    {
      ids: {
        list: "finish-pattern",
        color: "finish-color",
        second: "finish-second",
        scale: "finish-scale",
        picture: "finish-picture",
      },
      listLabel: "Wallpaper",
      colorLabel: "Colour of walls",
      names: ["plain", ...WALL_PATTERNS],
      presets: PASTEL,
      surfaceOf: (look) => surfaceOfWall(finishOf(look)),
    },
    (look, name) => onPick(finishOf(look), name),
    pictures,
  );
  return { elements, set: ({ pattern = "plain", ...rest }) => set({ chosen: pattern, ...rest }) };
}

export function floorForm(
  ui: Ui,
  onPick: (floor: FloorFinish, name: string) => void,
  pictures: Pictures,
): Form<FloorFinish> {
  const { elements, set } = lookForm(
    ui,
    {
      ids: {
        list: "floor-type",
        color: "floor-color",
        second: "floor-second",
        scale: "floor-scale",
        direction: "floor-direction",
        picture: "floor-picture",
      },
      listLabel: "Made of",
      colorLabel: "Colour of the floor",
      names: FLOOR_TYPES,
      presets: { ...WOOD, ...PASTEL },
      surfaceOf: (look) => surfaceOfFloor(floorOf(look)),
    },
    (look, name) => onPick(floorOf(look), name),
    pictures,
  );
  return { elements, set: ({ type, ...rest }) => set({ chosen: type, ...rest }) };
}
