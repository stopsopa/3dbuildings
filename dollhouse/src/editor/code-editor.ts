/*
 * Text box of the "raw design" view: ace editor, bundled from vendor/ as a chunk of its own, loaded when the editor
 * opens. Nothing comes from a CDN and its background worker is off: validation is ours.
 */
export type CodeEditor = {
  getText(): string;
  /** does not call onInput */
  setText(text: string): void;
};

/** onInput: after every edit made by the user */
export type CreateCodeEditor = (host: HTMLElement, text: string, onInput: () => void) => Promise<CodeEditor>;

type AceElement = HTMLElement & { value: string; ready: Promise<unknown> };
type WindowWithAce = Window & {
  ace: {
    config: { setDefaultValue(path: string, name: string, value: unknown): void };
    require(module: "ace/lib/dom"): { useStrictCSP(strict: boolean): void };
  };
};

export const createAceCodeEditor: CreateCodeEditor = async (host, text, onInput) => {
  // ace first: mode and theme register themselves in it
  await import("../../vendor/ace/ace.js");
  await Promise.all([
    import("../../vendor/ace/mode-json.js"),
    import("../../vendor/ace/theme-idle_fingers.js"),
    import("../../vendor/ace/ext-searchbox.js"),
  ]);
  const { ace } = window as unknown as WindowWithAce;
  ace.config.setDefaultValue("session", "useWorker", false);
  // ace keeps its styles back until the first editor is made, the component copies them into its shadow root before that
  ace.require("ace/lib/dom").useStrictCSP(false);
  const { setDataMainAce } = await import("../../vendor/ace/ace-web-component.js");
  // required by the component but never loaded: ace is on the page already
  setDataMainAce("bundled");
  const element = document.createElement("ace-editor") as AceElement;
  element.setAttribute("lang", "json");
  element.setAttribute("tab-size", "2");
  element.dataset["testid"] = "editor-json";
  element.value = text;
  element.addEventListener("input", onInput);
  host.append(element);
  await element.ready;
  return {
    getText: () => element.value,
    setText(next) {
      element.value = next;
    },
  };
};
