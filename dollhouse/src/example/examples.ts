/*
 * Default houses: examples and one house for each tour page. dollhouse/defaults is the snapshot, the app works on copies
 * in the projects directory. Only keys of defaults are ever touched.
 */
import { fileURLToPath } from "node:url";

import { FsStorage } from "../server/fs-storage.ts";
import type { ProjectService } from "../server/project-service.ts";
import { createProjectService } from "../server/project-service.ts";

const DEFAULTS_DIR = fileURLToPath(new URL("../../defaults/", import.meta.url));

async function sameContent(service: ProjectService, source: FsStorage, key: string): Promise<boolean> {
  for (const doc of ["design", "config"] as const) {
    const [mine, original] = await Promise.all([service.storage.readDocument(key, doc), source.readDocument(key, doc)]);
    if (mine?.revision !== original?.revision) {
      return false;
    }
  }
  return true;
}

/**
 * Missing defaults are created, changed ones replaced (the changed version goes to trash). Returns touched keys.
 * only: a single key. Throws when there is no such default
 */
export async function restoreDefaults(service: ProjectService, only?: string): Promise<string[]> {
  const source = new FsStorage(DEFAULTS_DIR);
  const defaults = await createProjectService(source).listProjects();
  const wanted = defaults.filter(({ key }) => only === undefined || key === only);
  if (wanted.length === 0) {
    throw new Error(`there is no default house "${only}", known: ${defaults.map(({ key }) => key).join(", ")}`);
  }
  const existing = new Set(await service.storage.listKeys());
  const touched: string[] = [];
  for (const { key, name } of wanted) {
    if (existing.has(key)) {
      if (await sameContent(service, source, key)) {
        continue;
      }
      await service.deleteProject(key);
    }
    await service.duplicateProject(key, key, name, source);
    touched.push(key);
  }
  return touched;
}

export async function seedWhenEmpty(service: ProjectService): Promise<void> {
  const keys = await service.storage.listKeys();
  if (keys.length === 0) {
    await restoreDefaults(service);
  }
}
