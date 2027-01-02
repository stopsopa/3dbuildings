import assert from "node:assert";
import { describe, it } from "node:test";

import { readDefault } from "../../tests/helpers/fixtures.ts";
import { eventsGuideRevision, generateEventsGuide } from "./events-guide.ts";

describe("guide to the events of a house", () => {
  const family = readDefault("example-family-house");

  it("names every event with its icon and place, and gives code for each", () => {
    const text = generateEventsGuide(family, "abc123");
    assert.strictEqual(eventsGuideRevision(text), "abc123");
    for (const { id, event, label } of family.icons) {
      assert.ok(text.includes(`| \`${event}\` | ${label} | \`${id}\` |`), id);
      assert.ok(text.includes(`case "${event}": // ${label}`), event);
    }
    assert.match(text, /\| sofa in Living room \|/);
    assert.match(text, /\| \w+ in the garden \|/);
  });

  it("text of the user stays one cell of the table. Unused events and icons without one are said", () => {
    const [first, second] = family.icons;
    assert.ok(first && second);
    const { event: _none, ...mute } = second;
    const text = generateEventsGuide(
      { ...family, icons: [{ ...first, label: "a | b\nc" }, mute], events: [first.event as string, "later.open"] },
      "1",
    );
    assert.ok(text.includes("| a \\| b c |"));
    assert.match(text, /no icon sends them: `later\.open`/);
    assert.ok(text.includes(`send nothing: ${second.label} (\`${second.id}\`)`));
    assert.match(generateEventsGuide({ ...family, icons: [], events: [] }, "1"), /No icon sends an event yet/);
  });
});
