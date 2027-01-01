/*
 * Repairs a design file: older format, outlines listed clockwise, missing or repeated ids. The same pass as import.
 *
 *   node --env-file .env dollhouse/scripts/repair.ts design.json            only says what would change
 *   node --env-file .env dollhouse/scripts/repair.ts design.json --write    and writes the file
 */
import { readFile, writeFile } from "node:fs/promises";

import { createRandomIds } from "../src/core/ids.ts";
import { repairDesign } from "../src/core/repair.ts";
import { canonicalizeDesign, stringifyDocument, validateDesign } from "../src/core/schema/index.ts";

const [file, ...flags] = process.argv.slice(2);
if (!file) {
  console.error("scripts/repair.ts error: give a path of design.json");
  process.exit(1);
}
const text = await readFile(file, "utf8");
const { design, changes } = repairDesign(JSON.parse(text), createRandomIds);
const validated = validateDesign(design);
console.log(changes.length > 0 ? changes.map((change) => `- ${change}`).join("\n") : "nothing to repair");
for (const { level, path, message } of validated.findings) {
  console.log(`${level}: ${path}: ${message}`);
}
if (!validated.ok) {
  process.exit(1);
}
if (flags.includes("--write")) {
  await writeFile(file, stringifyDocument(canonicalizeDesign(validated.value)));
  console.log(`written: ${file}`);
}
