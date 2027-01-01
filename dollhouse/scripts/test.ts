/*
 * Runs node tests. The same tests at three speeds, only the number of random houses differs.
 *
 *   pnpm test                       everything, few random houses
 *   pnpm run test:full              more random houses (part of pnpm run verify)
 *   pnpm run test:deep              very many (nightly)
 *   pnpm test saver                 only test files with "saver" in their path
 *   pnpm test src/plugins           only tests of plugins
 */
import { spawnSync } from "node:child_process";
import { globSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SEEDS: Record<string, number> = { quick: 25, full: 300, deep: 5000 };

const [speed = "quick", filter = ""] = process.argv.slice(2);
const seeds = SEEDS[speed];
if (seeds === undefined) {
  console.error(`scripts/test.ts error: unknown speed >${speed}<, expected ${Object.keys(SEEDS).join(", ")}`);
  process.exit(1);
}
const cwd = fileURLToPath(new URL("../../", import.meta.url));
const files = globSync("dollhouse/{src,tools,scripts,tests}/**/*.test.ts", { cwd })
  .filter((file) => file.includes(filter))
  .sort();
if (files.length === 0) {
  console.log(`no tests match >${filter}<`);
  process.exit(0);
}
const { status } = spawnSync(process.execPath, ["--test", ...files], {
  cwd,
  stdio: "inherit",
  env: { ...process.env, DOLLHOUSE_FUZZ_SEEDS: process.env["DOLLHOUSE_FUZZ_SEEDS"] ?? String(seeds) },
});
process.exit(status ?? 1);
