/*
 * What moves when it is clicked. Pure: where everything is at a moment.
 *   doors and windows - open, and stay so until the next click
 *   seats of a swing  - rock as a pendulum: pushed they go there and back, less and less, until they hang still
 */
export const SWING_MS = 700;
/** of a rope as long as that of a garden swing */
const PERIOD_MS = 2500;
/** after this time it goes only about a third as far */
const CALMING_MS = 6500;
/** less than this is standing still */
const STILL = 0.012;
const PUSH = 0.8;

type Move = { from: number; to: 0 | 1; start: number };
type Rock = { far: number; phase: number; start: number };
/** by key of Part.swing. Doors: from 0 = closed to 1 = open. Seats: from -1 to 1. What is at rest is not here */
export type Swings = Map<string, number>;

/** starts quickly and comes to rest softly, as something pushed by a hand */
const eased = (share: number): number => 1 - (1 - share) ** 3;

export function createSwings() {
  const moves = new Map<string, Move>();
  const rocks = new Map<string, Rock>();
  const doorAt = ({ from, to, start }: Move, now: number) =>
    from + (to - from) * eased(Math.min(1, Math.max(0, (now - start) / SWING_MS)));
  const farOf = ({ far, start }: Rock, now: number) => far * Math.exp(-(now - start) / CALMING_MS);
  const angleOf = ({ phase, start }: Rock, now: number) => phase + ((now - start) / PERIOD_MS) * Math.PI * 2;
  const isRocking = (rock: Rock, now: number) => farOf(rock, now) > STILL;
  return {
    /** clicked again on the way it turns back from where it is. Returns whether it opens */
    toggle(key: string, now: number, animate: boolean): boolean {
      const move = moves.get(key);
      const to = move?.to === 1 ? 0 : 1;
      moves.set(key, { from: move ? doorAt(move, now) : 0, to, start: animate ? now : now - SWING_MS });
      return to === 1;
    },
    /** pushed: adds to the way it is moving already, or brakes it. way: 1 or -1 */
    poke(key: string, now: number, way: number): void {
      const rock = rocks.get(key);
      const far = rock && isRocking(rock, now) ? farOf(rock, now) : 0;
      const angle = rock ? angleOf(rock, now) : 0;
      const [place, speed] = [far * Math.sin(angle), far * Math.cos(angle) + PUSH * way];
      rocks.set(key, { far: Math.min(1, Math.hypot(place, speed)), phase: Math.atan2(place, speed), start: now });
    },
    at(now: number): Swings {
      return new Map([
        ...[...moves]
          .filter(([, { to, start }]) => to === 1 || now - start < SWING_MS)
          .map(([key, move]): [string, number] => [key, doorAt(move, now)]),
        ...[...rocks]
          .filter(([, rock]) => isRocking(rock, now))
          .map(([key, rock]): [string, number] => [key, farOf(rock, now) * Math.sin(angleOf(rock, now))]),
      ]);
    },
    moving: (now: number): boolean =>
      [...moves.values()].some(({ start }) => now - start < SWING_MS) ||
      [...rocks.values()].some((rock) => isRocking(rock, now)),
  };
}
