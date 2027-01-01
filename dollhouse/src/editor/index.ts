/*
 * Entry of the editor bundle: importing it registers <dollhouse-editor>.
 */
import "./editor.css";
import "../projects/projects.css";
import { defineDollhouseEditor } from "./editor.ts";

export { createDollhouseEditor } from "./editor.ts";
export type { DollhouseEditor, EditorOptions } from "./editor.ts";

defineDollhouseEditor();
