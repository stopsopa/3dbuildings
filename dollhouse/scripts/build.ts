/*
 * Builds everything into dist/. esbuild only strips and bundles, types are checked by "pnpm run type".
 *
 *   pnpm run build                 build once and print the size table
 *
 *   dist/public/    the only folder a web server has to expose: hashed bundles, manifest.json, stable loader dollhouse.js
 *   dist/example/   script of the example app pages
 *   dist/lib/       entry points of the npm package (bundler hosts and node)
 *
 * Viewer is one self-contained file. Editor, tuner and project list share chunks. Files of the previous build are removed
 * last, so a page served meanwhile does not break.
 */
import * as esbuild from "esbuild";
import { createHash } from "node:crypto";
import { existsSync, globSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import type { AssetIndex } from "../src/client/client.ts";
import type { TextureFiles, Theme, ThemeIndex } from "../src/theme-api/theme.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

const COMMON = {
  absWorkingDir: ROOT,
  bundle: true,
  format: "esm",
  target: "es2022",
  metafile: true,
  logLevel: "warning",
  // ace files also support CommonJS loaders, here they register themselves in window.ace
  logOverride: { "commonjs-variable-in-esm": "silent" },
} satisfies esbuild.BuildOptions;

const BROWSER = {
  ...COMMON,
  platform: "browser",
  minify: true,
  entryNames: "[name].[hash]",
  chunkNames: "chunks/[name].[hash]",
} satisfies esbuild.BuildOptions;

export type BuildResult = {
  /** stable name -> file in dist/public */
  files: Record<string, string>;
  /** sources bundled into each file of dist/public, for tests */
  inputs: Record<string, string[]>;
};

/** "viewer.js" -> "dollhouse-viewer.ABCD1234.js" */
function entryFiles(metafile: esbuild.Metafile, outDir: string, names: Record<string, string>): Record<string, string> {
  const files: Record<string, string> = {};
  for (const [path, output] of Object.entries(metafile.outputs)) {
    const name = output.entryPoint && names[output.entryPoint];
    if (name) {
      files[`${name}.js`] = relative(outDir, join(ROOT, path));
      if (output.cssBundle) {
        files[`${name}.css`] = relative(outDir, join(ROOT, output.cssBundle));
      }
    }
  }
  return files;
}

async function removeOthers(directory: string, keep: Set<string>): Promise<void> {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    const file = join(entry.parentPath, entry.name);
    if (entry.isFile() && !keep.has(file)) {
      await rm(file, { force: true });
    }
  }
}

/** each theme is a file of its own with its textures beside it, a visitor gets only the one which is shown */
async function buildThemes(publicDir: string): Promise<string[]> {
  const source = join(ROOT, "src/themes");
  const ids = globSync("*/theme.ts", { cwd: source })
    .map((file) => dirname(file))
    .sort();
  const index: ThemeIndex = {};
  const files: string[] = [];
  for (const id of ids) {
    const outdir = join(publicDir, "themes", id);
    /** under a name which changes with the content. Returns its address, relative to the index */
    const copy = async (from: string, name: string, ending: string): Promise<string> => {
      const content = await readFile(from);
      const hash = createHash("sha256").update(content).digest("hex").slice(0, 8).toUpperCase();
      const target = join(outdir, `${name}.${hash}.${ending}`);
      await writeFile(target, content);
      files.push(target);
      return `${id}/${basename(target)}`;
    };
    const { metafile } = await esbuild.build({
      ...BROWSER,
      entryPoints: { theme: `src/themes/${id}/theme.ts` },
      outdir,
    });
    const script = Object.keys(metafile.outputs)[0] as string;
    files.push(join(ROOT, script));
    const { default: theme } = (await import(join(source, id, "theme.ts"))) as { default: Theme };
    const textures: ThemeIndex[string]["textures"] = {};
    for (const file of globSync("textures/*.webp", { cwd: join(source, id) }).sort()) {
      const [name, map] = basename(file).split(".") as [string, keyof TextureFiles];
      const address = await copy(join(source, id, file), `${name}.${map}`, "webp");
      textures[name] = { ...(textures[name] as TextureFiles), [map]: address };
    }
    const models: Record<string, string> = {};
    for (const file of globSync("models/*.glb", { cwd: join(source, id) }).sort()) {
      models[`${id}/${basename(file)}`] = await copy(join(source, id, file), basename(file, ".glb"), "glb");
    }
    const picture = join(source, id, "thumbnail.webp");
    index[id] = {
      label: theme.label,
      script: relative(join(publicDir, "themes"), join(ROOT, script)),
      textures,
      models,
      ...(existsSync(picture) ? { thumbnail: await copy(picture, "thumbnail", "webp") } : {}),
    };
  }
  const list = join(publicDir, "themes", "index.json");
  await writeFile(list, `${JSON.stringify(index, null, 2)}\n`);
  return [...files, list];
}

/** files of builtin elements, asked for only by houses which use them */
async function buildAssets(publicDir: string): Promise<string[]> {
  const source = join(ROOT, "src/plugins");
  const index: AssetIndex = { models: {} };
  const files: string[] = [];
  await mkdir(join(publicDir, "assets/models"), { recursive: true });
  for (const file of globSync("*/*/models/*.glb", { cwd: source }).sort()) {
    const content = await readFile(join(source, file));
    const hash = createHash("sha256").update(content).digest("hex").slice(0, 8).toUpperCase();
    const address = `models/${basename(file, ".glb")}.${hash}.glb`;
    await writeFile(join(publicDir, "assets", address), content);
    files.push(join(publicDir, "assets", address));
    index.models[file] = address;
  }
  const list = join(publicDir, "assets/index.json");
  await writeFile(list, `${JSON.stringify(index, null, 2)}\n`);
  return [...files, list];
}

export async function build(dist: string = join(ROOT, "dist")): Promise<BuildResult> {
  const publicDir = join(dist, "public");
  const exampleDir = join(dist, "example");
  const libDir = join(dist, "lib");

  const [viewer, admin, loader, example, libBrowser, libNode] = await Promise.all([
    esbuild.build({ ...BROWSER, entryPoints: { "dollhouse-viewer": "src/viewer/index.ts" }, outdir: publicDir }),
    esbuild.build({
      ...BROWSER,
      entryPoints: {
        "dollhouse-editor": "src/editor/index.ts",
        "dollhouse-tuner": "src/tuner/index.ts",
        "dollhouse-projects": "src/projects/index.ts",
      },
      splitting: true,
      outdir: publicDir,
    }),
    esbuild.build({
      ...BROWSER,
      entryPoints: { dollhouse: "src/loader.ts" },
      entryNames: "[name]",
      outdir: publicDir,
    }),
    esbuild.build({ ...BROWSER, entryPoints: { page: "src/example/page.ts" }, splitting: true, outdir: exampleDir }),
    esbuild.build({
      ...COMMON,
      platform: "browser",
      entryPoints: {
        viewer: "src/viewer/index.ts",
        editor: "src/editor/index.ts",
        tuner: "src/tuner/index.ts",
        projects: "src/projects/index.ts",
      },
      packages: "external",
      splitting: true,
      outdir: libDir,
    }),
    esbuild.build({
      ...COMMON,
      platform: "node",
      // the example app stays out of the package: only its exports are wanted
      define: { "import.meta.main": "false" },
      minifySyntax: true,
      entryPoints: { middleware: "dollhouseMiddleware.ts" },
      packages: "external",
      outdir: libDir,
    }),
  ]);

  const files = {
    ...entryFiles(viewer.metafile, publicDir, { "src/viewer/index.ts": "viewer" }),
    ...entryFiles(admin.metafile, publicDir, {
      "src/editor/index.ts": "editor",
      "src/tuner/index.ts": "tuner",
      "src/projects/index.ts": "projects",
    }),
  };
  const page = entryFiles(example.metafile, exampleDir, { "src/example/page.ts": "page" });
  await mkdir(publicDir, { recursive: true });
  await writeFile(join(publicDir, "manifest.json"), `${JSON.stringify({ files }, null, 2)}\n`);
  await writeFile(
    join(exampleDir, "manifest.json"),
    `${JSON.stringify({ script: page["page.js"], styles: page["page.css"] }, null, 2)}\n`,
  );

  const extraFiles = [...(await buildThemes(publicDir)), ...(await buildAssets(publicDir))];

  const outputs = [viewer, admin, loader, example, libBrowser, libNode].flatMap(({ metafile }) =>
    Object.entries(metafile.outputs),
  );
  const keep = new Set(outputs.map(([path]) => join(ROOT, path)));
  extraFiles.forEach((file) => keep.add(file));
  keep.add(join(publicDir, "manifest.json"));
  keep.add(join(exampleDir, "manifest.json"));
  await Promise.all([publicDir, exampleDir, libDir].map((directory) => removeOthers(directory, keep)));

  const inputs = Object.fromEntries(
    [viewer, admin, loader].flatMap(({ metafile }) =>
      Object.entries(metafile.outputs).map(([path, output]) => [
        relative(publicDir, join(ROOT, path)),
        Object.keys(output.inputs),
      ]),
    ),
  );
  return { files, inputs };
}

type Sizes = Record<string, { raw: number; gzip: number }>;

/** information, never a gate */
async function printSizes(dist: string, { inputs }: BuildResult): Promise<void> {
  const record = join(dist, "sizes.json");
  const before = JSON.parse(await readFile(record, "utf8").catch(() => "{}")) as Sizes;
  const sizes: Sizes = {};
  for (const file of Object.keys(inputs)) {
    const content = await readFile(join(dist, "public", file));
    const name = file.replace(/\.[A-Z0-9]{8}\./, ".");
    const size = sizes[name] ?? { raw: 0, gzip: 0 };
    sizes[name] = { raw: size.raw + content.length, gzip: size.gzip + gzipSync(content).length };
  }
  await writeFile(record, JSON.stringify(sizes));
  const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} kB`;
  console.table(
    Object.fromEntries(
      Object.entries(sizes).map(([name, { raw, gzip }]) => {
        const old = before[name];
        const change = old ? `${gzip >= old.gzip ? "+" : ""}${kb(gzip - old.gzip)}` : "new";
        return [name, { raw: kb(raw), gzip: kb(gzip), "change (gzip)": change }];
      }),
    ),
  );
}

if (import.meta.main) {
  const dist = join(ROOT, "dist");
  const result = await build(dist);
  await printSizes(dist, result);
  console.log(`built into ${basename(ROOT)}/dist`);
}
