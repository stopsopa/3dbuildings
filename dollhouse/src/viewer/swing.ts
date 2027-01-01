/*
 * Doors and windows which open when they are clicked. Pure: how far open each of them is at a moment.
 */
export const SWING_MS = 700;

type Move = { from: number; to: 0 | 1; start: number };
/** by id of the opening: from 0 = closed to 1 = open */
export type Swings = Map<string, number>;

/** starts quickly and comes to rest softly, as something pushed by a hand */
const eased = (share: number): number => 1 - (1 - share) ** 3;

export function createSwings() {
  const moves = new Map<string, Move>();
  const at = ({ from, to, start }: Move, now: number) =>
    from + (to - from) * eased(Math.min(1, Math.max(0, (now - start) / SWING_MS)));
  return {
    /** clicked again on the way it turns back from where it is. Returns whether it opens */
    toggle(id: string, now: number, animate: boolean): boolean {
      const move = moves.get(id);
      const to = move?.to === 1 ? 0 : 1;
      moves.set(id, { from: move ? at(move, now) : 0, to, start: animate ? now : now - SWING_MS });
      return to === 1;
    },
    at(now: number): Swings {
      return new Map([...moves].map(([id, move]) => [id, at(move, now)]));
    },
    moving: (now: number): boolean => [...moves.values()].some(({ start }) => now - start < SWING_MS),
  };
}
