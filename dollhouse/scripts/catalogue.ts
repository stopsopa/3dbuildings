/*
 * "xx catalogue": every planned element and theme from catalogue.plan.json against what exists on disk.
 *
 *   pnpm run catalogue
 */
import { existsSync, readFileSync } from "node:fs";

type Planned = { kind: string; id: string; name: string; reference?: true };
type Plan = { elements: Planned[]; themes: { id: string; name: string }[] };

const ROOT = new URL("../", import.meta.url);
const plan = JSON.parse(readFileSync(new URL("catalogue.plan.json", ROOT), "utf8")) as Plan;
const state = (path: string) => (existsSync(new URL(path, ROOT)) ? "done" : "missing");

const elements = plan.elements.map(({ kind, id, name, reference }) => ({
  kind,
  id,
  name,
  reference: reference ? "yes" : "",
  // "door.panel" -> src/plugins/door/panel/
  state: state(`src/plugins/${id.replace(".", "/")}/runtime.ts`),
}));
const themes = plan.themes.map(({ id, name }) => ({ id, name, state: state(`src/themes/${id}/theme.ts`) }));

console.table(elements);
console.table(themes);
const done = [...elements, ...themes].filter((item) => item.state === "done").length;
console.log(`${done} of ${elements.length + themes.length} done`);
