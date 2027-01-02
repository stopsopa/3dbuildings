/*
 * HTTP side of persistence: express middleware implementing the contract of src/settings/endpoints.ts.
 * Knows nothing about directories, talks to DollhouseStorage through the project service.
 *
 * - authentication is the host's job, mount it behind your own: app.use("/api/dollhouse", requireAdmin, ...)
 * - changing requests without the X-Dollhouse header are refused: another website cannot send it
 * - endpoints of later stages answer 501
 */
import type { NextFunction, Request, RequestHandler, Response, Router } from "express";
import express from "express";

import type { EndpointName } from "../settings/endpoints.ts";
import { CLIENT_HEADER, ENDPOINT_NAMES, ENDPOINTS } from "../settings/endpoints.ts";
import { MAX_ASSET } from "./asset-check.ts";
import { createProjectService } from "./project-service.ts";
import type { DollhouseStorage, StoredAsset, StoredDocument } from "./storage.ts";
import { ASSET_TYPES, StorageError } from "./storage.ts";

export type MiddlewareOptions = { storage: DollhouseStorage; readOnly?: boolean };

const MAX_DOCUMENT = "5mb";
const MAX_ARCHIVE = "200mb";
const MAX_CHECKPOINT_NAME = 60;
/** a form of another website can send none of these */
const BODY_TYPES = ["application/json", "application/gzip", ...Object.values(ASSET_TYPES)];

/** binary: body of requests which carry a file */
type Call = { req: Request; res: Response; key: string; body: string; binary: Uint8Array };
type Handler = (call: Call) => Promise<void>;

function expectedRevision(req: Request): string | undefined {
  const header = req.get("If-Match");
  return header === undefined ? undefined : header.replace(/^W\//, "").replaceAll('"', "");
}

/** part of the address which may contain slashes */
function splat(req: Request, name: string): string {
  return ([] as string[]).concat(req.params[name] ?? []).join("/");
}

/** history is an optional capability of a storage */
function historyOf(storage: DollhouseStorage) {
  const { listHistory, readHistory, createCheckpoint } = storage;
  if (!listHistory || !readHistory || !createCheckpoint) {
    throw new StorageError(501, "no-history", "this storage keeps no history");
  }
  return {
    listHistory: listHistory.bind(storage),
    readHistory: readHistory.bind(storage),
    createCheckpoint: createCheckpoint.bind(storage),
  };
}

function jsonBody(body: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed === "object" && parsed !== null) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // reported below
  }
  throw new StorageError(422, "bad-json", "body is not a JSON object");
}

function sendDocument(res: Response, document: StoredDocument | null, type = "application/json"): void {
  if (!document) {
    throw new StorageError(404, "no-document", "this project has no such document yet");
  }
  // express answers 304 by itself when the browser already has this tag
  res
    .set({ ETag: `"${document.revision}"`, "Cache-Control": "no-cache" })
    .type(type)
    .send(document.body);
}

function sendFile(res: Response, path: string, file: StoredAsset | null): void {
  if (!file) {
    throw new StorageError(404, "no-asset", `asset "${path}" does not exist`);
  }
  // inert even when opened directly in a tab: an SVG can carry scripts
  res
    .set({
      "Content-Type": file.contentType,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "no-cache",
    })
    .send(Buffer.from(file.data));
}

export function dollhouseMiddleware(options: MiddlewareOptions): Router {
  if (typeof options?.storage?.readDocument !== "function") {
    throw new Error("dollhouseMiddleware: option storage is missing, expected a DollhouseStorage (like FsStorage)");
  }
  const service = createProjectService(options.storage);

  const notYet: Handler = async () => {
    throw new StorageError(501, "not-implemented", "this endpoint arrives in a later stage");
  };

  const handlers: Record<EndpointName, Handler> = {
    listProjects: async ({ res }) => {
      res.json(await service.listProjects());
    },
    createProject: async ({ res, body }) => {
      const { key, name } = jsonBody(body);
      res.status(201).json(await service.createProject(key as string, name as string));
    },
    readManifest: async ({ res, key }) => {
      res.set("Cache-Control", "no-cache").json(await service.readManifest(key));
    },
    updateProject: async ({ res, key, body }) => {
      res.json(await service.renameProject(key, jsonBody(body)["name"] as string));
    },
    deleteProject: async ({ res, key }) => {
      await service.deleteProject(key);
      res.status(204).end();
    },
    duplicateProject: async ({ res, key, body }) => {
      const target = jsonBody(body);
      res.status(201).json(await service.duplicateProject(key, target["key"] as string, target["name"] as string));
    },
    readDesign: async ({ res, key }) => sendDocument(res, await service.readDocument(key, "design")),
    writeDesign: async ({ req, res, key, body }) => {
      const revision = await service.saveDesign(key, body, expectedRevision(req));
      res.set("ETag", `"${revision}"`).json({ revision });
    },
    readConfig: async ({ res, key }) => sendDocument(res, await service.readDocument(key, "config")),
    writeConfig: async ({ req, res, key, body }) => {
      const revision = await service.saveConfig(key, body, expectedRevision(req));
      res.set("ETag", `"${revision}"`).json({ revision });
    },
    readEvents: async ({ res, key }) => sendDocument(res, await service.readEvents(key), "text/plain"),
    listAssets: async ({ res, key }) => {
      res.json(await options.storage.listAssets(key));
    },
    readAsset: async ({ req, res, key }) => {
      const path = splat(req, "path");
      sendFile(res, path, await options.storage.readAsset(key, path));
    },
    listLibrary: async ({ res }) => {
      res.json(await service.library().listLibrary());
    },
    readLibrary: async ({ req, res }) => {
      const path = splat(req, "path");
      sendFile(res, path, await service.library().readLibrary(path));
    },
    writeLibrary: async ({ req, res, binary }) => {
      res.status(201).json(await service.saveLibrary(splat(req, "path"), binary));
    },
    useLibrary: async ({ req, res, key }) => {
      res.status(201).json(await service.useLibrary(key, splat(req, "path")));
    },
    writeAsset: async ({ req, res, key, binary }) => {
      res.status(201).json(await service.saveAsset(key, splat(req, "path"), binary));
    },
    deleteAsset: async ({ req, res, key }) => {
      await service.deleteAsset(key, splat(req, "path"));
      res.status(204).end();
    },
    listHistory: async ({ res, key }) => {
      res.json(await historyOf(options.storage).listHistory(key));
    },
    readHistory: async ({ req, res, key }) => {
      sendDocument(res, await historyOf(options.storage).readHistory(key, splat(req, "id")));
    },
    createCheckpoint: async ({ res, key, body }) => {
      const name = jsonBody(body)["name"];
      if (typeof name !== "string" || name.trim() === "" || name.length > MAX_CHECKPOINT_NAME) {
        throw new StorageError(422, "bad-name", `checkpoint needs a name, up to ${MAX_CHECKPOINT_NAME} characters`);
      }
      res.status(201).json(await historyOf(options.storage).createCheckpoint(key, name.trim()));
    },
    exportProject: async ({ res, key }) => {
      const archive = await service.exportProject(key);
      res.set("X-Content-Type-Options", "nosniff").attachment(`${key}.tar.gz`).type("application/gzip").send(archive);
    },
    importProject: async ({ req, res, body, binary }) => {
      const { key, name, dryRun } = req.query as Record<string, string | undefined>;
      const upload = binary.length > 0 ? binary : Buffer.from(body);
      const report = await service.importProject(upload, { key, name, dryRun: dryRun === "1" });
      res.status(dryRun === "1" ? 200 : 201).json(report);
    },
    publishProject: notYet,
  };

  const router = express.Router();

  router.use((req, _res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD" && req.get(CLIENT_HEADER) !== "1") {
      throw new StorageError(403, "forged-request", `changing requests must carry the header ${CLIENT_HEADER}: 1`);
    }
    next();
  });
  router.use((req, _res, next) => {
    const hasBody = Number(req.get("Content-Length") ?? 0) > 0 || req.get("Transfer-Encoding") !== undefined;
    if (hasBody && !req.is(BODY_TYPES)) {
      throw new StorageError(415, "bad-content-type", `expected Content-Type: ${BODY_TYPES.join(", ")}`);
    }
    next();
  });
  router.use(express.text({ type: "application/json", limit: MAX_DOCUMENT }));
  router.use(express.raw({ type: "application/gzip", limit: MAX_ARCHIVE }));
  router.use(express.raw({ type: Object.values(ASSET_TYPES), limit: MAX_ASSET }));

  for (const name of ENDPOINT_NAMES) {
    const { method, path, ...rest } = ENDPOINTS[name];
    if (options.readOnly && !("visitor" in rest)) {
      continue;
    }
    const route = path.replace("{key}", ":key").replace("{path}", "*path").replace("{id}", "*id");
    const handle: RequestHandler = async (req, res) => {
      const body = typeof req.body === "string" ? req.body : "";
      const binary = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      await handlers[name]({ req, res, key: String(req.params["key"] ?? ""), body, binary });
    };
    router[method.toLowerCase() as Lowercase<typeof method>](route, handle);
  }

  router.use((_req, _res) => {
    throw new StorageError(404, "no-endpoint", "no such endpoint");
  });
  router.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    if (error instanceof StorageError) {
      const { status, code, message, details } = error;
      res.status(status).json({ error: { code, message, ...(details === undefined ? {} : { details }) } });
      return;
    }
    const status = (error as { status?: number }).status ?? 500;
    if (status >= 500) {
      console.error("dollhouseMiddleware error:", error);
    }
    // what broke inside stays in the server log
    const message = status < 500 ? (error as Error).message : "unexpected error on the server";
    res.status(status).json({ error: { code: status < 500 ? "bad-request" : "server-error", message } });
  });
  return router;
}
