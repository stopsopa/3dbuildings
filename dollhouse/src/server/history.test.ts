import assert from "node:assert";
import { describe, it } from "node:test";

import { withTempDir } from "../../tests/helpers/server.ts";
import { FsStorage } from "./fs-storage.ts";
import { versionsToDrop } from "./history.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe("versionsToDrop", () => {
  const now = 1000 * DAY;
  const kept = (ages: number[], named = false) => {
    const versions = ages.map((age) => ({ at: now - age, named }));
    const dropped = new Set(versionsToDrop(versions, now));
    return versions.filter((version) => !dropped.has(version)).map(({ at }) => now - at);
  };

  it("all of the last minutes, then fewer and fewer", () => {
    const seconds = Array.from({ length: 300 }, (_, index) => index * 1000);
    assert.strictEqual(kept(seconds).length, 300);
    const hourOfMinutes = Array.from({ length: 60 }, (_, index) => 2 * HOUR + index * MINUTE);
    assert.ok([6, 7].includes(kept(hourOfMinutes).length));
    const weekOfHours = Array.from({ length: 7 * 24 }, (_, index) => 2 * DAY + index * HOUR);
    assert.ok([7, 8].includes(kept(weekOfHours).length));
    assert.deepStrictEqual(kept([40 * DAY]), []);
  });

  it("the newest of a period stays, checkpoints always", () => {
    assert.deepStrictEqual(kept([2 * DAY + 5 * HOUR, 2 * DAY + HOUR]), [2 * DAY + HOUR]);
    assert.deepStrictEqual(kept([40 * DAY, 400 * DAY], true), [40 * DAY, 400 * DAY]);
  });
});

describe("FsStorage history", () => {
  it("keeps replaced versions, not repeated ones, and checkpoints with their name", async () => {
    const { directory, remove } = await withTempDir();
    try {
      let now = Date.now();
      const storage = new FsStorage(directory, { now: () => now });
      await storage.createProject("house");
      for (const body of ["one", "two", "two", "three"]) {
        await storage.writeDocument("house", "design", body);
        now += 1000;
      }
      const bodies = async () => {
        const entries = await storage.listHistory("house");
        return Promise.all(entries.map(async ({ id }) => (await storage.readHistory("house", id))?.body));
      };
      assert.deepStrictEqual((await bodies()).sort(), ["one", "two"]);
      const [checkpoint] = await storage.createCheckpoint("house", "before extension ✓/..");
      assert.strictEqual(checkpoint?.name, "before extension ✓/..");
      assert.strictEqual((await storage.readHistory("house", checkpoint.id))?.body, "three");
      now += 100 * DAY;
      await storage.writeDocument("house", "design", "four");
      const left = await storage.listHistory("house");
      assert.deepStrictEqual(
        left.map(({ name }) => name),
        ["before extension ✓/.."],
      );
      assert.strictEqual(await storage.readHistory("house", "../design"), null);
    } finally {
      await remove();
    }
  });
});
