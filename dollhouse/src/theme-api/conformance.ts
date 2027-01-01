/*
 * Conformance suite of themes, run by three lines beside each theme. Node only. Grows with the theme contract.
 */
import assert from "node:assert";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import sharp from "sharp";

import type { Theme } from "./theme.ts";
import { TEXTURE_MAPS, themedSlots } from "./theme.ts";

const MAX_TEXTURE = 1024;

/** url: import.meta.url of the test beside the theme */
export function runThemeConformance(url: string, theme: Theme): void {
  const textures = new URL("textures/", url);
  const files = existsSync(textures) ? readdirSync(textures) : [];
  const used = new Set(
    Object.values(theme.slots).flatMap(({ texture }) =>
      texture ? TEXTURE_MAPS.map((map) => `${texture}.${map}.webp`) : [],
    ),
  );

  describe(`theme ${theme.id}`, () => {
    it("lives in the directory named like it", () => {
      assert.ok(new URL(".", url).pathname.endsWith(`/themes/${theme.id}/`));
      assert.strictEqual(theme.apiVersion, 1);
      assert.ok(theme.label);
    });

    it("answers every surface, and no others", () => {
      assert.deepStrictEqual(Object.keys(theme.slots).sort(), [...themedSlots].sort());
      for (const [slot, { color, texture, repeatMeters, roughness }] of Object.entries(theme.slots)) {
        assert.match(color, /^#[0-9a-f]{6}$/i, slot);
        assert.ok(roughness >= 0 && roughness <= 1, slot);
        assert.strictEqual(texture === undefined, repeatMeters === undefined, `${slot}: texture needs repeatMeters`);
      }
    });

    it("textures: all there, none left over, webp of a good size, licence written down", async () => {
      assert.deepStrictEqual([...files].sort(), [...used].sort());
      const assets = readFileSync(new URL("ASSETS.md", url), "utf8");
      for (const file of files) {
        const { format, width, height } = await sharp(new URL(file, textures).pathname).metadata();
        assert.strictEqual(format, "webp", file);
        assert.ok(width === height && Number.isInteger(Math.log2(width)) && width <= MAX_TEXTURE, file);
        assert.ok(assets.includes(`\`${file.split(".")[0]}\``), `${file} is not in ASSETS.md`);
      }
    });

    it("imports only the theme contract", () => {
      const source = readFileSync(new URL("theme.ts", url), "utf8");
      for (const [, from] of source.matchAll(/from "([^"]+)"/g)) {
        assert.strictEqual(from, "../../theme-api/index.ts");
      }
    });
  });
}
