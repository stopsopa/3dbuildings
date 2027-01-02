/*
 * The real middleware with the real storage, on a free port and in a temporary directory.
 */
import express from "express";
import { mkdtemp, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { FsStorage } from "../../src/server/fs-storage.ts";
import { dollhouseMiddleware } from "../../src/server/middleware.ts";
import type { DollhouseSettings } from "../../src/settings/settings.ts";
import { defaultSettings } from "../../src/settings/settings.ts";

export async function withTempDir(): Promise<{ directory: string; remove: () => Promise<void> }> {
  const directory = await mkdtemp(join(tmpdir(), "dollhouse-test-"));
  return { directory, remove: () => rm(directory, { recursive: true, force: true }) };
}

export type TestServer = {
  url: string;
  directory: string;
  storage: FsStorage;
  settings: DollhouseSettings;
  close: () => Promise<void>;
};

export async function startServer(options: { readOnly?: boolean } = {}): Promise<TestServer> {
  const { directory, remove } = await withTempDir();
  // not a project: names which begin with a dot are none
  const storage = new FsStorage(directory, { iconsDir: join(directory, ".icons") });
  const app = express();
  app.get("/static/themes/index.json", (_req, res) => {
    const files = { albedo: "a.webp", normal: "n.webp", roughness: "r.webp" };
    res.json({
      generic: { label: "Generic", script: "generic/theme.js", textures: { plaster: files, brick: files } },
      blocks: {
        label: "Toy blocks",
        script: "blocks/theme.js",
        textures: {},
        models: { "blocks/tree.glb": "blocks/tree.glb" },
        thumbnail: "blocks/thumbnail.webp",
      },
    });
  });
  app.get("/static/themes/blocks/tree.glb", (_req, res) => {
    res.sendFile(fileURLToPath(new URL("../../src/themes/blocks/models/tree.glb", import.meta.url)));
  });
  app.get("/static/assets/index.json", (_req, res) => {
    res.json({ models: { "prop/car/models/car.glb": "models/car.glb" } });
  });
  app.get("/static/assets/models/car.glb", (_req, res) => {
    res.sendFile(fileURLToPath(new URL("../../src/plugins/prop/car/models/car.glb", import.meta.url)));
  });
  app.use("/api", dollhouseMiddleware({ storage, ...options }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  return {
    url,
    directory,
    storage,
    settings: defaultSettings({ staticBase: url.replace(/\/api$/, "/static"), apiBase: url }),
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await remove();
    },
  };
}
