/*
 * Generator of events.ts: the typed module a host imports to get autocomplete on event names.
 * Derived from the design by the server right after every design save, never uploaded by a browser.
 * The first line carries the revision of the design, a stale file is recognised by it and generated again on read.
 *
 * DOLLHOUSE_EVENTS_REVISION is another thing: it changes only when events or icons do. The viewer, given the module a
 * host was built with, compares it with the house it has loaded and says what is different.
 */
import type { Design } from "./schema/types.ts";

/** what a host hands over to the viewer: import * as events from "./events.ts" */
export type EventsModule = {
  DOLLHOUSE_EVENTS: readonly string[];
  DOLLHOUSE_ICONS: Readonly<Record<string, string>>;
  DOLLHOUSE_EVENTS_REVISION: string;
};

const sorted = (values: readonly string[]) => [...values].sort();
/** first line of a file made by another version of this generator is not recognised, so it is made again */
const HEAD = "// dollhouse events 2, design-revision: ";

/** FNV-1a: short, the same in a browser and on a server, nothing secret depends on it */
function hashOf(text: string): string {
  let hash = 0x811c9dc5;
  for (const char of new TextEncoder().encode(text)) {
    hash = Math.imul(hash ^ char, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function eventsOf({ events, icons }: Pick<Design, "events" | "icons">): EventsModule {
  const names = sorted(events);
  const byIcon = Object.fromEntries(
    sorted(icons.map(({ id }) => id)).flatMap((id) => {
      const event = icons.find((icon) => icon.id === id)?.event;
      return event === undefined ? [] : [[id, event]];
    }),
  );
  return {
    DOLLHOUSE_EVENTS: names,
    DOLLHOUSE_ICONS: byIcon,
    DOLLHOUSE_EVENTS_REVISION: hashOf(JSON.stringify([names, byIcon])),
  };
}

export function generateEventsModule(design: Pick<Design, "events" | "icons">, designRevision: string): string {
  const { DOLLHOUSE_EVENTS, DOLLHOUSE_ICONS, DOLLHOUSE_EVENTS_REVISION } = eventsOf(design);
  return `${HEAD}${designRevision}
// GENERATED from design.json on every save, do not edit
export const DOLLHOUSE_EVENTS = ${JSON.stringify(DOLLHOUSE_EVENTS)} as const;
export type DollhouseEventName = (typeof DOLLHOUSE_EVENTS)[number];
/** id of an icon -> event it sends */
export const DOLLHOUSE_ICONS = ${JSON.stringify(DOLLHOUSE_ICONS, null, 2)} as const;
/** changes when events or icons change, not with the rest of the house */
export const DOLLHOUSE_EVENTS_REVISION = ${JSON.stringify(DOLLHOUSE_EVENTS_REVISION)};
`;
}

export function eventsModuleRevision(source: string): string | null {
  return /^\/\/ dollhouse events 2, design-revision: (\S+)$/m.exec(source)?.[1] ?? null;
}
