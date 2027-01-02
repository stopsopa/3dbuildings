/*
 * Puts the default set of icons (src/core/icons/default/*.svg) into a module, so they come with the code of the viewer
 * and cost no request. Files are cleaned like uploaded ones. A test fails when the module is not up to date.
 *
 *   pnpm run icons:index
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import * as prettier from "prettier";

import { sanitizeSvg } from "../src/core/sanitize-svg.ts";

const DIRECTORY = fileURLToPath(new URL("../src/core/icons/", import.meta.url));

export async function makeGlyphs(): Promise<string> {
  const files = (await readdir(`${DIRECTORY}default`)).filter((file) => file.endsWith(".svg")).sort();
  const lines = await Promise.all(
    files.map(async (file) => {
      const clean = sanitizeSvg(await readFile(`${DIRECTORY}default/${file}`, "utf8"));
      const name = file.slice(0, -".svg".length);
      if (clean === null || !/^[a-z][a-z0-9-]*$/.test(name)) {
        throw new Error(
          `scripts/icons-index.ts error: default/${file} is not a well-formed SVG, or its name is not like "front-door.svg"`,
        );
      }
      return `${JSON.stringify(name)}: ${JSON.stringify(clean.trim().replace(/>\s+</g, "><"))},`;
    }),
  );
  const source = `/* GENERATED from default/*.svg: pnpm run icons:index */\nexport const GLYPHS = {\n${lines.join("\n")}\n} as const;\n`;
  return prettier.format(source, { parser: "typescript", printWidth: 120 });
}

if (import.meta.main) {
  await writeFile(`${DIRECTORY}glyphs.generated.ts`, await makeGlyphs());
  console.log("src/core/icons/glyphs.generated.ts written");
}
