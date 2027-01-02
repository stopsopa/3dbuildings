/*
 * Where the house is shown in the tuner: as big as there is room, or exactly as big as on a chosen screen. A screen
 * which does not fit is shown smaller, the house inside still believes it has all of it, so what is seen is what a
 * visitor gets there.
 */
import type { Environment, Size } from "../component/environment.ts";
import type { Ui } from "../ui/controls.ts";
import { h } from "../ui/dom.ts";
import { fitting } from "./geometry.ts";

const SCREENS = {
  "tuner-screen-fill": { label: "Fill", size: null },
  "tuner-screen-phone": { label: "Phone", size: { width: 390, height: 760 } },
  "tuner-screen-tablet": { label: "Tablet", size: { width: 820, height: 1100 } },
  "tuner-screen-laptop": { label: "Laptop", size: { width: 1280, height: 720 } },
  "tuner-screen-desktop": { label: "Desktop", size: { width: 1920, height: 1000 } },
} as const;
const [SMALLEST, BIGGEST] = [100, 5000];

export function createStage(ui: Ui, environment: Environment, content: HTMLElement[], onSize: () => void) {
  let wanted: Size | null = null;
  let room: Size = { width: 0, height: 0 };
  const device = h("div", { class: "dh-device", "data-testid": "tuner-device" }, ...content);
  const area = h("div", { class: "dh-stage" }, device);
  const note = h("output", { class: "dh-note", "data-testid": "tuner-device-note" });

  const buttons = Object.entries(SCREENS).map(([name, { label, size }]) => {
    const made = ui.button({
      testId: name,
      label,
      secondary: true,
      onClick: () => resize(size),
    });
    return { made, size };
  });
  const sides = (["width", "height"] as const).map((side) => {
    const testId = side === "width" ? "tuner-screen-width" : "tuner-screen-height";
    const field = ui.field({
      testId,
      label: side === "width" ? "Width" : "Height",
      type: "number",
      min: SMALLEST,
      max: BIGGEST,
      step: 10,
    });
    field.input.addEventListener("input", () => {
      const value = field.input.valueAsNumber;
      const fine = value >= SMALLEST && value <= BIGGEST;
      field.setError(fine ? null : `${SMALLEST} to ${BIGGEST}`);
      if (fine) {
        resize({ ...(wanted ?? { width: Math.round(room.width), height: Math.round(room.height) }), [side]: value });
      }
    });
    return { side, field };
  });
  const turn = ui.button({
    testId: "tuner-screen-turn",
    label: "Turn the screen",
    icon: "turn",
    secondary: true,
    onClick: () => wanted && resize({ width: wanted.height, height: wanted.width }),
  });

  function place(): void {
    const scale = wanted ? fitting(wanted, { width: room.width - 24, height: room.height - 24 }) : 1;
    device.style.width = wanted ? `${wanted.width}px` : "100%";
    device.style.height = wanted ? `${wanted.height}px` : "100%";
    device.style.transform = wanted ? `translate(-50%, -50%) scale(${scale})` : "";
    device.classList.toggle("dh-screen", wanted !== null);
    note.textContent = wanted && scale < 1 ? `shown at ${Math.round(scale * 100)} %` : "";
    for (const { made, size } of buttons) {
      const chosen = JSON.stringify(size) === JSON.stringify(wanted);
      made.button.classList.toggle("secondary", !chosen);
      made.button.setAttribute("aria-pressed", String(chosen));
    }
    for (const { side, field } of sides) {
      if (document.activeElement !== field.input) {
        field.input.value = String(Math.round((wanted ?? room)[side]));
      }
    }
    turn.button.disabled = wanted === null;
  }

  function resize(next: Size | null): void {
    wanted = next && { ...next };
    place();
    onSize();
  }

  const stop = environment.observeSize(area, (size) => {
    room = size;
    place();
  });
  place();
  return {
    element: area,
    bar: h(
      "div",
      { class: "dh-toolbar dh-screens gcp-small" },
      h("span", { class: "button-group" }, ...buttons.map(({ made }) => made)),
      ...sides.map(({ field }) => field.element),
      turn,
      note,
    ),
    /** pixels the house has */
    size: (): Size => wanted ?? room,
    /** shows how it is at this width */
    showWidth(width: number): void {
      const now = wanted ?? room;
      resize({ width, height: wanted ? now.height : Math.max(400, Math.round(Math.min(now.height, width * 2))) });
    },
    fill: () => resize(null),
    stop,
  };
}
