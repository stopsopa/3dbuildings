import assert from "node:assert";
import { describe, it } from "node:test";
import { ShaderLib } from "three";

import { allHouses } from "../../../tests/helpers/fixtures.ts";
import { buildScene } from "../../core/build.ts";
import { SLOTS } from "../../theme-api/slots.ts";
import theme from "../../themes/generic/theme.ts";
import { groupGlass, withShine } from "./glass.ts";
import { lookOf, plainLook } from "./look.ts";

describe("glass", () => {
  it("this version of three.js has the place where shine is added", () => {
    const changed = withShine(ShaderLib.standard.fragmentShader);
    assert.match(changed ?? "", /dhReflectivity[\s\S]*#include <opaque_fragment>/);
    // what the inserted line reads
    for (const needed of ["vViewPosition", "diffuseColor", "#include <normal_fragment_begin>"]) {
      assert.ok(ShaderLib.standard.fragmentShader.includes(needed), needed);
    }
    assert.strictEqual(withShine("void main() {}"), null);
  });

  it("panes are grouped by floor and side, none is lost", () => {
    const { design } = allHouses().find(({ key }) => key === "example-family-house") ?? { design: null };
    const { parts } = buildScene(design);
    const groups = groupGlass(parts);
    const expected = parts
      .flatMap((part) => part.groups)
      .filter(({ slot }) => slot === "glass")
      .reduce((sum, { count }) => sum + count, 0);
    assert.strictEqual(
      groups.reduce((sum, { positions }) => sum + positions.length / 3, 0),
      expected,
    );
    assert.strictEqual(new Set(groups.map(({ key }) => key)).size, groups.length);
    for (const { key, normals } of groups) {
      const [axis, sign] = [key.at(key.lastIndexOf(" ") + 1), key.endsWith("-1") ? -1 : 1];
      const index = ["x", "y", "z"].indexOf(axis as string);
      assert.ok(
        normals.every((value, position) => position % 3 !== index || value * sign > 0.5),
        key,
      );
    }
  });
});

describe("look", () => {
  it("every surface has one, with and without a theme", () => {
    const files = { albedo: "a", normal: "n", roughness: "r" };
    const look = lookOf(theme, { plaster: files }, "/themes/");
    assert.deepStrictEqual(Object.keys(look).sort(), Object.keys(SLOTS).sort());
    assert.strictEqual(look["wall.exterior.primary"].texture?.files.albedo, "/themes/a");
    // set of pictures which is not there: plain colour instead of an error
    assert.strictEqual(look["wall.exterior.secondary"].texture, undefined);
    assert.strictEqual(plainLook().selection.color, SLOTS.selection);
  });
});
