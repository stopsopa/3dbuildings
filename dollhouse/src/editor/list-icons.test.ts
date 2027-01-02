import assert from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { EDITORS } from "../plugins/editors.generated.ts";
import { findRuntime } from "../plugins/registry.ts";
import { levelIcon, roomIcon } from "./list-icons.ts";

const css = readFileSync(new URL("../../vendor/gcp-css/gcp-css-icons.css", import.meta.url), "utf8");
const isThere = (name: string) => css.includes(`.gcp-icon[data-icon="${name}"] {`);

describe("icons of the lists", () => {
  it("everything in the catalogue has one, a missing one would be a full square", () => {
    const listed = EDITORS.filter(({ id }) =>
      ["furniture", "living", "prop", "hose", "street"].includes(findRuntime(id)?.kind ?? ""),
    );
    assert.ok(listed.length > 40);
    const missing = listed.map(({ id }) => id).filter((id) => !isThere(id));
    assert.deepStrictEqual(missing, [], "add them to vendor/gcp-css/gcp-css-icons.css");
  });

  it("rooms by their name, any other room has a plan", () => {
    const names = ["Bathroom", "Bedroom", "Child's room", "Landing", "Terrace", "Kitchen", "Living room", "Hall"];
    const icons = names.map(roomIcon);
    assert.deepStrictEqual(icons.slice(0, 5), [
      "furniture.bath",
      "furniture.bed",
      "room-child",
      "stairs",
      "room-terrace",
    ]);
    for (const icon of [...icons, "room", ...["Garage", "Office", "Laundry", "WC", "Dining room"].map(roomIcon)]) {
      assert.ok(isThere(icon), icon);
    }
    assert.deepStrictEqual([roomIcon("L-shaped"), roomIcon(undefined)], ["room", "room"]);
  });

  it("floors by their number, cellars and very high ones have a plain one", () => {
    const levels = [-3, 0, 3, 6, 9, 12].map((elevation) => ({ id: `l${elevation}`, elevation }));
    const icons = levels.map(({ id }) => levelIcon(levels, id));
    assert.deepStrictEqual(icons, ["floor", "floor-g", "floor-1", "floor-2", "floor-3", "floor"]);
    assert.ok([...icons, "layer-roof", "layer-garden"].every(isThere));
  });
});
