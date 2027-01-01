/*
 * Ids of entities. Nobody calls randomness directly: editor, tools and importers use the generator they were given,
 * so tests get predictable ids ("room-1") and production gets short random ones ("room-k3f9q2").
 */
export type IdGenerator = (prefix: string) => string;

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const RANDOM_LENGTH = 10;

/** taken: ids already present in the loaded document, never given again */
export function createRandomIds(taken: Iterable<string> = []): IdGenerator {
  const used = new Set(taken);
  return (prefix) => {
    for (;;) {
      const bytes = crypto.getRandomValues(new Uint8Array(RANDOM_LENGTH));
      const id = `${prefix}-${Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join("")}`;
      if (!used.has(id)) {
        used.add(id);
        return id;
      }
    }
  };
}

/** for tests and tools: same steps always give the same ids */
export function createSequentialIds(taken: Iterable<string> = []): IdGenerator {
  const used = new Set(taken);
  const counters = new Map<string, number>();
  return (prefix) => {
    for (;;) {
      const next = (counters.get(prefix) ?? 0) + 1;
      counters.set(prefix, next);
      const id = `${prefix}-${next}`;
      if (!used.has(id)) {
        used.add(id);
        return id;
      }
    }
  };
}
