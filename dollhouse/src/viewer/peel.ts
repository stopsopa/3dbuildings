/*
 * Taking the house apart from the top, to look inside. Pure: what is off at a step, and how high it is lifted while it
 * goes.
 *
 * Each step hides everything above one floor. The roof of the highest floor is a step of its own, a roof over a lower
 * floor (extension, porch) leaves together with the floor above that one.
 */
export type PeelLevel = { id: string; name: string; elevation: number; roof: boolean };
/** by peelKey(): metres above its place, null = not shown at all */
export type Lifts = Map<string, number | null>;

export const LIFT_MS = 300;
const LIFT_HEIGHT = 2.5;

/** a floor and its roof move apart */
export const peelKey = (level: string, roof: boolean): string => (roof ? `${level} roof` : level);

/** levels which have rooms. The lowest one always stays */
export function peelOrder(levels: readonly PeelLevel[]): PeelLevel[] {
  return [...levels].sort((a, b) => b.elevation - a.elevation);
}

/** what is on top at every step. level: the floor which is the highest one then */
export function peelSteps(levels: readonly PeelLevel[]): { label: string; level: PeelLevel; roof: boolean }[] {
  const order = peelOrder(levels);
  const open = order.map((level) => ({ label: level.name, level, roof: false }));
  const [top] = order;
  return top?.roof ? [{ label: "Roof", level: top, roof: true }, ...open] : open;
}

export const clampPeel = (step: number, levels: readonly PeelLevel[]): number =>
  Math.min(Math.max(0, Math.round(step)), Math.max(0, peelSteps(levels).length - 1));

/** progress from 0 (as before) to 1 (as wanted) */
export function liftsAt(levels: readonly PeelLevel[], before: number, wanted: number, progress: number): Lifts {
  const order = peelOrder(levels);
  const first = order[0]?.roof ? 1 : 0;
  /** step at which it goes */
  const lift = (goesAt: number): number | null => {
    const [was, will] = [before >= goesAt, wanted >= goesAt];
    if (was === will) {
      return will ? null : 0;
    }
    const gone = will ? progress : 1 - progress;
    // starts slowly, as something heavy would
    return gone >= 1 ? null : gone ** 2 * LIFT_HEIGHT;
  };
  return new Map(
    order.flatMap(({ id, roof }, index): [string, number | null][] => [
      [peelKey(id, false), lift(index + 1 + first)],
      ...(roof ? [[peelKey(id, true), lift(index + first)] as [string, number | null]] : []),
    ]),
  );
}
