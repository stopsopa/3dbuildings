/*
 * Builtin elements by id, editor half. Never imported by the viewer.
 */
import type { ElementEditor } from "../plugin-api/editor.ts";
import { EDITORS } from "./editors.generated.ts";

const BY_ID = new Map(EDITORS.map((editor) => [editor.id, editor]));

export const findEditor = (id: string): ElementEditor | undefined => BY_ID.get(id);
