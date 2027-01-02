import assert from "node:assert";
import { cp, readdir, readFile, writeFile } from "node:fs/promises";
import { get } from "node:http";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";

import { readDefault } from "../../tests/helpers/fixtures.ts";
import type { TestServer } from "../../tests/helpers/server.ts";
import { startServer, withTempDir } from "../../tests/helpers/server.ts";
import { storageContract } from "../../tests/storage.contract.ts";
import { describeScene } from "../../tools/describe-scene.ts";
import { createClient, DollhouseApiError } from "../client/client.ts";
import { buildScene } from "../core/build.ts";
import { eventsModuleRevision } from "../core/events-module.ts";
import type { Design } from "../core/schema/types.ts";
import { ENDPOINT_NAMES, ENDPOINTS } from "../settings/endpoints.ts";
import { FsStorage } from "./fs-storage.ts";
import { dollhouseMiddleware } from "./middleware.ts";

storageContract("FsStorage", async (run) => {
  const { directory, remove } = await withTempDir();
  try {
    await run(new FsStorage(directory, { iconsDir: join(directory, ".icons") }));
  } finally {
    await remove();
  }
});

describe("one directory as the only project", () => {
  it("any name of the directory, saved in place, nothing beside it is touched", async () => {
    const { directory, remove } = await withTempDir();
    try {
      await new FsStorage(directory).createProject("neighbour");
      const source = new URL("../../defaults/example-cottage/", import.meta.url);
      await cp(source, join(directory, "My House.v2"), { recursive: true });
      const storage = new FsStorage(directory, { only: { key: "example-cottage", folder: "My House.v2" } });
      assert.deepStrictEqual(await storage.listKeys(), ["example-cottage"]);
      const before = await storage.readDocument("example-cottage", "design");
      await storage.writeDocument("example-cottage", "design", "changed", before?.revision);
      assert.strictEqual(await readFile(join(directory, "My House.v2", "design.json"), "utf8"), "changed");
      await assert.rejects(storage.readDocument("neighbour", "design"), /does not exist/);
      await assert.rejects(storage.deleteProject("example-cottage"), /only this one directory/);
      await assert.rejects(storage.createProject("another"), /only this one directory/);
      assert.deepStrictEqual((await readdir(directory)).sort(), ["My House.v2", "neighbour"]);
    } finally {
      await remove();
    }
  });
});

describe("start checks", () => {
  it("storage and middleware name what is missing", () => {
    assert.throws(() => new FsStorage(undefined), /DOLLHOUSE_PROJECTS_DIR is not set/);
    assert.throws(() => new FsStorage("/dev/null/x"), /cannot be created or written/);
    assert.throws(() => dollhouseMiddleware({} as never), /option storage is missing/);
  });
});

describe("client - middleware - storage", () => {
  let server: TestServer;
  const house = readDefault("example-family-house");

  before(async () => {
    server = await startServer();
  });
  after(() => server.close());

  const failsWith = (status: number, code: string) => (error: unknown) => {
    assert.ok(error instanceof DollhouseApiError, String(error));
    assert.deepStrictEqual([error.status, error.code], [status, code]);
    return true;
  };
  const send = (path: string, init: RequestInit = {}) => fetch(`${server.url}${path}`, init);
  const own = { "X-Dollhouse": "1", "Content-Type": "application/json" };

  it("create, save, load: the same house comes back", async () => {
    const client = createClient(server.settings);
    await client.createProject("oak-lane", "  Oak Lane  ");
    const { revision } = await client.readDesign("oak-lane");
    const saved = await client.writeDesign("oak-lane", house, revision);
    const loaded = await client.readDesign("oak-lane");
    assert.strictEqual(loaded.revision, saved);
    assert.strictEqual(describeScene(buildScene(loaded.data)), describeScene(buildScene(house)));
    const list = await client.listProjects();
    assert.deepStrictEqual(
      list.map(({ key, name }) => ({ key, name })),
      [{ key: "oak-lane", name: "Oak Lane" }],
    );
  });

  it("bad keys, names and taken keys are refused and leave nothing behind", async () => {
    const client = createClient(server.settings);
    await assert.rejects(client.createProject("Oak", "x"), failsWith(422, "bad-key"));
    await assert.rejects(client.createProject("nameless", " "), failsWith(422, "bad-name"));
    await assert.rejects(client.createProject("oak-lane", "x"), failsWith(409, "key-taken"));
    assert.deepStrictEqual(await server.storage.listKeys(), ["oak-lane"]);
  });

  it("stale revision gives 412, without a revision the last one wins", async () => {
    const client = createClient(server.settings);
    await assert.rejects(client.writeDesign("oak-lane", house, "0000"), failsWith(412, "changed-elsewhere"));
    await client.writeDesign("oak-lane", house);
  });

  it("structure errors are refused with findings, building problems are saved", async () => {
    const client = createClient(server.settings);
    await assert.rejects(client.writeDesign("oak-lane", { schemaVersion: 1 }), (error: unknown) => {
      failsWith(422, "bad-document")(error);
      assert.ok(Array.isArray((error as { details: { findings: unknown[] } }).details.findings));
      return true;
    });
    const awkward = structuredClone(house);
    const [first] = awkward.rooms;
    awkward.rooms.push({
      id: "twin",
      level: first?.level ?? "",
      walls: {},
      footprint: first?.footprint.map((vertex) => ({ ...vertex, id: `twin-${vertex.id}` })) ?? [],
    });
    await client.writeDesign("oak-lane", awkward);
    await client.writeDesign("oak-lane", house);
  });

  it("config: none before the first save, then sparse", async () => {
    const client = createClient(server.settings);
    assert.strictEqual(await client.readConfig("oak-lane"), null);
    await client.writeConfig("oak-lane", { schemaVersion: 0, view: { azimuthDeg: 12 } });
    assert.deepStrictEqual((await client.readConfig("oak-lane"))?.data, { schemaVersion: 0, view: { azimuthDeg: 12 } });
    assert.strictEqual((await client.readManifest("oak-lane")).files.config, "config.json");
  });

  it("copy is complete and independent", async () => {
    const client = createClient(server.settings);
    await server.storage.writeAsset("oak-lane", "icons/a.png", Uint8Array.from([1, 2]), "image/png");
    await client.duplicateProject("oak-lane", "oak-copy", "Copy");
    const [original, copy] = await Promise.all([client.readDesign("oak-lane"), client.readDesign("oak-copy")]);
    assert.deepStrictEqual(copy, original);
    assert.deepStrictEqual(await client.readConfig("oak-copy"), await client.readConfig("oak-lane"));
    assert.deepStrictEqual(await client.listAssets("oak-copy"), await client.listAssets("oak-lane"));
    assert.strictEqual((await client.readManifest("oak-copy")).key, "oak-copy");
    await assert.rejects(client.duplicateProject("nobody", "x1", "X"), failsWith(404, "no-project"));
    assert.ok(!(await server.storage.listKeys()).includes("x1"));
  });

  it("rename keeps the key, delete moves to trash", async () => {
    const client = createClient(server.settings);
    await client.renameProject("oak-copy", "Renamed");
    assert.strictEqual((await client.readManifest("oak-copy")).name, "Renamed");
    await client.deleteProject("oak-copy");
    await assert.rejects(client.readDesign("oak-copy"), failsWith(404, "no-project"));
    const trash = await readdir(join(server.directory, ".trash"));
    assert.ok(trash.some((name) => name.startsWith("oak-copy-")));
  });

  it("events module follows the design, a stale one heals itself on read", async () => {
    const read = async () => (await send("/projects/oak-lane/events.ts")).text();
    const { revision } = await createClient(server.settings).readDesign("oak-lane");
    assert.strictEqual(eventsModuleRevision(await read()), revision);
    await writeFile(join(server.directory, "oak-lane", "events.ts"), "// design-revision: old\n");
    assert.strictEqual(eventsModuleRevision(await read()), revision);
  });

  it("parallel saves do not mix: one wins, the rest get 412", async () => {
    const client = createClient(server.settings);
    const { revision } = await client.readDesign("oak-lane");
    const attempts = Array.from({ length: 5 }, (_, index) =>
      client.writeDesign("oak-lane", { ...house, meta: { note: `save ${index}` } }, revision),
    );
    const results = await Promise.allSettled(attempts);
    assert.strictEqual(results.filter(({ status }) => status === "fulfilled").length, 1);
  });

  it("forged and wrongly typed requests are refused", async () => {
    const forged = await send("/projects/oak-lane", { method: "DELETE" });
    assert.strictEqual(forged.status, 403);
    const form = await send("/projects", {
      method: "POST",
      headers: { "X-Dollhouse": "1", "Content-Type": "application/x-www-form-urlencoded" },
      body: "key=a",
    });
    assert.strictEqual(form.status, 415);
    const broken = await send("/projects", { method: "POST", headers: own, body: "{" });
    assert.strictEqual(broken.status, 422);
    assert.ok((await server.storage.listKeys()).includes("oak-lane"));
  });

  it("reads are revalidated with ETag, assets are inert", async () => {
    const first = await send("/projects/oak-lane/design.json");
    // node's fetch adds "no-cache" to conditional requests, a browser does not: plain http here
    const again = await new Promise<number | undefined>((resolve, reject) => {
      const headers = { "If-None-Match": first.headers.get("ETag") ?? "" };
      get(`${server.url}/projects/oak-lane/design.json`, { headers }, (response) => {
        response.resume();
        resolve(response.statusCode);
      }).on("error", reject);
    });
    assert.strictEqual(again, 304);
    const asset = await send("/projects/oak-lane/assets/icons/a.png");
    assert.strictEqual(asset.headers.get("Content-Type"), "image/png");
    assert.strictEqual(asset.headers.get("X-Content-Type-Options"), "nosniff");
    assert.match(asset.headers.get("Content-Security-Policy") ?? "", /sandbox/);
    const outside = await send("/projects/oak-lane/assets/..%2Fdesign.json");
    assert.strictEqual(outside.status, 422);
  });

  it("history: earlier versions are listed, read and never served to visitors", async () => {
    const client = createClient(server.settings);
    await client.createProject("with-history", "History");
    await client.writeDesign("with-history", house);
    await client.createCheckpoint("with-history", "before extension");
    const entries = await client.listHistory("with-history");
    assert.deepStrictEqual(
      entries.map(({ document, name }) => [document, name]),
      [
        ["design", "before extension"],
        ["design", undefined],
      ],
    );
    const old = await client.readHistory("with-history", entries[1]?.id ?? "");
    assert.deepStrictEqual((old as { rooms: unknown[] }).rooms, []);
    await assert.rejects(client.createCheckpoint("with-history", " "), failsWith(422, "bad-name"));
    await assert.rejects(client.readHistory("with-history", "design/unknown"), failsWith(404, "no-document"));
  });

  it("isChanged: notices a save from elsewhere", async () => {
    const client = createClient(server.settings);
    const { revision } = await client.readDesign("with-history");
    assert.strictEqual(await client.isChanged("with-history", "design", revision), false);
    await client.writeDesign("with-history", { ...house, meta: { note: "other" } });
    assert.strictEqual(await client.isChanged("with-history", "design", revision), true);
    assert.strictEqual(await client.isChanged("with-history", "config", ""), false);
  });

  it("assets: cleaned, checked by content, in the catalog, never replaced silently", async () => {
    const client = createClient(server.settings);
    const svg = (content: string) => new Blob([content], { type: "image/svg+xml" });
    const png = new Blob([Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])], { type: "image/png" });
    const key = "with-history";
    await client.writeAsset(key, "icons/a.svg", svg("<svg><script>alert(1)</script><g/></svg>"));
    const stored = await (await send(`/projects/${key}/assets/icons/a.svg`)).text();
    assert.strictEqual(stored, '<svg xmlns="http://www.w3.org/2000/svg"><g/></svg>');
    await client.writeAsset(key, "b.png", png);
    await client.writeAsset(key, "b.png", png);
    const { assets } = await client.readManifest(key);
    assert.deepStrictEqual(Object.keys(assets), ["icons.a", "b"]);
    assert.strictEqual(assets["b"]?.size, 9);
    await assert.rejects(client.writeAsset(key, "icons/a.svg", svg("<svg/>")), failsWith(409, "asset-exists"));
    await assert.rejects(client.writeAsset(key, "c.png", svg("<html>")), failsWith(422, "bad-asset"));
    await assert.rejects(client.writeAsset(key, "c.svg", svg("<html>")), failsWith(422, "bad-svg"));
    await assert.rejects(client.writeAsset(key, "c.html", png), failsWith(422, "bad-asset-path"));
    // one which an icon shows stays
    const design = (await client.readDesign(key)).data as Design;
    const anchor: Design["icons"][number]["anchor"] = {
      entityId: design.rooms[0]?.id as string,
      ...{ x: 0, y: 1, z: 0, normal: [0, 1, 0] },
    };
    const icons = [{ id: "icon-own", anchor, picture: "icons.a", label: "Ours", event: "ours.open" }];
    await client.writeDesign(key, { ...design, icons, events: ["ours.open", "later"] });
    await assert.rejects(client.deleteAsset(key, "icons/a.svg"), failsWith(409, "asset-in-use"));
    const events = await (await send(`/projects/${key}/events.ts`)).text();
    assert.match(events, /DOLLHOUSE_EVENTS = \["later","ours\.open"\] as const/);
    assert.match(events, /"icon-own": "ours\.open"/);
    // only the picture of the project is made again and again
    const other = new Blob([png, Uint8Array.from([2])], { type: "image/png" });
    await client.writeAsset(key, "preview.png", png);
    await client.writeAsset(key, "preview.png", other);
    assert.strictEqual((await client.readManifest(key)).assets["preview"]?.size, 10);
    await client.deleteAsset(key, "preview.png");
    await client.deleteAsset(key, "b.png");
    assert.deepStrictEqual(Object.keys((await client.readManifest(key)).assets), ["icons.a"]);
  });

  it("icons for all projects: files of one directory, also put there by hand, cleaned, one name = one picture", async () => {
    const client = createClient(server.settings);
    const svg = (content: string) => new Blob([content], { type: "image/svg+xml" });
    const textOf = async (file: string) => (await fetch(client.libraryUrl(file))).text();
    const clean = '<svg xmlns="http://www.w3.org/2000/svg"><g/></svg>';
    const icons = join(server.directory, ".icons");
    await writeFile(join(icons, "by-hand.svg"), "<svg><script>alert(1)</script><g/></svg>");
    await writeFile(join(icons, "broken.svg"), "<html>");
    await writeFile(join(icons, "notes.txt"), "not an icon");
    assert.strictEqual(await textOf("by-hand.svg"), clean);
    assert.strictEqual((await fetch(client.libraryUrl("broken.svg"))).status, 404);
    await client.writeLibrary("shared.svg", svg("<svg><script>alert(1)</script><g/></svg>"));
    await client.writeLibrary("shared.svg", svg("<svg><g/></svg>"));
    assert.strictEqual(await readFile(join(icons, "shared.svg"), "utf8"), clean);
    assert.strictEqual(await textOf("shared.svg"), clean);
    assert.deepStrictEqual(
      (await client.listLibrary()).map(({ path }) => path),
      ["broken.svg", "by-hand.svg", "shared.svg"],
    );
    await assert.rejects(client.writeLibrary("shared.svg", svg("<svg/>")), failsWith(409, "asset-exists"));
    await assert.rejects(client.writeLibrary("by-hand.svg", svg("<svg/>")), failsWith(409, "asset-exists"));
    await assert.rejects(client.writeLibrary("bad.svg", svg("<html>")), failsWith(422, "bad-svg"));
    await assert.rejects(client.writeLibrary("deep/er.svg", svg("<svg/>")), failsWith(422, "bad-asset-path"));
    assert.ok((await client.listProjects()).every(({ key }) => !key.startsWith(".")));
    assert.strictEqual(new FsStorage(server.directory).listLibrary, undefined);
  });

  it("export and import: the same house, assets included", async () => {
    const client = createClient(server.settings);
    const archive = await (await fetch(client.exportUrl("with-history"))).blob();
    const plan = await client.importProject(archive, { dryRun: true });
    assert.deepStrictEqual(plan, { key: "with-history", name: "History", changes: [], problems: [] });
    await assert.rejects(client.importProject(archive, {}), failsWith(409, "key-taken"));
    await client.importProject(archive, { key: "imported", name: "Imported" });
    assert.deepStrictEqual(await client.readDesign("imported"), await client.readDesign("with-history"));
    assert.deepStrictEqual(await client.listAssets("imported"), await client.listAssets("with-history"));
  });

  it("import repairs a bare design, refuses nonsense and leaves nothing behind", async () => {
    const client = createClient(server.settings);
    const turned = {
      ...house,
      rooms: house.rooms.map((room) => ({ ...room, walls: {}, footprint: [...room.footprint].reverse() })),
    };
    const file = new Blob([JSON.stringify(turned)]);
    const report = await client.importProject(file, { key: "turned", dryRun: true });
    assert.strictEqual(report.changes.length, house.rooms.length);
    assert.ok(!(await server.storage.listKeys()).includes("turned"));
    await client.importProject(file, { key: "turned" });
    assert.ok((await server.storage.listKeys()).includes("turned"));
    for (const content of ["{}", "nonsense", "\x1f\x8bnot really gzip"]) {
      await assert.rejects(client.importProject(new Blob([content]), { key: "bad" }), (error: unknown) => {
        assert.strictEqual((error as DollhouseApiError).status, 422);
        return true;
      });
    }
    assert.ok(!(await server.storage.listKeys()).includes("bad"));
  });

  it("every endpoint of the contract is routed", async () => {
    for (const name of ENDPOINT_NAMES) {
      const { method, path } = ENDPOINTS[name];
      const url = path.replace("{key}", "missing").replace("{path}", "a.png").replace("{id}", "1");
      const response = await send(url, { method, headers: own, ...(method === "GET" ? {} : { body: "{}" }) });
      const text = await response.text();
      assert.ok(!text.includes("no-endpoint") && response.status !== 500, `${name}: ${response.status} ${text}`);
    }
  });

  it("read-only middleware has only what a visitor needs", async () => {
    const visitor = await startServer({ readOnly: true });
    try {
      for (const name of ENDPOINT_NAMES) {
        const { method, path, ...rest } = ENDPOINTS[name];
        const url = path.replace("{key}", "missing").replace("{path}", "a.png").replace("{id}", "1");
        const response = await fetch(`${visitor.url}${url}`, { method, headers: { "X-Dollhouse": "1" } });
        const closed = (await response.text()).includes("no-endpoint");
        assert.strictEqual(closed, !("visitor" in rest), name);
      }
    } finally {
      await visitor.close();
    }
  });
});
