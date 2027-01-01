/*
 * Taking the house apart from the top, to look inside. Pure: what is off at a step, and how high it is while it flies.
 * A floor speeds up until it is out of the picture, and comes back falling, so it hits the house at its fastest. What
 * happens then is in slam.ts.
 *
 * Each step hides everything above one floor. The roof of the highest floor is a step of its own, a roof over a lower
 * floor (extension, porch) leaves together with the floor above that one.
 */
export type PeelLevel = { id: string; name: string; elevation: number; roof: boolean };
/** by peelKey(): metres above its place, null = not shown at all */
export type Lifts = Map<string, number | null>;

/** from its place out of the picture */
export const RISE_MS = 900;
/** from out of the picture to its place */
export const FALL_MS = 520;
/** several at once go one after another */
const GAP_MS = 130;

/** a floor and its roof move apart */
export const peelKey = (level: string, roof: boolean): string => (roof ? `${level} roof` : level);
/** furniture of a floor goes with it, and may be hidden on its own */
export const insideKey = (level: string): string => `${level} inside`;
export const keyOfPart = ({ level, roof, inside }: { level: string; roof?: true; inside?: true }): string =>
  inside ? insideKey(level) : peelKey(level, roof === true);

/** always: seen through the windows too. Otherwise only on the floor which is open */
export function withInside(lifts: Lifts, levels: readonly PeelLevel[], peel: number, always: boolean): Lifts {
  const top = peelSteps(levels)[peel];
  const open = top && !top.roof && peel > 0 ? top.level.id : null;
  return new Map([
    ...lifts,
    ...levels.map(({ id }): [string, number | null] => {
      const lift = lifts.get(id);
      return [insideKey(id), always || id === open ? (lift ?? (lift === null ? null : 0)) : null];
    }),
  ]);
}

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

/** at which step each of them goes */
function goings(levels: readonly PeelLevel[]): [key: string, goesAt: number][] {
  const order = peelOrder(levels);
  const first = order[0]?.roof ? 1 : 0;
  return order.flatMap(({ id, roof }, index): [string, number][] => [
    [peelKey(id, false), index + 1 + first],
    ...(roof ? [[peelKey(id, true), index + first] as [string, number]] : []),
  ]);
}

/** nothing moves */
export const restingLifts = (levels: readonly PeelLevel[], peel: number): Lifts =>
  new Map(goings(levels).map(([key, goesAt]) => [key, peel >= goesAt ? null : 0]));

/** from: part of the whole way, 0 = in its place, 1 = out of the picture */
type Flight = { goesAt: number; up: boolean; from: number; start: number; ms: number };
/** step: what came back is what this step takes off. strength: from 0 to 1 = fell the whole way */
export type Landing = { step: number; strength: number };

export function createFlights() {
  const flights = new Map<string, Flight>();
  const shareOf = ({ up, from, start, ms }: Flight, now: number): number => {
    const gone = now >= start + ms ? 1 : Math.max(0, (now - start) / ms);
    return up ? from + (1 - from) * gone ** 3 : from * (1 - gone ** 2);
  };
  const isOver = ({ start, ms }: Flight, now: number) => now >= start + ms;
  return {
    /** what is still flying turns back from where it is, the rest flies on */
    change(levels: readonly PeelLevel[], before: number, wanted: number, now: number): void {
      const up = wanted > before;
      for (const [key, goesAt] of goings(levels)) {
        if (goesAt > Math.min(before, wanted) && goesAt <= Math.max(before, wanted)) {
          const flight = flights.get(key);
          const from = flight ? shareOf(flight, now) : up ? 0 : 1;
          // the highest one leaves first and comes back last
          const waits = (up ? goesAt - before - 1 : before - goesAt) * GAP_MS;
          flights.set(key, { goesAt, up, from, start: now + waits, ms: up ? RISE_MS : FALL_MS * Math.sqrt(from) });
        }
      }
    },
    /** height: metres to fly to be out of the picture */
    at(levels: readonly PeelLevel[], peel: number, now: number, height: number): Lifts {
      const lifts = restingLifts(levels, peel);
      for (const [key, flight] of flights) {
        const share = shareOf(flight, now);
        if (lifts.has(key)) {
          lifts.set(key, share >= 1 ? null : share * height);
        }
      }
      return lifts;
    },
    /** what hit the house since the last time it was asked */
    landed(now: number): Landing[] {
      const landings = new Map<number, Landing>();
      for (const [key, flight] of flights) {
        if (isOver(flight, now)) {
          flights.delete(key);
          if (!flight.up) {
            landings.set(flight.goesAt, { step: flight.goesAt, strength: Math.sqrt(flight.from) });
          }
        }
      }
      return [...landings.values()];
    },
    moving: (): boolean => flights.size > 0,
    clear: (): void => flights.clear(),
  };
}
