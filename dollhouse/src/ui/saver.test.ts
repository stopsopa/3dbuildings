import assert from "node:assert";
import { describe, it } from "node:test";

import { createFakeEnvironment } from "../../tests/helpers/fake-environment.ts";
import { DollhouseApiError } from "../client/client.ts";
import type { SaveStatus } from "./saver.ts";
import { createSaver, RETRY_DELAY_MS, SAVE_DELAY_MS } from "./saver.ts";

const tick = () => new Promise((resolve) => setImmediate(resolve));

function setUp() {
  const fake = createFakeEnvironment();
  const writes: { document: string; revision: string | undefined }[] = [];
  const states: SaveStatus["state"][] = [];
  const server: { error: Error | null; hold: Promise<void> | null } = { error: null, hold: null };
  const saver = createSaver<string>({
    revision: "r0",
    async write(document, revision) {
      writes.push({ document, revision });
      await server.hold;
      if (server.error) {
        throw server.error;
      }
      return `r${writes.length}`;
    },
    after: (ms, run) => fake.environment.after(ms, run),
    onStatus: ({ state }) => states.push(state),
  });
  return { fake, writes, states, server, saver };
}

describe("createSaver", () => {
  it("saves once after a pause, based on the loaded revision", async () => {
    const { fake, writes, saver } = setUp();
    saver.edit("a");
    fake.advance(SAVE_DELAY_MS / 2);
    saver.edit("b");
    fake.advance(SAVE_DELAY_MS / 2);
    await tick();
    assert.deepStrictEqual(writes, []);
    fake.advance(SAVE_DELAY_MS / 2);
    await tick();
    assert.deepStrictEqual(writes, [{ document: "b", revision: "r0" }]);
    assert.strictEqual(saver.status().state, "saved");
  });

  it("an edit made while saving goes after it, on top of its revision", async () => {
    const { writes, server, saver } = setUp();
    let release = () => {};
    server.hold = new Promise((resolve) => {
      release = resolve;
    });
    saver.edit("a");
    const first = saver.flush();
    saver.edit("b");
    const second = saver.flush();
    release();
    assert.deepStrictEqual(await Promise.all([first, second]), [true, true]);
    assert.deepStrictEqual(writes, [
      { document: "a", revision: "r0" },
      { document: "b", revision: "r1" },
    ]);
  });

  it("server unreachable: says so, tries again, nothing is lost", async () => {
    const { fake, writes, server, saver } = setUp();
    server.error = new DollhouseApiError(0, "unreachable", "server cannot be reached");
    saver.edit("a");
    assert.strictEqual(await saver.flush(), false);
    assert.deepStrictEqual(saver.status(), { state: "failed", reason: "server cannot be reached" });
    server.error = null;
    fake.advance(RETRY_DELAY_MS);
    await tick();
    assert.strictEqual(saver.status().state, "saved");
    assert.strictEqual(writes.at(-1)?.document, "a");
  });

  it("refused document is not sent again by itself", async () => {
    const { fake, writes, server, saver } = setUp();
    server.error = new DollhouseApiError(422, "bad-document", "no");
    saver.edit("a");
    await saver.flush();
    fake.advance(RETRY_DELAY_MS * 2);
    await tick();
    assert.strictEqual(writes.length, 1);
  });

  it("conflict: nothing is sent until the user decides, then the newest version", async () => {
    const { fake, writes, server, saver } = setUp();
    server.error = new DollhouseApiError(412, "changed-elsewhere", "changed");
    saver.edit("a");
    await saver.flush();
    assert.strictEqual(saver.status().state, "conflict");
    saver.edit("b");
    fake.advance(SAVE_DELAY_MS * 10);
    assert.strictEqual(await saver.flush(), false);
    assert.strictEqual(writes.length, 1);
    server.error = null;
    assert.strictEqual(await saver.overwrite(), true);
    assert.deepStrictEqual(writes.at(-1), { document: "b", revision: undefined });
  });

  it("blocked text: older waiting version is not sent in its place", async () => {
    const { fake, writes, saver } = setUp();
    saver.edit("a");
    saver.block("errors");
    fake.advance(SAVE_DELAY_MS * 2);
    assert.strictEqual(await saver.flush(), false);
    assert.deepStrictEqual(writes, []);
  });
});
