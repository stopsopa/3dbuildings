/*
 * The example app: what a host's admin panel and public site look like in their simplest form. Started by running
 * dollhouseMiddleware.ts directly, by "xx dev", and by the e2e tests.
 *
 *   /                      project list
 *   /editor /tuner /viewer ?project=<key>
 *   /directory             a house in any directory of this machine, opened in place, see directories.ts
 *   /tour/01               guided tour
 *   /example/index.html    plain page with one house, the directory example/ of the repository
 *   /api/dollhouse         dollhouseMiddleware + FsStorage
 *   /static/dollhouse      dist/public
 */
import express from "express";
import { readFile } from "node:fs/promises";
import type { Server } from "node:http";
import { fileURLToPath } from "node:url";

import { FsStorage } from "../server/fs-storage.ts";
import { dollhouseMiddleware } from "../server/middleware.ts";
import { createProjectService } from "../server/project-service.ts";
import { dollhouseStatic } from "../server/static.ts";
import { CLIENT_HEADER } from "../settings/endpoints.ts";
import { defaultSettings } from "../settings/settings.ts";
import { restoreDefaults, seedWhenEmpty } from "./examples.ts";
import { directoryApi, onlyFromHere, openDirectory } from "./directories.ts";
import type { PageFiles } from "./pages.ts";
import {
  API_BASE,
  directoryPage,
  directoryToolPage,
  projectsPage,
  SETTINGS_URL,
  STATIC_BASE,
  toolPage,
  TOUR,
  tourPage,
} from "./pages.ts";

const EXAMPLE_DIR = fileURLToPath(new URL("../../dist/example/", import.meta.url));
const PLAIN_EXAMPLE_DIR = fileURLToPath(new URL("../../../example/", import.meta.url));

/** iconsDir: directory with icons for all houses, missing = every house keeps its own */
export type ExampleEnv = { projectsDir: string; iconsDir: string | undefined; host: string; port: number };

/** names every wrong variable at once */
export function readEnv(env: NodeJS.ProcessEnv): ExampleEnv {
  const problems: string[] = [];
  const projectsDir = env["DOLLHOUSE_PROJECTS_DIR"] ?? "";
  const port = env["DOLLHOUSE_PORT"] ?? "4438";
  if (projectsDir === "") {
    problems.push("DOLLHOUSE_PROJECTS_DIR is not set (it belongs to .env in the root of the repository)");
  }
  if (!/^\d{1,5}$/.test(port) || Number(port) > 65535) {
    problems.push(`DOLLHOUSE_PORT is not a port number >${port}<`);
  }
  if (problems.length > 0) {
    throw new Error(`example app cannot start:\n${problems.map((problem) => `  - ${problem}`).join("\n")}`);
  }
  const iconsDir = env["DOLLHOUSE_ICONS_DIR"] || undefined;
  return { projectsDir, iconsDir, host: env["DOLLHOUSE_HOST"] || "127.0.0.1", port: Number(port) };
}

async function pageFiles(): Promise<PageFiles> {
  // read for every page: names change with every build in "xx dev"
  const manifest = await readFile(new URL("manifest.json", `file://${EXAMPLE_DIR}`), "utf8");
  return JSON.parse(manifest) as PageFiles;
}

export async function startExampleApp({
  projectsDir,
  iconsDir,
  host,
  port,
}: ExampleEnv): Promise<{ url: string; server: Server }> {
  const storage = new FsStorage(projectsDir, { iconsDir });
  const service = createProjectService(storage);
  await seedWhenEmpty(service);

  const app = express();
  app.disable("x-powered-by");
  app.use(STATIC_BASE, dollhouseStatic());
  app.use(API_BASE, dollhouseMiddleware({ storage }));
  app.get(SETTINGS_URL, (_req, res) => {
    res.json(defaultSettings({ staticBase: STATIC_BASE, apiBase: API_BASE }));
  });
  app.post("/example/*splat", (req, res, next) => {
    if (req.get(CLIENT_HEADER) === "1") {
      next();
    } else {
      res.status(403).end();
    }
  });
  app.post("/example/reset/:key", async (req, res) => {
    const tour = Object.values(TOUR).find(({ project }) => project === req.params.key);
    if (!tour?.project) {
      res.status(404).end();
      return;
    }
    await restoreDefaults(service, tour.project);
    res.status(204).end();
  });
  app.post("/example/restore", async (_req, res) => {
    res.json({ restored: await restoreDefaults(service) });
  });
  app.use("/example", express.static(EXAMPLE_DIR, { index: false }));
  // the plain example of the repository. Its viewer is the one which was just built, not a copy
  app.use("/example/dollhouse", dollhouseStatic());
  app.use("/example", express.static(PLAIN_EXAMPLE_DIR));
  app.get("/", async (_req, res) => {
    res.send(projectsPage(await pageFiles()));
  });
  for (const tool of ["editor", "tuner", "viewer"] as const) {
    app.get(`/${tool}`, async (req, res) => {
      const project = typeof req.query["project"] === "string" ? req.query["project"] : null;
      if (tool === "viewer" && project === null) {
        // the viewer has no picker, a visitor never chooses
        res.redirect("/");
        return;
      }
      const keys = (await service.listProjects()).map(({ key }) => key);
      const at = project === null ? -1 : keys.indexOf(project);
      const neighbours = at < 0 ? {} : { previous: keys[at - 1], next: keys[at + 1] };
      res.send(toolPage(await pageFiles(), tool, project, neighbours));
    });
  }
  app.use(["/directory", "/api/directory"], onlyFromHere);
  app.use("/api/directory/:path", directoryApi());
  const pathOf = (query: unknown) => (typeof query === "string" ? query.trim() : "");
  app.get("/directory", async (_req, res) => {
    res.send(directoryPage(await pageFiles()));
  });
  app.get("/directory/settings.json", (req, res) => {
    const apiBase = `/api/directory/${encodeURIComponent(pathOf(req.query["path"]))}`;
    res.json(defaultSettings({ staticBase: STATIC_BASE, apiBase }));
  });
  for (const tool of ["editor", "tuner", "viewer"] as const) {
    app.get(`/directory/${tool}`, async (req, res) => {
      const path = pathOf(req.query["path"]);
      if (path === "") {
        res.redirect("/directory");
        return;
      }
      const files = await pageFiles();
      try {
        const house = await openDirectory(path);
        res.send(directoryToolPage(files, tool, house));
      } catch (error) {
        res.status(404).send(directoryPage(files, path, (error as Error).message));
      }
    });
  }
  app.get("/tour", (_req, res) => res.redirect("/tour/01"));
  app.get("/tour/:id", async (req, res) => {
    const html = tourPage(await pageFiles(), req.params.id);
    if (html === null) {
      res.redirect("/tour/01");
      return;
    }
    const project = TOUR[req.params.id]?.project;
    const existing = await storage.listKeys();
    if (project && !existing.includes(project)) {
      await restoreDefaults(service, project);
    }
    res.send(html);
  });

  const server = await new Promise<Server>((resolve, reject) => {
    const starting = app.listen(port, host, (error?: Error) => (error ? reject(error) : resolve(starting)));
  });
  const address = server.address();
  const actual = typeof address === "object" && address ? address.port : port;
  return { url: `http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${actual}`, server };
}
