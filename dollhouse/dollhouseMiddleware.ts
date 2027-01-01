/*
 * One file, two roles.
 *
 * Imported - server side of the component:
 *
 *   app.use("/static/dollhouse", dollhouseStatic());
 *   app.use("/api/dollhouse", requireAdmin, dollhouseMiddleware({ storage: new FsStorage(directory) }));
 *
 * Run directly - example app with project list, editor, tuner, viewer and guided tour:
 *
 *   pnpm run build                 from the root of the repository, like everything else
 *   pnpm start                     = node --env-file .env dollhouse/dollhouseMiddleware.ts, prints the address
 *   DOLLHOUSE_PORT=0 pnpm start    any free port: a variable of the shell wins over .env
 */
export { FsStorage } from "./src/server/fs-storage.ts";
export { dollhouseMiddleware } from "./src/server/middleware.ts";
export type { MiddlewareOptions } from "./src/server/middleware.ts";
export { dollhouseStatic } from "./src/server/static.ts";
export { KeyTakenError, NoProjectError, RevisionConflictError, StorageError } from "./src/server/storage.ts";
export type { DollhouseStorage } from "./src/server/storage.ts";
export { defaultSettings } from "./src/settings/settings.ts";

if (import.meta.main) {
  const { readEnv, startExampleApp } = await import("./src/example/server.ts");
  try {
    const { url } = await startExampleApp(readEnv(process.env));
    console.log(`dollhouse example app: ${url}`);
  } catch (error) {
    console.error(`dollhouseMiddleware.ts error: ${(error as Error).message}`);
    process.exit(1);
  }
}
