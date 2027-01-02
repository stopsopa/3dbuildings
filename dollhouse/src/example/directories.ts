/*
 * Any directory with a house in it, opened where it is: no copy is made, every save goes into its own files. For houses
 * which live beside a page (like example/example) and not in the directory of projects.
 *
 * It writes wherever it is told to, so it answers only to a browser on this machine.
 */
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { readFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";

import { PROJECT_KEY_PATTERN } from "../core/manifest.ts";
import { FsStorage } from "../server/fs-storage.ts";
import { dollhouseMiddleware } from "../server/middleware.ts";

export type OpenedDirectory = { path: string; full: string; key: string; name: string };

/** path: from the root of the repository, or a full one. Throws an Error which says what is wrong with it */
export async function openDirectory(path: string): Promise<OpenedDirectory> {
  const full = resolve(path);
  const file = `${full}/dollhouse.json`;
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch {
    throw new Error(`There is no house in ${full}: a directory with dollhouse.json and design.json is expected`);
  }
  try {
    const { key, name } = JSON.parse(text) as { key?: unknown; name?: unknown };
    if (typeof key === "string" && PROJECT_KEY_PATTERN.test(key)) {
      return { path, full, key, name: typeof name === "string" && name ? name : key };
    }
  } catch {
    // said below
  }
  throw new Error(`${file} is damaged: it has no valid key`);
}

/** "127.0.0.1:4438" and the like. Also keeps out pages which make their own name point here */
const isHere = (host: string | undefined): boolean => /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(host ?? "");

export const onlyFromHere: RequestHandler = (req, res, next) => {
  if (
    isHere(req.get("host")) &&
    isHere(`${(req.socket.remoteAddress ?? "").replace(/^::ffff:/, "").replace(/^::1$/, "[::1]")}`)
  ) {
    next();
  } else {
    res.status(403).type("text/plain").send("directories are opened only from this machine");
  }
};

/** API of a directory, mounted at /api/directory/:path */
export function directoryApi(): RequestHandler {
  const opened = new Map<string, RequestHandler>();
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { full, key } = await openDirectory(String(req.params["path"] ?? ""));
      const name = `${full} ${key}`;
      const api =
        opened.get(name) ??
        dollhouseMiddleware({ storage: new FsStorage(dirname(full), { only: { key, folder: basename(full) } }) });
      // one for each: saves of the same house have to wait for each other
      opened.set(name, api);
      api(req, res, next);
    } catch (error) {
      res.status(404).json({ error: { code: "no-directory", message: (error as Error).message } });
    }
  };
}
