/*
 * Window for adding an icon: the SVG is pasted as text or taken from a file, and gets a name. Everything is checked while
 * it is written: whether it is an SVG, how it will look, and whether the name is free.
 */
import { sanitizeSvg } from "../core/sanitize-svg.ts";
import type { Ui } from "../ui/controls.ts";
import { h } from "../ui/dom.ts";

const ACCEPT = "image/svg+xml,image/png,image/jpeg,image/webp";
const ENDINGS: Record<string, string> = {
  "image/svg+xml": "svg",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};
const LONGEST = 60;

/** "Our Logo (new).svg" -> "our-logo-new" */
export const iconName = (text: string): string =>
  text
    .replace(/\.(?:svg|png|jpe?g|webp)$/i, "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, LONGEST);

/** taken: where a name is used already, null = it is free */
export function nameComplaint(text: string, takenBy: (name: string) => string | null): string | null {
  const name = iconName(text);
  if (name === "") {
    return text.trim() === "" ? "Give it a name" : "Use letters or digits";
  }
  const owner = takenBy(name);
  return owner === null ? null : `"${name}" is taken: ${owner}`;
}

export function openIconDialog(
  ui: Ui,
  takenBy: (name: string) => string | null,
  /** false = it was not saved, the window stays open */
  save: (path: string, file: Blob) => Promise<boolean>,
): void {
  /** a photo. An SVG is always in the text box */
  let photo: File | null = null;
  const name = ui.field({ testId: "icon-new-name", label: "Name", maxLength: 100 });
  const savedAs = h("output", { class: "dh-note dh-saved-as", "data-testid": "icon-new-saved-as" });
  const text = h("textarea", {
    id: "dh-icon-new-svg",
    rows: 8,
    placeholder: " ",
    spellcheck: "false",
    "data-testid": "icon-new-svg",
  });
  const textError = h("div", { class: "error", "data-testid": "icon-new-svg-error" });
  const textBox = h(
    "div",
    { class: "input-wrapper" },
    text,
    h("label", { for: text.id }, "SVG: paste it here"),
    textError,
  );
  const picture = h("img", { alt: "", "data-testid": "icon-new-preview" });
  const preview = h("div", { class: "dh-icon-preview" }, picture);
  const input = h("input", { type: "file", accept: ACCEPT, hidden: true, "data-testid": "icon-new-file" });
  let address = "";

  const cleaned = (): string | null => (text.value.trim() === "" ? null : sanitizeSvg(text.value.trim()));
  const show = (file: Blob | null) => {
    URL.revokeObjectURL(address);
    address = file ? URL.createObjectURL(file) : "";
    picture.hidden = file === null;
    if (file) {
      picture.src = address;
    }
  };

  /** quiet: nothing was written yet, so nothing is wrong yet */
  function check(quiet = false): boolean {
    const nameProblem = nameComplaint(name.input.value, takenBy);
    name.setError(quiet && name.input.value === "" ? null : nameProblem);
    const slug = iconName(name.input.value);
    savedAs.textContent = nameProblem === null && slug !== name.input.value ? `Saved as "${slug}"` : "";
    const svg = cleaned();
    const svgProblem =
      photo || svg !== null
        ? null
        : text.value.trim() === ""
          ? "Paste an SVG or choose a file"
          : "This is not a well-formed SVG";
    const shown = quiet || text.value.trim() === "" ? null : svgProblem;
    textError.textContent = shown ?? "";
    textBox.toggleAttribute("data-error", shown !== null);
    add.button.disabled = nameProblem !== null || svgProblem !== null;
    return !add.button.disabled;
  }

  const choose = ui.button({
    testId: "icon-new-choose",
    label: "Choose a file",
    secondary: true,
    onClick: () => input.click(),
  });
  const cancel = ui.button({
    testId: "icon-new-cancel",
    label: "Cancel",
    secondary: true,
    onClick: () => window_.close(),
  });
  const add = ui.button({
    testId: "icon-new-add",
    label: "Add icon",
    onClick: async () => {
      if (!check()) {
        return;
      }
      const file = photo ?? new Blob([cleaned() as string], { type: "image/svg+xml" });
      add.button.disabled = true;
      const path = `icons/${iconName(name.input.value)}.${ENDINGS[file.type]}`;
      if (await save(path, file)) {
        window_.close();
      } else {
        check();
      }
    },
  });

  name.input.addEventListener("input", () => void check());
  text.addEventListener("input", () => {
    photo = null;
    const svg = cleaned();
    show(svg === null ? null : new Blob([svg], { type: "image/svg+xml" }));
    check();
  });
  input.addEventListener("change", async () => {
    const [file] = input.files ?? [];
    input.value = "";
    if (!file) {
      return;
    }
    if (name.input.value.trim() === "") {
      name.input.value = iconName(file.name);
    }
    const isSvg = file.type === "image/svg+xml";
    photo = isSvg ? null : file;
    text.value = isSvg ? await file.text() : "";
    const svg = cleaned();
    show(isSvg ? (svg === null ? null : new Blob([svg], { type: "image/svg+xml" })) : file);
    check();
  });

  const window_ = ui.modal(
    "icon-new",
    "Add an icon",
    [
      h(
        "p",
        {},
        "It goes to the library of all projects. As soon as a house uses it, a copy is kept in the directory of that house.",
      ),
      name.element,
      savedAs,
      textBox,
      h("div", { class: "dh-icon-source" }, choose, preview, input),
    ],
    [cancel, add],
    () => show(null),
  );
  show(null);
  check(true);
  name.input.focus();
}
