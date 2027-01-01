/*
 * Runs the Playwright suite.
 *
 *   pnpm run e2e                     headless inside the e2e container: what AI and CI run
 *   pnpm run e2e --headed            visible browser on this machine, slowed down, for watching
 *   pnpm run e2e --native            headless on this machine, pictures are not compared
 *   pnpm run e2e --update-shots      approve pictures again, in the container
 *   pnpm run e2e --report            open the last report
 *   pnpm run e2e --native tour-02    everything else goes to Playwright: a name filters tests
 *
 * The container gets the sources baked into its image (own node_modules for its own system). Only .env, approved pictures
 * and the report are shared with this machine.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const IMAGE = "dollhouse-e2e";
const NODE = ["--env-file", ".env"];
const PLAYWRIGHT = [...NODE, "dollhouse/node_modules/@playwright/test/cli.js"];
const MODES = ["--headed", "--native", "--update-shots", "--report"];

const given = process.argv.slice(2);
const mode = given.find((argument) => MODES.includes(argument));
const rest = given.filter((argument) => !MODES.includes(argument));

function run(command: string, args: string[], env: NodeJS.ProcessEnv = {}): void {
  const { status, error } = spawnSync(command, args, { cwd: ROOT, stdio: "inherit", env: { ...process.env, ...env } });
  if (error || status !== 0) {
    if (error) {
      console.error(`scripts/e2e.ts error: ${command}: ${error.message}`);
    }
    process.exit(status ?? 1);
  }
}

/** a name given by a human filters by title, a path by file */
function filters(): string[] {
  const [first, ...others] = rest;
  return first && !first.startsWith("-") && !first.includes("/") ? ["--grep", first, ...others] : rest;
}

function runHere(env: NodeJS.ProcessEnv): void {
  run(process.execPath, [...NODE, "dollhouse/scripts/build.ts"]);
  run(process.execPath, [...PLAYWRIGHT, "test", "--config", "dollhouse/playwright.config.ts", ...filters()], env);
}

function runInContainer(extra: string[]): void {
  const docker = spawnSync("docker", ["info"], { stdio: "ignore" });
  if (docker.status !== 0) {
    console.error(`scripts/e2e.ts error: Docker is not running. Start it (macOS: open -a Docker) and try again,
or run without the container, pictures not compared: pnpm run e2e --native`);
    process.exit(1);
  }
  run("docker", ["build", "--file", "dollhouse/e2e.Dockerfile", "--tag", IMAGE, "."]);
  const shared = ["dollhouse/tests/e2e/approved", "dollhouse/tests/e2e/.artifacts"];
  const mounts = shared.flatMap((directory) => {
    mkdirSync(`${ROOT}${directory}`, { recursive: true });
    return ["--volume", `${ROOT}${directory}:/repo/${directory}`];
  });
  mounts.push("--volume", `${ROOT}.env:/repo/.env:ro`);
  const ci = process.env["CI"] ? ["--env", "CI=1"] : [];
  // --init and --ipc=host: recommended by Playwright for Chromium in a container
  run("docker", ["run", "--rm", "--init", "--ipc=host", ...ci, ...mounts, IMAGE, ...extra, ...filters()]);
}

if (mode === "--headed") {
  runHere({ DOLLHOUSE_E2E_HEADED: "1" });
} else if (mode === "--native") {
  runHere({});
} else if (mode === "--report") {
  run(process.execPath, [...PLAYWRIGHT, "show-report", "dollhouse/tests/e2e/.artifacts/report"]);
} else {
  runInContainer(mode === "--update-shots" ? ["--update-snapshots=all"] : []);
}
