/*
 * Default houses: examples and one house for each tour page. dollhouse/defaults is the snapshot, the app works on copies
 * in the projects directory. Only keys of defaults are ever touched, in both directions.
 */
import { cp, readdir, readFile, rename, rm } from "node:fs/promises";
import { join, relative } from "node:path";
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

/** every file of a directory with its content. History is left out: it grows with each save and says nothing new */
async function filesOf(directory: string): Promise<Map<string, string>> {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
  const read = files
    .map((file) => relative(directory, file))
    .filter((file) => !file.startsWith(".dollhouse"))
    .map(async (file) => [file, await readFile(join(directory, file), "base64")] as const);
  return new Map(await Promise.all(read));
}

/**
 * The other way around: default houses as they are in the projects directory now become the defaults. The whole directory
 * is taken, with uploads and history, and what was only in the old default is gone. Own projects are never taken.
 * Returns keys which were different. only: a single key. Throws when there is no such default, or no such project
 */
export async function saveDefaults(projectsDir: string, only?: string, defaultsDir = DEFAULTS_DIR): Promise<string[]> {
  const keys = await new FsStorage(defaultsDir).listKeys();
  const existing = new Set(await new FsStorage(projectsDir).listKeys());
  if (only !== undefined && !keys.includes(only)) {
    throw new Error(`there is no default house "${only}", known: ${keys.join(", ")}`);
  }
  if (only !== undefined && !existing.has(only)) {
    throw new Error(`there is no "${only}" in ${projectsDir}`);
  }
  const touched: string[] = [];
  for (const key of keys.filter((one) => existing.has(one) && (only === undefined || one === only))) {
    const [from, to] = [join(projectsDir, key), join(defaultsDir, key)];
    const [now, before] = await Promise.all([filesOf(from), filesOf(to)]);
    if (now.size === before.size && [...now].every(([file, content]) => before.get(file) === content)) {
      continue;
    }
    // the copy is complete before the old one goes away
    const fresh = join(defaultsDir, `.new-${key}`);
    await rm(fresh, { recursive: true, force: true });
    await cp(from, fresh, { recursive: true });
    await rm(to, { recursive: true });
    await rename(fresh, to);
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
