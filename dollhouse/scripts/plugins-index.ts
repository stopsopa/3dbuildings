/*
 * Writes the two registries of builtin elements from what is in src/plugins. Nobody edits them by hand, so elements can
 * be added side by side without touching a shared file. A test fails when they are not up to date.
 *
 *   pnpm run plugins:index
 */
import { globSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import * as prettier from "prettier";

const DIRECTORY = fileURLToPath(new URL("../src/plugins/", import.meta.url));

export async function makeRegistries(): Promise<Record<string, string>> {
  const make = async (half: "runtime" | "editor", type: string, from: string) => {
    const files = globSync(`*/*/${half}.ts`, { cwd: DIRECTORY }).sort();
    const names = files.map((file) => file.replace(/[^a-z]+(.)/g, (_all, next: string) => next.toUpperCase()));
    const source = `/* GENERATED from the directories beside it: pnpm run plugins:index */
import type { ${type} } from "../plugin-api/${from}.ts";
${files.map((file, index) => `import ${names[index]} from "./${file}";`).join("\n")}

export const ${half.toUpperCase()}S: readonly ${type}[] = [${names.join(", ")}];
`;
    return prettier.format(source, { parser: "typescript", printWidth: 120 });
  };
  return {
    "runtimes.generated.ts": await make("runtime", "Runtime", "index"),
    "editors.generated.ts": await make("editor", "ElementEditor", "editor"),
  };
}

if (import.meta.main) {
  for (const [file, text] of Object.entries(await makeRegistries())) {
    await writeFile(`${DIRECTORY}${file}`, text);
    console.log(`src/plugins/${file} written`);
  }
}
