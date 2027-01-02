/*
 * Forms for an icon (label, picture, colour, event) and for the list of all events of the house. The order is the one of work: how it looks, what it is called,
 * what it sends.
 * An event is what a page listens to: renaming one here is a change for that page, so it happens only when the field is
 * left or Enter is pressed, never letter by letter.
 */
import { GLYPH_NAMES, isGlyph } from "../core/icons/glyphs.ts";
import type { Design, Icon } from "../core/schema/types.ts";
import type { Ui } from "../ui/controls.ts";
import { h } from "../ui/dom.ts";
import { isDrawing, pictureOf } from "../viewer/icons/overlay.ts";
import { colorField } from "./finishes.ts";
import { openIconDialog } from "./icon-dialog.ts";
import {
  addEvent,
  EVENT_NAME,
  removeEvent,
  renameEvent,
  sendersOf,
  setIconEvent,
  updateIcon,
} from "./model/icon-commands.ts";

/** strong ones: an icon has to be seen on any house, and its picture is white */
const ICON_COLORS = {
  Blue: "#1a73e8",
  Teal: "#00796b",
  Green: "#188038",
  Orange: "#c26401",
  Red: "#c5221f",
  Pink: "#b80672",
  Purple: "#7b3fc4",
  Graphite: "#3c4043",
};
const WRONG_NAME = "Letters, digits and . : _ - and a letter first, like kitchen.open";

type Actions = { apply: (design: Design, merge: string) => void; current: () => Design };
/** default set, icons for all projects and those of this one, as one list */
type IconSource = {
  addressOf: (key: string) => string | null;
  uploaded: () => string[];
  ownerOf: (name: string) => string | null;
  add: (fileName: string, file: Blob) => Promise<string | null>;
};
type Part = { elements: HTMLElement[]; show: (design: Design) => void };

/** called when the field is left or Enter is pressed, with something else than before */
function onDone(input: HTMLInputElement, done: () => void): void {
  input.addEventListener("change", done);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      input.blur();
    }
  });
}

export function iconForm(ui: Ui, iconId: string, actions: Actions, pictures: IconSource): Part {
  const iconOf = ({ icons }: Design) => icons.find(({ id }) => id === iconId);
  const change = (patch: Parameters<typeof updateIcon>[2], name: string) =>
    actions.apply(updateIcon(actions.current(), iconId, patch), `icon-${name}`);

  const label = ui.field({ testId: "icon-label", label: "Label", maxLength: 100 });
  label.input.addEventListener("input", () => {
    const empty = label.input.value.trim() === "";
    label.setError(empty ? "An icon needs a label, it is read aloud" : null);
    if (!empty) {
      change({ label: label.input.value }, "label");
    }
  });

  /** default ones, and all which were uploaded into this project: each can be used again */
  const choices = h("div", {});
  let badges = new Map<string, { badge: HTMLElement; address: string | null }>();
  let list: ReturnType<typeof ui.radios> | null = null;
  let offered = "";
  const offer = () => {
    const uploads = pictures.uploaded();
    const next = uploads.join();
    if (list && next === offered) {
      return;
    }
    offered = next;
    badges = new Map(
      [...GLYPH_NAMES, ...uploads].map((picture) => [
        picture,
        { badge: h("span", { class: "dh-badge", "aria-hidden": "true" }), address: pictures.addressOf(picture) },
      ]),
    );
    list = ui.radios(
      "icon-picture",
      "Picture",
      [...badges].map(([picture, { badge }]) => ({
        value: picture,
        label: picture
          .replace(/^icons\./, "")
          .replace(/^library\.(.*)\.[a-z]+$/, "$1")
          .replaceAll("-", " "),
        picture: badge,
      })),
      (value) => change({ picture: value, ownColors: undefined }, "picture"),
      "badges",
    );
    choices.replaceChildren(list.element);
  };
  const own = ui.button({
    testId: "icon-upload",
    label: "Add an icon",
    secondary: true,
    tip: "left",
    onClick: () =>
      openIconDialog(ui, pictures.ownerOf, async (fileName, file) => {
        const key = await pictures.add(fileName, file);
        if (key !== null) {
          change({ picture: key, ownColors: undefined }, "picture");
        }
        return key !== null;
      }),
  });
  const keeps = ui.toggle("icon-own-colors", "Keep the colours of the file", "checkbox");
  keeps.input.addEventListener("input", () => change({ ownColors: keeps.input.checked || undefined }, "own-colors"));

  /** usual ones first, then what other icons of this house have */
  const colors = h("div", {});
  let color: ReturnType<typeof colorField> | null = null;
  let palette = "";
  const offerColors = (design: Design) => {
    const usual: string[] = Object.values(ICON_COLORS);
    const used = [...new Set(design.icons.filter(({ id }) => id !== iconId).flatMap((icon) => icon.color ?? []))]
      .filter((value) => !usual.includes(value))
      .sort();
    if (color && palette === used.join()) {
      return;
    }
    palette = used.join();
    const all = { ...ICON_COLORS, ...Object.fromEntries(used.map((value) => [`Used ${value}`, value])) };
    color = colorField(ui, "icon-color", "Colour", all, (value) => change({ color: value }, "color"));
    colors.replaceChildren(color.element);
  };

  const names = h("datalist", { id: `dh-events-of-${iconId}` });
  const event = ui.field({ testId: "icon-event", label: "Event it sends", maxLength: 100 });
  event.input.setAttribute("list", names.id);
  onDone(event.input, () => {
    const name = event.input.value.trim();
    const fine = name === "" || EVENT_NAME.test(name);
    event.setError(fine ? null : WRONG_NAME);
    if (fine) {
      actions.apply(setIconEvent(actions.current(), iconId, name), `icon-event-${name}`);
    }
  });

  return {
    elements: [choices, own, keeps.element, colors, label.element, event.element, names],
    show(design) {
      const icon: Icon | undefined = iconOf(design);
      if (!icon) {
        return;
      }
      if (document.activeElement !== label.input) {
        label.input.value = icon.label;
        label.setError(null);
      }
      if (document.activeElement !== event.input) {
        event.input.value = icon.event ?? "";
        event.setError(null);
      }
      names.replaceChildren(...[...design.events].sort().map((name) => h("option", { value: name })));
      offer();
      offerColors(design);
      list?.set(icon.picture);
      const shown = icon.color ?? ICON_COLORS.Blue;
      color?.set(shown);
      const address = pictures.addressOf(icon.picture);
      keeps.element.hidden = isGlyph(icon.picture) || address === null || !isDrawing(address);
      keeps.input.checked = icon.ownColors === true;
      for (const [picture, one] of badges) {
        const ownColors = picture === icon.picture ? icon.ownColors : undefined;
        const { element, isPainted } = pictureOf(document, { picture, ownColors }, one.address);
        one.badge.style.setProperty("--dh-icon-color", shown);
        one.badge.classList.toggle("dh-painted", isPainted);
        one.badge.replaceChildren(...(element ? [element] : []));
      }
    },
  };
}

/** in a new tab, the house stays open */
function openGuide(ui: Ui, href: string): HTMLElement {
  const around = ui.link({ testId: "events-guide", label: "How to use them on a page", secondary: true, href });
  around.querySelector("a")?.setAttribute("target", "_blank");
  return around;
}

/** every name a page can listen to, with how many icons send it */
export function eventList(
  ui: Ui,
  actions: Actions,
  choose: (iconId: string) => void,
  /** address of the events explained, null = the server has no such thing */
  guide: string | null,
): Part {
  const list = h("ul", { class: "dh-events", "data-testid": "events" });
  const field = ui.field({ testId: "event-new", label: "New event", maxLength: 100 });
  const add = () => {
    const name = field.input.value.trim();
    const { events } = actions.current();
    const error = EVENT_NAME.test(name) ? (events.includes(name) ? "It is in the list already" : null) : WRONG_NAME;
    field.setError(error);
    if (!error) {
      field.input.value = "";
      actions.apply(addEvent(actions.current(), name), `event-add-${name}`);
    }
  };
  field.input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      add();
    }
  });
  let shown = "";

  function line(design: Design, name: string): HTMLElement {
    const senders = sendersOf(design, name);
    const input = h("input", {
      type: "text",
      value: name,
      "aria-label": `Event ${name}`,
      "data-testid": `event:${name}`,
    });
    input.value = name;
    onDone(input, () => {
      const next = input.value.trim();
      if (EVENT_NAME.test(next) && !actions.current().events.includes(next)) {
        actions.apply(renameEvent(actions.current(), name, next), `event-rename-${next}`);
        return;
      }
      if (next !== name) {
        ui.toast(EVENT_NAME.test(next) ? `"${next}" is in the list already` : WRONG_NAME, "warning");
      }
      input.value = name;
    });
    const remove = ui.button({
      testId: ui.addHelp(`event-delete:${name}`, {
        name: "Delete",
        what: `The house has no event "${name}" any more.`,
        how: "Click it. One which an icon sends stays.",
      }),
      label: "Delete",
      icon: "delete",
      secondary: true,
      tip: "left",
      onClick: (source) => {
        const using = sendersOf(actions.current(), name);
        if (using.length > 0) {
          ui.toast(`"${name}" is sent by: ${using.map(({ label }) => label).join(", ")}`, "warning");
          return;
        }
        ui.confirm(source, `Delete the event "${name}"?`, "Delete", () =>
          actions.apply(removeEvent(actions.current(), name), `event-delete-${name}`),
        );
      },
    });
    const icons = senders.map(({ id, label }) => {
      const go = h("button", { type: "button", class: "secondary", "data-testid": `event-icon:${id}` }, label);
      go.addEventListener("click", () => choose(id));
      return go;
    });
    return h(
      "li",
      {},
      h("div", { class: "dh-event gcp-small" }, h("div", { class: "input-wrapper" }, input), remove),
      h("div", { class: "dh-senders gcp-small" }, ...(icons.length > 0 ? icons : ["No icon sends it"])),
    );
  }

  return {
    elements: [
      list,
      field.element,
      ui.button({ testId: "event-add", label: "Add event", secondary: true, tip: "left", onClick: add }),
      ...(guide ? [openGuide(ui, guide)] : []),
    ],
    show(design) {
      const next = JSON.stringify([design.events, design.icons.map(({ id, label, event }) => [id, label, event])]);
      if (next !== shown) {
        shown = next;
        list.replaceChildren(...[...design.events].sort().map((name) => line(design, name)));
      }
    },
  };
}
