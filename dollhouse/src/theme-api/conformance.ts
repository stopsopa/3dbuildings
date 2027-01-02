/*
 * Conformance suite of themes, run by three lines beside each theme. Node only. Grows with the theme contract.
 */
import assert from "node:assert";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import sharp from "sharp";

import { readDefault } from "../../tests/helpers/fixtures.ts";
import { complete, readModels } from "../../tools/models.ts";
import { buildScene } from "../core/build.ts";
import { decorate } from "../core/decorations.ts";
import type { Part, Shape } from "../core/parts.ts";
import { boundsOf } from "../core/parts.ts";
import { validateConfigLayer } from "../core/schema/validate.ts";
import { complaintsOf } from "../plugin-api/conformance.ts";
import { findEditor } from "../plugins/editor-registry.ts";
import { dress, THEME_MODEL, THEMED_ELEMENTS } from "../plugins/registry.ts";
import { isSlot } from "./slots.ts";
import type { Theme } from "./theme.ts";
import { DECORATORS, SHADINGS, TEXTURE_MAPS, themedSlots } from "./theme.ts";

const MAX_TEXTURE = 1024;
const HEX = /^#[0-9a-f]{6}$/i;
/** models are stretched from a box of this size */
const UNIT = 1;
const ROUNDING = 0.001;
/** of everything a theme adds to the biggest example house */
const MAX_DECORATIONS = 60_000;
/** metres a decoration may stick out of the house */
const MOST_OUTSIDE = 1.5;
/** things beside doors */
const MOST_IN_GARDEN = 4;
const THUMBNAIL = { width: 320, height: 200 };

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

    it("drawing: known kinds and colours", () => {
      const { shading, userColors, edges, paper, background } = theme.render;
      assert.ok(SHADINGS.includes(shading) && ["keep", "tint", "ignore"].includes(userColors));
      for (const color of [edges, paper, background?.color, background?.grid]) {
        assert.ok(color === undefined || HEX.test(color), color);
      }
    });

    it("answers every element outside of the house, and no others", () => {
      assert.deepStrictEqual(Object.keys(theme.elements).sort(), THEMED_ELEMENTS.map(({ id }) => id).sort());
    });

    it("own shapes pass the same checks as the usual ones: sizes, holes, closed surfaces", () => {
      for (const runtime of THEMED_ELEMENTS) {
        const variant = theme.elements[runtime.id];
        const editor = findEditor(runtime.id);
        if (variant === undefined || variant === "usual" || "model" in variant || !editor) {
          continue;
        }
        assert.deepStrictEqual(complaintsOf(dress(runtime, theme), editor), [], runtime.id);
      }
    });

    it("what opens in the usual shape opens in the own one too", () => {
      const space = {
        ...{ width: 1.2, height: 1.2, thickness: 0.3, frame: { width: 0.06, depth: 0.07 } },
        joined: { left: false, right: false },
      };
      for (const runtime of THEMED_ELEMENTS) {
        const own = dress(runtime, theme);
        if ("leaves" in runtime && runtime.leaves && "leaves" in own) {
          const count = (leaves: typeof runtime.leaves) => leaves(runtime.defaults, space).length;
          const opens = count(runtime.leaves) === 0 || (own.leaves !== undefined && count(own.leaves) > 0);
          assert.ok(opens, `${runtime.id} cannot be opened`);
        }
      }
    });

    it("models: all there, none left over, each fills its box and has known surfaces", () => {
      const names = Object.values(theme.elements).flatMap((variant) =>
        variant !== "usual" && "model" in variant ? [variant.model] : [],
      );
      const directory = new URL("models/", url);
      assert.deepStrictEqual(existsSync(directory) ? readdirSync(directory).sort() : [], [...new Set(names)].sort());
      const assets = readFileSync(new URL("ASSETS.md", url), "utf8");
      for (const name of names) {
        const model = readModels().get(`${THEME_MODEL}${theme.id}/${name}`);
        assert.ok(model, name);
        assert.ok(assets.includes(`\`${name}\``), `${name} is not in ASSETS.md`);
        assert.ok(model.groups.every(({ slot }) => isSlot(slot)));
        const box = boundsOf([model as unknown as Part]);
        assert.ok(box);
        const wanted = { min: [-UNIT / 2, 0, -UNIT / 2], max: [UNIT / 2, UNIT, UNIT / 2] };
        for (const end of ["min", "max"] as const) {
          wanted[end].forEach((value, axis) => {
            assert.ok(
              Math.abs((box[end][axis] as number) - value) < ROUNDING,
              `${name}: ${end} ${axis} is not ${value}`,
            );
          });
        }
      }
    });

    it("recommends settings which are allowed", () => {
      const validated = validateConfigLayer(theme.config ?? {});
      assert.ok(validated.ok, JSON.stringify(validated));
    });

    it("decorations: finite, known surfaces, near the house, always the same, not too many", () => {
      const { decorators = {} } = theme;
      assert.ok(Object.keys(decorators).every((name) => (DECORATORS as readonly string[]).includes(name)));
      const design = readDefault("example-family-house");
      const scene = buildScene(design, theme);
      const made = decorate(design, scene, decorators);
      assert.deepStrictEqual(decorate(design, scene, decorators), made);
      const finite = ({ positions, normals }: Shape) => [...positions, ...normals].every(Number.isFinite);
      assert.ok(made.every(finite));
      assert.ok(made.every(({ groups }) => groups.every(({ slot }) => isSlot(slot))));
      const triangles = made.reduce((sum, { indices }) => sum + indices.length / 3, 0);
      assert.ok(triangles <= MAX_DECORATIONS, `${triangles} triangles`);
      const house = scene.bounds;
      for (const part of made) {
        const box = boundsOf([part]);
        const most = part.level === "site" ? MOST_IN_GARDEN : MOST_OUTSIDE;
        const inReach = box?.min.every(
          (value, axis) =>
            value > (house?.min[axis] ?? 0) - most && (box.max[axis] as number) < (house?.max[axis] ?? 0) + most,
        );
        assert.ok(inReach, `${part.label} is far from the house`);
      }
    });

    it("the house keeps its plan: rooms, holes and everything inside are the same", () => {
      const design = readDefault("example-family-house");
      const [usual, own] = [complete(buildScene(design)), complete(buildScene(design, theme))];
      const same = ({ parts }: typeof usual) =>
        parts.filter(({ kind }) => !["opening", "fence", "prop"].includes(kind)).map(({ label }) => label);
      assert.deepStrictEqual(same(own), same(usual));
      assert.deepStrictEqual(own.problems, usual.problems);
    });

    it("has a small picture of itself for the list of styles", async () => {
      const { format, width, height } = await sharp(new URL("thumbnail.webp", url).pathname).metadata();
      assert.deepStrictEqual({ format, width, height }, { format: "webp", ...THUMBNAIL });
    });

    it("imports only the theme contract", () => {
      const source = readFileSync(new URL("theme.ts", url), "utf8");
      for (const [, from] of source.matchAll(/from "([^"]+)"/g)) {
        assert.strictEqual(from, "../../theme-api/index.ts");
      }
    });
  });
}
