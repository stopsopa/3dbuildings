/*
 * Pictures of all fixtures for looking, drawn without a browser into tests/__renders__ (not committed).
 *
 *   pnpm run renders
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { makePictures } from "../tests/helpers/golden.ts";

const OUT = new URL("../tests/__renders__/", import.meta.url);

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
const pictures = makePictures();
for (const { file, png } of pictures) {
  await writeFile(new URL(file, OUT), png);
}
console.log(`${pictures.length} pictures in ${fileURLToPath(OUT)}`);
