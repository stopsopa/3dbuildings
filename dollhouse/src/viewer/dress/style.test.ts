import assert from "node:assert";
import { describe, it } from "node:test";

import blocks from "../../themes/blocks/theme.ts";
import generic from "../../themes/generic/theme.ts";
import { backgroundOf, hasShapes, lookOf, styled, styleOf, themeLayer } from "./look.ts";

describe("styles", () => {
  it("drawing: as the theme was made, or any other one", () => {
    assert.deepStrictEqual(styleOf(generic.render, "theme"), {
      shading: "pbr",
      userColors: "keep",
      edges: null,
      paper: null,
    });
    assert.strictEqual(styleOf(blocks.render, "theme").shading, "flat");
    const lines = styleOf(blocks.render, "lines");
    assert.ok(lines.edges && lines.paper);
    assert.deepStrictEqual([lines.shading, lines.userColors], ["lines", "ignore"]);
    assert.strictEqual(styleOf(generic.render, "clay").edges, null);
    // its own ink and paper
    const own = styleOf({ shading: "lines", userColors: "ignore", edges: "#ffffff", paper: "#123456" }, "theme");
    assert.deepStrictEqual([own.edges, own.paper], ["#ffffff", "#123456"]);
  });

  it("surfaces: paper has one colour, facets no textures, glass stays glass", () => {
    const files = { albedo: "a", normal: "n", roughness: "r" };
    const look = lookOf(generic, { brick: files, plaster: files }, "/themes/");
    assert.strictEqual(look.chimney.texture?.files.albedo, "/themes/a");
    assert.strictEqual(styled(look, styleOf(generic.render, "theme")), look);
    const clay = styled(look, styleOf(generic.render, "clay"));
    assert.strictEqual(clay.chimney.color, clay["roof.covering.primary"].color);
    assert.strictEqual(clay.chimney.texture, undefined);
    assert.deepStrictEqual(clay.glass, look.glass);
    const flat = styled(look, styleOf(generic.render, "flat"));
    assert.strictEqual(flat.chimney.texture, undefined);
    assert.notStrictEqual(flat.chimney.color, "#ffffff");
  });

  it("what a theme brings along: background and settings. The plain one brings nothing", () => {
    assert.deepStrictEqual(themeLayer(generic), {});
    assert.deepStrictEqual([backgroundOf(generic.render), hasShapes(generic), hasShapes(blocks)], ["", false, true]);
    assert.strictEqual(themeLayer(blocks).lighting?.sky, "theme");
    assert.strictEqual(themeLayer(blocks).lighting?.sun?.intensity, 3.4);
    assert.strictEqual(
      backgroundOf({ shading: "pbr", userColors: "keep", background: { color: "#abcdef" } }),
      "linear-gradient(#abcdef, #abcdef)",
    );
  });
});
