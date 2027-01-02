/*
 * Contract of DollhouseStorage: every implementation has to pass it. Call with a function giving an empty storage.
 */
import assert from "node:assert";
import { describe, it } from "node:test";

import type { DollhouseStorage } from "../src/server/storage.ts";
import { KeyTakenError, NoProjectError, RevisionConflictError, StorageError } from "../src/server/storage.ts";

export function storageContract(
  name: string,
  withStorage: (run: (storage: DollhouseStorage) => Promise<void>) => Promise<void>,
) {
  const check = (title: string, run: (storage: DollhouseStorage) => Promise<void>) => it(title, () => withStorage(run));

  describe(`storage contract: ${name}`, () => {
    check("projects: created, listed in order, deleted", async (storage) => {
      await storage.createProject("bb");
      await storage.createProject("aa");
      assert.deepStrictEqual(await storage.listKeys(), ["aa", "bb"]);
      await assert.rejects(storage.createProject("aa"), KeyTakenError);
      await storage.deleteProject("aa");
      assert.deepStrictEqual(await storage.listKeys(), ["bb"]);
      await assert.rejects(storage.deleteProject("aa"), NoProjectError);
    });

    check("documents: what is written is read, revision follows the content", async (storage) => {
      await storage.createProject("house");
      assert.strictEqual(await storage.readDocument("house", "design"), null);
      const first = await storage.writeDocument("house", "design", "one ✓");
      assert.deepStrictEqual(await storage.readDocument("house", "design"), { body: "one ✓", ...first });
      const second = await storage.writeDocument("house", "design", "two", first.revision);
      assert.notStrictEqual(second.revision, first.revision);
      await storage.deleteDocument("house", "design");
      assert.strictEqual(await storage.readDocument("house", "design"), null);
    });

    check("documents: stale revision is refused, nothing is written", async (storage) => {
      await storage.createProject("house");
      const { revision } = await storage.writeDocument("house", "design", "one");
      await storage.writeDocument("house", "design", "two", revision);
      await assert.rejects(storage.writeDocument("house", "design", "three", revision), RevisionConflictError);
      assert.strictEqual((await storage.readDocument("house", "design"))?.body, "two");
    });

    check("nothing is written into a missing project", async (storage) => {
      await assert.rejects(storage.writeDocument("nobody", "design", "x"), NoProjectError);
      await assert.rejects(storage.writeAsset("nobody", "a.png", new Uint8Array(1), "image/png"), NoProjectError);
    });

    check("assets: bytes and type survive, list is complete", async (storage) => {
      await storage.createProject("house");
      assert.deepStrictEqual(await storage.listAssets("house"), []);
      const data = Uint8Array.from([0, 255, 13, 10]);
      await storage.writeAsset("house", "icons/a.svg", data, "image/svg+xml");
      await storage.writeAsset("house", "b.png", data, "image/png");
      assert.deepStrictEqual(await storage.listAssets("house"), [
        { path: "b.png", size: 4, contentType: "image/png" },
        { path: "icons/a.svg", size: 4, contentType: "image/svg+xml" },
      ]);
      const read = await storage.readAsset("house", "icons/a.svg");
      assert.deepStrictEqual([...(read?.data ?? [])], [...data]);
      assert.strictEqual(read?.contentType, "image/svg+xml");
      await storage.deleteAsset("house", "b.png");
      assert.strictEqual(await storage.readAsset("house", "b.png"), null);
    });

    check("library: optional, files for all projects, never listed as a project", async (storage) => {
      if (!storage.listLibrary || !storage.readLibrary || !storage.writeLibrary) {
        return;
      }
      assert.deepStrictEqual(await storage.listLibrary(), []);
      assert.strictEqual(await storage.readLibrary("a.svg"), null);
      const data = Uint8Array.from([1, 2, 3]);
      await storage.writeLibrary("a.svg", data, "image/svg+xml");
      assert.deepStrictEqual(await storage.listLibrary(), [{ path: "a.svg", size: 3, contentType: "image/svg+xml" }]);
      assert.deepStrictEqual([...((await storage.readLibrary("a.svg"))?.data ?? [])], [...data]);
      assert.deepStrictEqual(await storage.listKeys(), []);
      assert.strictEqual(await storage.readLibrary("../house/design.json"), null);
      await assert.rejects(async () => storage.writeLibrary?.("../a.svg", data, "image/svg+xml"), StorageError);
    });

    check("keys and paths which try to leave the project are refused", async (storage) => {
      await storage.createProject("house");
      for (const key of ["..", "../house", "House", "a/b", ""]) {
        await assert.rejects(storage.readDocument(key, "design"), StorageError, key);
      }
      for (const path of [
        "../design.json",
        "a/../../x.png",
        "/etc/a.png",
        "a.html",
        "a\\..\\b.png",
        ".hidden.png",
        "",
      ]) {
        await assert.rejects(storage.readAsset("house", path), StorageError, path);
      }
    });
  });
}
