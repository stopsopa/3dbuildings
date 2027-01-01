/*
 * Rewrites approved results: scene reports and software-rendered pictures. Only after a change which was meant,
 * the diff is reviewed like code.
 *
 *   pnpm run golden:update
 */
import { mkdir, rm, writeFile } from "node:fs/promises";

import { APPROVED_PICTURES, makePictures, makeReports, reportFile, REPORTS } from "../tests/helpers/golden.ts";

for (const directory of [REPORTS, APPROVED_PICTURES]) {
  await rm(directory, { recursive: true, force: true });
  await mkdir(directory, { recursive: true });
}
const reports = makeReports();
for (const { key, text } of reports) {
  await writeFile(reportFile(key), text);
}
const pictures = makePictures();
for (const { file, png } of pictures) {
  await writeFile(new URL(file, APPROVED_PICTURES), png);
}
console.log(`${reports.length} reports and ${pictures.length} pictures approved, review the diff`);
