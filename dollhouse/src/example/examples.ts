/*
 * Example projects: copied from tests/fixtures/examples into the projects directory, so nobody starts with a blank list.
 * Only keys of examples are ever touched.
 */
import { fileURLToPath } from "node:url";

import { FsStorage } from "../server/fs-storage.ts";
import type { ProjectService } from "../server/project-service.ts";
import { createProjectService } from "../server/project-service.ts";

const EXAMPLES_DIR = fileURLToPath(new URL("../../tests/fixtures/examples/", import.meta.url));

async function sameContent(service: ProjectService, source: FsStorage, key: string): Promise<boolean> {
  for (const doc of ["design", "config"] as const) {
    const [mine, original] = await Promise.all([service.storage.readDocument(key, doc), source.readDocument(key, doc)]);
    if (mine?.revision !== original?.revision) {
      return false;
    }
  }
  return true;
}

/** missing examples are created, changed ones replaced (the changed version goes to trash). Returns touched keys */
export async function restoreExamples(service: ProjectService): Promise<string[]> {
  const source = new FsStorage(EXAMPLES_DIR);
  const examples = await createProjectService(source).listProjects();
  const existing = new Set(await service.storage.listKeys());
  const touched: string[] = [];
  for (const { key, name } of examples) {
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
    await restoreExamples(service);
  }
}
