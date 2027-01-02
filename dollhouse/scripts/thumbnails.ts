/*
 * Small pictures of styles for the list in the tuner. They are drawn by the real viewer in the browser of the e2e
 * container: this script only takes what it left there and makes it small.
 *
 *   pnpm run e2e "styles:"                                     draws them
 *   node --env-file .env dollhouse/scripts/thumbnails.ts       writes src/themes/<id>/thumbnail.webp
 */
import { globSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const pictures = globSync("tests/e2e/.artifacts/results/*/style-*.png", { cwd: ROOT });
if (pictures.length === 0) {
  console.error('thumbnails.ts error: no pictures, run first: pnpm run e2e "styles:"');
  process.exit(1);
}
for (const picture of pictures) {
  const id = basename(picture, ".png").replace("style-", "");
  await sharp(ROOT + picture)
    .resize(320, 200, { fit: "cover" })
    .webp({ quality: 82 })
    .toFile(`${ROOT}src/themes/${id}/thumbnail.webp`);
  console.log(`${id}/thumbnail.webp written`);
}
