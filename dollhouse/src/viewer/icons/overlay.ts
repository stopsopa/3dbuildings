/*
 * Icons as the page has them: ordinary buttons above the picture, so they are sharp, can be reached with Tab and are
 * read aloud. Where each of them is and how it is shown is decided in layout.ts, here it is only applied:
 *
 * - moving an icon changes nothing but its transform
 * - one which cannot be seen is inert, its button stays, so the order of Tab never changes
 * - pictures are shown as <img> or as a mask: whatever is in an uploaded file, it cannot do anything
 */
import type { PlacedIcon } from "../../core/icons/icons.ts";
import { glyphAddress } from "../../core/icons/glyphs.ts";
import type { Icon } from "../../core/schema/types.ts";
import type { IconLayout, IconState } from "./layout.ts";

type Made = { button: HTMLButtonElement; text: string; shown: string };

/**
 * Picture of an icon, also for the form of the editor. A default one and an uploaded SVG are white shapes on the badge;
 * photos, and drawings which keep their colours, are painted: they are shown on white with a coloured ring.
 */
export function pictureOf(
  document: Document,
  { picture, ownColors }: Pick<Icon, "picture" | "ownColors">,
  uploaded: string | null,
): { element: HTMLElement | null; isPainted: boolean } {
  const builtIn = glyphAddress(picture);
  if (builtIn === null && uploaded !== null && isDrawing(uploaded) && !ownColors) {
    const shape = document.createElement("span");
    shape.className = "dh-icon-shape";
    shape.style.maskImage = `url("${encodeURI(decodeURI(uploaded)).replaceAll('"', "%22")}")`;
    return { element: shape, isPainted: false };
  }
  const address = builtIn ?? uploaded;
  if (address === null) {
    return { element: null, isPainted: builtIn === null };
  }
  const image = document.createElement("img");
  image.alt = "";
  image.draggable = false;
  image.src = address;
  return { element: image, isPainted: builtIn === null };
}

/** by the name of the file: only an SVG has a shape, a photo is a rectangle */
export const isDrawing = (address: string): boolean => /\.svg(?:$|[?#])/i.test(address);

export function createIconOverlay(document: Document, onPress: (icon: Icon) => void) {
  const element = document.createElement("div");
  // the editor and the tuner have a style for every button, these have their own
  element.className = "dh-icons no-gcp-css";
  element.dataset["testid"] = "icons";
  const menu = document.createElement("div");
  menu.className = "dh-icon-menu no-gcp-css";
  menu.popover = "auto";
  menu.dataset["testid"] = "icon-menu";
  menu.setAttribute("role", "group");
  menu.setAttribute("aria-label", "Icons");
  const buttons = new Map<string, Made>();
  const badges = new Map<string, HTMLButtonElement>();
  let icons = new Map<string, Icon>();

  const isMenuOpen = () => menu.matches(":popover-open");
  const closeMenu = () => {
    if (isMenuOpen()) {
      menu.hidePopover();
    }
  };

  function buttonWith(className: string, testId: string, press: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.dataset["testid"] = testId;
    button.addEventListener("click", press);
    return button;
  }

  function span(className: string, text = ""): HTMLSpanElement {
    const made = document.createElement("span");
    made.className = className;
    made.textContent = text;
    return made;
  }

  function dress(button: HTMLButtonElement, { picture, ownColors, color, label }: Icon, uploaded: string | null): void {
    const badge = span("dh-icon-badge");
    const { element: drawn, isPainted } = pictureOf(document, { picture, ownColors }, uploaded);
    badge.classList.toggle("dh-own", isPainted);
    if (color !== undefined) {
      badge.style.setProperty("--dh-icon-color", color);
    }
    if (drawn) {
      badge.append(drawn);
    }
    button.setAttribute("aria-label", label);
    const name = span("dh-icon-label", label);
    name.setAttribute("aria-hidden", "true");
    button.replaceChildren(badge, name);
  }

  function openMenu(ids: readonly string[], source: HTMLElement): void {
    menu.replaceChildren(
      ...ids.flatMap((id) => {
        const icon = icons.get(id);
        if (!icon) {
          return [];
        }
        const line = buttonWith("dh-icon-line", `icon-menu:${id}`, () => {
          closeMenu();
          onPress(icon);
        });
        line.textContent = icon.label;
        return [line];
      }),
    );
    if (!isMenuOpen()) {
      (menu.showPopover as (options?: { source: HTMLElement }) => void)({ source });
    }
  }

  const moveTo = (button: HTMLElement, x: number, y: number) => {
    button.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  };

  return {
    element,
    menu,
    /** somebody goes through them with the keyboard, or reads the list of a badge */
    isUsed: (): boolean => {
      const { activeElement } = document;
      return isMenuOpen() || (element.contains(activeElement) && activeElement?.matches(":focus-visible") === true);
    },
    setIcons(placed: readonly PlacedIcon[], addressOf: (key: string) => string | null): void {
      icons = new Map(placed.map(({ icon }) => [icon.id, icon]));
      for (const [id, { button }] of buttons) {
        if (!icons.has(id)) {
          button.remove();
          buttons.delete(id);
        }
      }
      let previous: Element | null = null;
      for (const [id, icon] of icons) {
        const uploaded = addressOf(icon.picture);
        const text = JSON.stringify([icon.picture, icon.ownColors, icon.color, icon.label, uploaded]);
        const made = buttons.get(id) ?? {
          button: buttonWith("dh-icon", `icon-${id}`, () => {
            const now = icons.get(id);
            if (now) {
              onPress(now);
            }
          }),
          text: "",
          shown: "",
        };
        if (made.text !== text) {
          dress(made.button, icon, uploaded);
          made.text = text;
        }
        buttons.set(id, made);
        // moving a button which is in its place would take the focus from it
        const next: Element | null = previous ? previous.nextElementSibling : element.firstElementChild;
        if (next !== made.button) {
          element.insertBefore(made.button, next);
        }
        previous = made.button;
      }
    },
    apply({ spots, groups }: IconLayout, iconSize: number, marked: string | null): void {
      element.style.setProperty("--dh-icon-size", `${iconSize}px`);
      for (const { id, x, y, state } of spots) {
        const made = buttons.get(id);
        if (!made) {
          continue;
        }
        const { button } = made;
        const away = state === "hidden" || state === "grouped";
        const shown: IconState | "marked" = id === marked && !away ? "marked" : state;
        if (!away) {
          moveTo(button, x, y);
        }
        if (made.shown !== shown) {
          made.shown = shown;
          button.dataset["state"] = shown;
          button.inert = away;
        }
      }
      const wanted = new Map(groups.map((group) => [group.ids[0] as string, group]));
      for (const [id, badge] of badges) {
        if (!wanted.has(id)) {
          badge.remove();
          badges.delete(id);
        }
      }
      for (const [id, { ids, x, y }] of wanted) {
        let badge = badges.get(id);
        if (!badge) {
          const made = buttonWith("dh-icon dh-icon-group", `icon-group-${id}`, () =>
            openMenu((made.dataset["ids"] ?? "").split(" "), made),
          );
          badge = made;
          badges.set(id, badge);
          element.append(badge);
        }
        if (badge.dataset["ids"] !== ids.join(" ")) {
          badge.dataset["ids"] = ids.join(" ");
          badge.setAttribute(
            "aria-label",
            `${ids.length} icons: ${ids.map((one) => icons.get(one)?.label).join(", ")}`,
          );
          badge.replaceChildren(span("dh-icon-badge", String(ids.length)));
        }
        moveTo(badge, x, y);
      }
      if (groups.length === 0) {
        closeMenu();
      }
    },
    focus(id: string): void {
      buttons.get(id)?.button.focus({ preventScroll: true });
    },
  };
}
