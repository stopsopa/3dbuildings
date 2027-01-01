/*
 * dollhouseStatic(): serves dist/public with the right cache headers.
 * Names with a content hash never change their content: cached forever. Loader and manifests: always revalidated.
 */
import type { RequestHandler } from "express";
import express from "express";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const HASHED = /\.[A-Z0-9]{8}\.(?:js|css|webp)$/;

/** package root is two levels up both from src/server/static.ts and from dist/lib/middleware.js */
const DEFAULT_DIRECTORY = fileURLToPath(new URL("../../dist/public/", import.meta.url));

export function dollhouseStatic(directory: string = DEFAULT_DIRECTORY): RequestHandler {
  if (!existsSync(directory)) {
    throw new Error(`dollhouseStatic: >${directory}< does not exist, run the build first`);
  }
  return express.static(directory, {
    index: false,
    setHeaders(res, path) {
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", HASHED.test(path) ? "public, max-age=31536000, immutable" : "no-cache");
    },
  });
}
