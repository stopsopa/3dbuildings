/*
 * events.md of a project: every event its icons send, explained for who connects the house with a page, a person or an AI.
 * events.ts beside it has the same names for the compiler, this file has the words: what a visitor pressed, where it is,
 * what arrives, and code to start from. Made by the server after every save of the design, never edited.
 */
import type { Design, Icon } from "../core/schema/types.ts";

const HEAD = "<!-- dollhouse events guide 1, design-revision: ";

/** text of the user in a table: one line, and no end of a cell */
const cell = (text: string) => text.replace(/\s+/g, " ").replaceAll("|", "\\|").trim();

/** what the icon is on, in words: "sofa in Living room", "car in the garden" */
export function placeOf(design: Design, { anchor: { entityId } }: Icon): string {
  const { rooms, levels, furniture, site, openings } = design;
  const level = levels.find(({ id }) => id === entityId);
  const room = rooms.find(({ id }) => id === entityId);
  if (level) {
    return level.name || level.id;
  }
  if (room) {
    return room.name || room.id;
  }
  const item = furniture.find(({ id }) => id === entityId);
  const thing = [...site.props, ...site.ground, ...site.fences].find(({ id }) => id === entityId);
  const opening = openings.find(({ id }) => id === entityId);
  // "furniture.kitchen-run" -> "kitchen run"
  const nameOf = (type: string) => type.split(".").slice(1).join(" ").replaceAll("-", " ");
  if (item) {
    const around = rooms.find(({ id }) => id === item.roomId);
    return `${nameOf(item.type)}${around ? ` in ${around.name || around.id}` : ""}`;
  }
  return thing
    ? `${nameOf(thing.type)} in the garden`
    : entityId === "site"
      ? "garden"
      : opening
        ? nameOf(opening.type)
        : entityId;
}

export function generateEventsGuide(design: Design, designRevision: string): string {
  const icons = [...design.icons].sort((a, b) => (a.id < b.id ? -1 : 1));
  const names = [...design.events].sort();
  const sendersOf = (name: string) => icons.filter(({ event }) => event === name);
  const sent = names.filter((name) => sendersOf(name).length > 0);
  const silent = names.filter((name) => sendersOf(name).length === 0);
  const mute = icons.filter(({ event }) => event === undefined);
  const rows = sent.flatMap((name) =>
    sendersOf(name).map(
      (icon) => `| \`${name}\` | ${cell(icon.label)} | \`${icon.id}\` | ${cell(placeOf(design, icon))} |`,
    ),
  );
  const [first] = sent.flatMap((name) => sendersOf(name));
  const detail = {
    event: first?.event ?? "kitchen.open",
    iconId: first?.id ?? "icon-1",
    label: first?.label ?? "Kitchen",
    entityId: first?.anchor.entityId ?? "room-1",
  };
  const cases = (sent.length > 0 ? sent : ["kitchen.open"]).map(
    (name) => `    case ${JSON.stringify(name)}: // ${
      sendersOf(name)
        .map(({ label }) => cell(label))
        .join(", ") || "Kitchen"
    }
      break;`,
  );
  return `${HEAD}${designRevision} -->
<!-- GENERATED from design.json on every save, do not edit -->

# Events of this house

A visitor presses an icon on the house, the viewer tells your page the name of its event. What happens then is up to the
page: open a dialog, go to another address, show a price. The viewer does nothing by itself.

## The events

${
  rows.length > 0
    ? `| event | what the visitor pressed | id of the icon | where it is |
| ----- | ------------------------ | -------------- | ----------- |
${rows.join("\n")}`
    : "No icon sends an event yet."
}
${silent.length > 0 ? `\nIn the list of the house, but no icon sends them: ${silent.map((name) => `\`${name}\``).join(", ")}.\n` : ""}${
    mute.length > 0
      ? `\nIcons which only show their label and send nothing: ${mute.map(({ id, label }) => `${cell(label)} (\`${id}\`)`).join(", ")}.\n`
      : ""
  }
## What arrives

One DOM event for all of them, \`dollhouse:event\`, sent by the element \`<dollhouse-viewer>\`. It bubbles. Its \`detail\`:

\`\`\`json
${JSON.stringify(detail, null, 2)}
\`\`\`

- \`event\`: one of the names above. Several icons may send the same one
- \`iconId\`: which icon it was, stays the same when the icon is moved or renamed
- \`label\`: text of the icon, written for people, may change at any time. Do not compare it
- \`entityId\`: the thing, room or floor the icon is on

## Code to start from

\`\`\`js
const viewer = document.querySelector("dollhouse-viewer");

viewer.addEventListener("dollhouse:event", ({ detail }) => {
  switch (detail.event) {
${cases.join("\n")}
  }
});
\`\`\`

With TypeScript import the names from \`events.ts\` beside this file: a name which is gone is then an error when you build.

The page can also point at an icon, for a list of rooms beside the house: \`viewer.focusIcon("${detail.iconId}")\` turns the
house so that it is seen.
`;
}

export const eventsGuideRevision = (source: string): string | null =>
  source.startsWith(HEAD) ? (/design-revision: (\S+) -->/.exec(source)?.[1] ?? null) : null;
