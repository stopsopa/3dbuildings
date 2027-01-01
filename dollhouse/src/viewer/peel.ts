/*
 * Taking the house apart from the top, floor by floor, to look inside. Pure: which floors are off at a step, and how high
 * a floor is lifted while it goes. Roofs join as a step of their own in stage 4.
 */
export type PeelLevel = { id: string; name: string; elevation: number };
/** metres above its place, null = not shown at all */
export type Lifts = Map<string, number | null>;

export const LIFT_MS = 300;
const LIFT_HEIGHT = 2.5;

/** levels which have rooms. The lowest one always stays */
export function peelOrder(levels: readonly PeelLevel[]): PeelLevel[] {
  return [...levels].sort((a, b) => b.elevation - a.elevation);
}

export const clampPeel = (step: number, levels: readonly PeelLevel[]): number =>
  Math.min(Math.max(0, Math.round(step)), Math.max(0, levels.length - 1));

/** progress from 0 (as before) to 1 (as wanted) */
export function liftsAt(levels: readonly PeelLevel[], before: number, wanted: number, progress: number): Lifts {
  return new Map(
    peelOrder(levels).map(({ id }, index) => {
      const [was, will] = [index < before, index < wanted];
      if (was === will) {
        return [id, will ? null : 0];
      }
      const gone = will ? progress : 1 - progress;
      // starts slowly, as something heavy would
      return [id, gone >= 1 ? null : gone ** 2 * LIFT_HEIGHT];
    }),
  );
}
