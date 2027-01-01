/*
 * Generator of events.ts: the typed module a host imports to get autocomplete on event names.
 * Derived from the design by the server right after every design save, never uploaded by a browser.
 * The first line carries the revision of the design, a stale file is recognised by it and generated again on read.
 * List of events is empty until icons exist (stage 7).
 */
export function generateEventsModule(events: readonly string[], designRevision: string): string {
  return `// design-revision: ${designRevision}
// GENERATED from design.json on every save, do not edit
export const DOLLHOUSE_EVENTS = ${JSON.stringify([...events].sort())} as const;
export type DollhouseEventName = (typeof DOLLHOUSE_EVENTS)[number];
`;
}

export function eventsModuleRevision(source: string): string | null {
  return /^\/\/ design-revision: (\S+)$/m.exec(source)?.[1] ?? null;
}
