/*
 * The plain example in example/ of the repository: builds the component, puts what a visitor needs (viewer, styles,
 * models, nothing of the admin side) into example/dollhouse and serves the directory as any web server would.
 *
 *   pnpm run example            http://127.0.0.1:4439
 *   pnpm run example 8080       on another port
 */
import express from "express";
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";

import { build } from "./build.ts";

const EXAMPLE = fileURLToPath(new URL("../../example/", import.meta.url));
const PUBLIC = fileURLToPath(new URL("../dist/public/", import.meta.url));

/** dist has to be built */
export async function prepareExample(): Promise<void> {
  const target = `${EXAMPLE}dollhouse/`;
  await rm(target, { recursive: true, force: true });
  const { files } = JSON.parse(await readFile(`${PUBLIC}manifest.json`, "utf8")) as { files: Record<string, string> };
  const viewer = files["viewer.js"] as string;
  for (const name of ["dollhouse.js", viewer, "themes", "assets"]) {
    await cp(`${PUBLIC}${name}`, `${target}${name}`, { recursive: true });
  }
  await writeFile(`${target}manifest.json`, `${JSON.stringify({ files: { "viewer.js": viewer } }, null, 2)}\n`);
}

export async function serveExample(port: number): Promise<{ url: string; server: Server }> {
  const app = express();
  app.use(express.static(EXAMPLE));
  const server = await new Promise<Server>((resolve, reject) => {
    const starting = app.listen(port, "127.0.0.1", (error?: Error) => (error ? reject(error) : resolve(starting)));
  });
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, server };
}

if (import.meta.main) {
  const port = Number(process.argv[2] ?? 4439);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`scripts/example.ts error: this is not a port >${process.argv[2]}<`);
    process.exit(1);
  }
  await build();
  await prepareExample();
  const { url } = await serveExample(port);
  console.log(`example: ${url}`);
}
