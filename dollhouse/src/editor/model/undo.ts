/*
 * Undo and redo of whole documents, in memory for the current session. Documents are never changed in place, so a step
 * costs only what is different.
 */
const MAX_STEPS = 500;

export type Undo<T> = ReturnType<typeof createUndo<T>>;

export function createUndo<T>(start: T) {
  let past: T[] = [];
  let future: T[] = [];
  let current = start;
  let lastMerge: string | null = null;

  return {
    current: () => current,
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    /** merge: steps with the same key after each other are one step (all of one drag). Returns false when nothing changed */
    apply(next: T, merge: string | null = null): boolean {
      if (next === current) {
        return false;
      }
      if (merge === null || merge !== lastMerge) {
        past = [...past, current].slice(-MAX_STEPS);
      }
      lastMerge = merge;
      future = [];
      current = next;
      return true;
    },
    undo(): boolean {
      const before = past.at(-1);
      if (before === undefined) {
        return false;
      }
      past = past.slice(0, -1);
      future = [current, ...future];
      current = before;
      lastMerge = null;
      return true;
    },
    redo(): boolean {
      const [next, ...rest] = future;
      if (next === undefined) {
        return false;
      }
      past = [...past, current];
      future = rest;
      current = next;
      lastMerge = null;
      return true;
    },
  };
}
