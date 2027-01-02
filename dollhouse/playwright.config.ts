/*
 * One e2e suite, three ways to run it: headed for watching, headless in the container, headless in CI.
 * Only how the browser is shown depends on the mode. Started through scripts/e2e.ts.
 *
 *   DOLLHOUSE_E2E_HEADED=1      visible window, one test at a time, slowed down
 *   DOLLHOUSE_E2E_SLOWMO=<ms>   pause between actions (250 when headed, 0 otherwise)
 *
 * The example app is started by the config on a free port, with a fresh temporary projects directory.
 */
import { defineConfig } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const headed = process.env["DOLLHOUSE_E2E_HEADED"] === "1";
const slowMo = Number(process.env["DOLLHOUSE_E2E_SLOWMO"] ?? (headed ? 250 : 0));

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

// workers read this file again: they have to get the same answers
process.env["DOLLHOUSE_E2E_PORT"] ??= String(await freePort());
process.env["DOLLHOUSE_E2E_PROJECTS"] ??= mkdtempSync(join(tmpdir(), "dollhouse-e2e-"));
const port = process.env["DOLLHOUSE_E2E_PORT"];
const url = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "*.e2e.ts",
  outputDir: "tests/e2e/.artifacts/results",
  snapshotPathTemplate: "tests/e2e/approved/{arg}{ext}",
  fullyParallel: true,
  forbidOnly: Boolean(process.env["CI"]),
  // the processor draws every 3D view: many browsers at once only wait for each other
  workers: headed ? 1 : 4,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["html", { open: "never", outputFolder: "tests/e2e/.artifacts/report" }]],
  use: {
    baseURL: url,
    testIdAttribute: "data-testid",
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    headless: !headed,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    launchOptions: {
      slowMo,
      // drawing by the processor: the same picture with any graphics card
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    },
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
  webServer: {
    command: "node --env-file .env dollhouse/dollhouseMiddleware.ts",
    // everything runs in the root of the repository
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    url,
    env: {
      DOLLHOUSE_PROJECTS_DIR: process.env["DOLLHOUSE_E2E_PROJECTS"],
      DOLLHOUSE_ICONS_DIR: join(process.env["DOLLHOUSE_E2E_PROJECTS"], ".icons"),
      DOLLHOUSE_HOST: "127.0.0.1",
      DOLLHOUSE_PORT: port,
    },
  },
});
