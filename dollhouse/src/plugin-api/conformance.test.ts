/*
 * The suite has to catch mistakes: a deliberately broken copy of an element, one mistake at a time.
 */
import assert from "node:assert";
import { describe, it } from "node:test";
import * as v from "valibot";

import editor from "../plugins/window/casement/editor.ts";
import runtime from "../plugins/window/casement/runtime.ts";
import { complaintsOf } from "./conformance.ts";
import type { ElementEditor } from "./editor.ts";
import type { OpeningRuntime } from "./index.ts";
import { box } from "./index.ts";

const window = runtime as OpeningRuntime;

describe("conformance suite catches", () => {
  const cases: [name: string, runtime: Partial<OpeningRuntime>, editor: Partial<ElementEditor>, expected: RegExp][] = [
    [
      "too big",
      { build: (_p, { width }) => [box("glass", [0, 0, 0], [width + 0.1, 1, 0.1])] },
      {},
      /bigger than its place/,
    ],
    ["unknown slot", { build: () => [box("missing", [0, 0, 0], [0.1, 0.1, 0.1])] }, {}, /unknown slots: missing/],
    ["flat", { build: () => [box("glass", [0, 0, 0], [0.1, 0.1, 0])] }, {}, /without area/],
    ["not a number", { build: () => [box("glass", [0, 0, 0], [Number.NaN, 1, 1])] }, {}, /not numbers/],
    ["turned inside out", { build: () => [box("glass", [0.1, 0.1, 0.1], [0, 0, 0])] }, {}, /not a closed body/],
    [
      "crash",
      {
        build: () => {
          throw new Error("oops");
        },
      },
      {},
      /throws oops/,
    ],
    [
      "too heavy",
      { build: () => Array.from({ length: 500 }, () => box("glass", [0, 0, 0], [0.1, 0.1, 0.1])) },
      {},
      /60\d\d triangles/,
    ],
    ["missing help", {}, { help: {} }, /"sashes" has no complete help/],
    ["other params", {}, { params: v.strictObject({ sill: v.boolean() }) }, /different params/],
    ["bad default", { defaults: { ...window.defaults, sashes: 99 } }, {}, /defaults do not pass/],
  ];
  for (const [name, brokenRuntime, brokenEditor, expected] of cases) {
    it(name, () => {
      const complaints = complaintsOf({ ...window, ...brokenRuntime }, { ...editor, ...brokenEditor });
      assert.match(complaints.join("\n"), expected);
    });
  }
});
