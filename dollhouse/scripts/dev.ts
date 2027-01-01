/*
 * "xx dev": builds, starts the example app and builds again after every save in src/ or vendor/. Reload the page to see
 * the change. Changes of server code need a restart.
 *
 *   pnpm run dev
 */
import { existsSync, watch } from "node:fs";
import { fileURLToPath } from "node:url";

import { readEnv, startExampleApp } from "../src/example/server.ts";
import { build } from "./build.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SETTLE_MS = 80;

await build();
const { url } = await startExampleApp(readEnv(process.env));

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

const report = `${ROOT}tests/e2e/.artifacts/report/index.html`;
console.log(`
  Projects     ${url}/
  Editor       ${url}/editor?project=example-cottage
  Tuner        ${url}/tuner?project=example-cottage
  Viewer       ${url}/viewer?project=example-cottage
  Guided tour  ${url}/tour/02
  API          ${url}/api/dollhouse/projects
  e2e report   ${existsSync(report) ? `file://${report}` : "(no run yet)"}
`);
