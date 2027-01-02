/*
 * Older designs -> current version, in memory. Files are rewritten only when they are saved.
 * Every released version stays here, each has a fixture in tests/fixtures/versions.
 */
import { DEFAULT_WALLS, EMPTY_SITE } from "./schemas.ts";

type Document = Record<string, unknown>;
const isDocument = (value: unknown): value is Document =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** step N: version N -> N + 1 */
const STEPS: ((design: Document) => Document)[] = [
  // 0 -> 1: rooms were solid boxes, now they have walls
  (design) => ({
    ...design,
    walls: { ...DEFAULT_WALLS },
    rooms: Array.isArray(design["rooms"])
      ? design["rooms"].map((room: unknown) => (isDocument(room) ? { ...room, walls: {} } : room))
      : design["rooms"],
  }),
  // 1 -> 2: openings in walls
  (design) => ({ ...design, openings: [] }),
  // 2 -> 3: slabs (their thickness has a default), stairs, railings
  (design) => ({ ...design, stairs: [], railings: [] }),
  // 3 -> 4: roofs, and what stands beside the house
  (design) => ({ ...design, roofs: [], chimneys: [], porches: [], conservatories: [] }),
  // 4 -> 5: garden
  (design) => ({
    ...design,
    site: { ...EMPTY_SITE, ...(isDocument(design["site"]) ? design["site"] : {}) },
  }),
  // 5 -> 6: furniture. Finishes of rooms have defaults
  (design) => ({ ...design, furniture: [] }),
  // 6 -> 7: icons and their events
  (design) => ({ ...design, icons: [], events: [] }),
];

/** anything which is not an older design is returned as it is, validation speaks about it */
export function migrateDesign(input: unknown): unknown {
  let current = input;
  while (isDocument(current)) {
    const version = current["schemaVersion"];
    const step = typeof version === "number" ? STEPS[version] : undefined;
    if (!step) {
      break;
    }
    current = { ...step(current), schemaVersion: (version as number) + 1 };
  }
  return current;
}
