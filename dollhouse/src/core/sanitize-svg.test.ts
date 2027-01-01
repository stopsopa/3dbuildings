import assert from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { FIXTURES } from "../../tests/helpers/fixtures.ts";
import { sanitizeSvg } from "./sanitize-svg.ts";

const HOSTILE = new URL("hostile/", FIXTURES);

/** looks at tags only: harmless text may contain any words */
const FORBIDDEN =
  /<(?!\/?(?:svg|g|path|rect|circle|use|text)\b)|<[^>]*(?:\son\w+\s*=|javascript|evil\.example|style=|xlink|\sdata:)/i;

describe("sanitizeSvg", () => {
  for (const file of readdirSync(HOSTILE)) {
    it(`${file}: nothing dangerous is left`, () => {
      const clean = sanitizeSvg(readFileSync(new URL(file, HOSTILE), "utf8"));
      assert.doesNotMatch(clean ?? "", FORBIDDEN);
      // cleaning what is clean changes nothing
      assert.strictEqual(clean === null ? null : sanitizeSvg(clean), clean);
    });
  }

  it("files which are not well-formed are refused as a whole", () => {
    for (const file of ["entity.svg", "unclosed.svg", "broken-attribute.svg", "really-html.svg"]) {
      assert.strictEqual(sanitizeSvg(readFileSync(new URL(file, HOSTILE), "utf8")), null, file);
    }
    assert.strictEqual(sanitizeSvg(""), null);
    assert.strictEqual(sanitizeSvg("just text"), null);
  });

  it("an ordinary icon survives", () => {
    const icon =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><defs><linearGradient id="a"><stop offset="0" stop-color="#fff"/></linearGradient></defs><g fill="url(#a)" stroke="currentColor"><path d="M3 9h18v12H3z"/><text x="1">A &amp; B</text></g></svg>';
    assert.strictEqual(sanitizeSvg(`<?xml version="1.0"?>\n<!-- made by hand -->\n${icon}\n`), icon);
  });
});
