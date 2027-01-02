/* An element becomes another one of its kind: what both know stays as it was, the rest is as usual. */
import * as v from "valibot";

import type { Params } from "../../plugin-api/index.ts";
import { findEditor } from "../../plugins/editor-registry.ts";
import { findRuntime } from "../../plugins/registry.ts";

/** null = there is no such element */
export function paramsFor(type: string, before: Params): { params: Params; pluginVersion: number } | null {
  const [runtime, editor] = [findRuntime(type), findEditor(type)];
  if (!runtime || !editor) {
    return null;
  }
  const params = Object.fromEntries(
    Object.entries(runtime.defaults).map(([name, value]) => {
      const own = before[name];
      const isAllowed = own !== undefined && v.safeParse(editor.params, { ...runtime.defaults, [name]: own }).success;
      return [name, isAllowed ? own : value];
    }),
  );
  return { params, pluginVersion: runtime.version };
}
