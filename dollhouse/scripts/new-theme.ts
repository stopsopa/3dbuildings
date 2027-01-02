/*
 * Starts a new style: a directory with everything a theme needs, as a copy of the surfaces of "generic" without its
 * textures. Its tests run at once and say what is missing, see src/themes/THEME_GUIDE.md.
 *
 *   node --env-file .env dollhouse/scripts/new-theme.ts nordic "Nordic"     makes src/themes/nordic/
 *   node --env-file .env dollhouse/scripts/new-theme.ts generic "x"         error: it exists
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const fail = (message: string): never => {
  console.error(`new-theme.ts error: ${message}`);
  process.exit(1);
};
const [id = "", label = ""] = process.argv.slice(2);
if (!/^[a-z][a-z0-9-]{1,40}$/.test(id)) {
  fail(`id has to be like "nordic" or "low-poly", got >${id}<`);
}
if (label.trim() === "") {
  fail('give it a name people read, like "Nordic", as the second argument');
}
const themes = fileURLToPath(new URL("../src/themes/", import.meta.url));
const directory = `${themes}${id}/`;
if (existsSync(directory)) {
  fail(`${directory} exists`);
}
const generic = await readFile(`${themes}generic/theme.ts`, "utf8");
const source = generic
  .replace(/^\/\*[\s\S]*?\*\//, `/*\n * ${label}: say here what makes this style different.\n */`)
  .replace('id: "generic"', `id: ${JSON.stringify(id)}`)
  .replace('label: "Generic"', `label: ${JSON.stringify(label)}`)
  .replace(/ texture: "[^"]+", repeatMeters: [\d.]+,/g, "");
await mkdir(directory, { recursive: true });
await writeFile(`${directory}theme.ts`, source);
await writeFile(`${directory}theme.test.ts`, await readFile(`${themes}generic/theme.test.ts`, "utf8"));
await writeFile(
  `${directory}ASSETS.md`,
  "# Files of this theme\n\n| name | source | licence |\n| ---- | ------ | ------- |\n",
);
console.log(`${directory} is there. Next: xx test:theme ${id}`);
