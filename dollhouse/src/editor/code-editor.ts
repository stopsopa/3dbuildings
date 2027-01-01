/*
 * Text box of the "raw design" view: ace editor, loaded when the editor opens.
 */
import { loadAce } from "../ui/ace.ts";

export type CodeEditor = {
  getText(): string;
  /** does not call onInput */
  setText(text: string): void;
};

/** onInput: after every edit made by the user */
export type CreateCodeEditor = (host: HTMLElement, text: string, onInput: () => void) => Promise<CodeEditor>;

type AceElement = HTMLElement & { value: string; ready: Promise<unknown> };
export const createAceCodeEditor: CreateCodeEditor = async (host, text, onInput) => {
  await loadAce();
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
