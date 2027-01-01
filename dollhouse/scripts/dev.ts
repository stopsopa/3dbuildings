/*
 * "xx dev": builds, starts the example app and builds again after every save in src/ or vendor/. Reload the page to see
 * the change. Changes of server code need a restart.
 *
 *   pnpm run dev
 */
import { watch } from "node:fs";
import { fileURLToPath } from "node:url";
import { styleText } from "node:util";

import { readEnv, startExampleApp } from "../src/example/server.ts";
import { build } from "./build.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SETTLE_MS = 80;

const say = (format: Parameters<typeof styleText>[0], text: string) => styleText(format, text);

/** every step is announced before it starts: when something hangs, the last line says what */
async function step<T>(name: string, work: () => Promise<T>): Promise<T> {
  process.stdout.write(`  ${name} ... `);
  const start = performance.now();
  try {
    const result = await work();
    console.log(say("green", `done in ${Math.round(performance.now() - start)} ms`));
    return result;
  } catch (error) {
    console.log(say("red", "failed"));
    const taken = (error as NodeJS.ErrnoException).code === "EADDRINUSE";
    const hint = "port is taken, another xx dev is probably running. Stop it or change DOLLHOUSE_PORT in .env";
    console.error(`\nscripts/dev.ts error: ${taken ? hint : (error as Error).message}`);
    process.exit(1);
  }
}

console.log();
await step("building", () => build());
const { url } = await step("starting server", async () => startExampleApp(readEnv(process.env)));

let timer: NodeJS.Timeout | undefined;
let building = Promise.resolve();

function rebuild(): void {
  building = building.then(async () => {
    const start = performance.now();
    try {
      await build();
      console.log(`built in ${Math.round(performance.now() - start)} ms`);
    } catch {
      // esbuild has already printed what is wrong, the next save tries again
    }
  });
}

for (const directory of ["src", "vendor"]) {
  watch(`${ROOT}${directory}`, { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(rebuild, SETTLE_MS);
  });
}

const PAGES = [
  ["Projects", "/", "start here: open, duplicate, rename, delete (asks twice)"],
  ["Editor", "/editor?project=example-family-house", "change a number in the JSON, the house follows and saves itself"],
  ["Tuner", "/tuner?project=example-family-house", 'turn the house, press "Use current view as start"'],
  ["Viewer", "/viewer?project=example-family-house", "what a visitor gets: drag, wheel, resize the frame"],
  ["Tour", "/tour/02", "guided page with things to try"],
] as const;

console.log(`\n  ${say("bold", "dollhouse is running, open in Chrome:")}\n`);
for (const [name, path, what] of PAGES) {
  console.log(`  ${say("bold", name.padEnd(9))} ${say("cyan", url + path)}\n            ${say("gray", what)}`);
}
console.log(`\n  ${say("gray", "rebuilds after every save, reload the page to see it. Ctrl+C stops it")}\n`);
