/*
 * Which earlier versions of a document stay. Thinned by time, not by count: saving every second would fill any fixed
 * number within a minute.
 *   last 10 minutes - every version, last day - one per 10 minutes, last 30 days - one per day, older - none
 * Checkpoints made on purpose always stay.
 */
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export type Kept = { at: number; named: boolean };

/** returns what should be deleted. Of each period its newest version stays */
export function versionsToDrop<T extends Kept>(versions: readonly T[], now: number): T[] {
  const taken = new Set<string>();
  return [...versions]
    .sort((a, b) => b.at - a.at)
    .filter(({ at, named }) => {
      const age = now - at;
      if (named || age <= 10 * MINUTE) {
        return false;
      }
      if (age > 30 * DAY) {
        return true;
      }
      const period = age <= DAY ? `m${Math.floor(at / (10 * MINUTE))}` : `d${Math.floor(at / DAY)}`;
      const repeated = taken.has(period);
      taken.add(period);
      return repeated;
    });
}
