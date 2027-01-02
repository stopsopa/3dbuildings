/*
 * How long something takes, said so that it means the same on every machine.
 *
 * A limit in milliseconds alone fails for two reasons which are not the fault of the code: servers of GitHub are about
 * half as fast as a laptop, and tests running beside take the processor away. So:
 *
 * 1. a fixed piece of work of the same kind is timed in turns with the real one: it says how fast this machine is now
 * 2. the fastest of many runs counts, and it goes on until the limit is met or the time is up
 * 3. the result is what a laptop would have needed. Code which got slower still fails everywhere
 */
/** what the fixed work takes on the machine the limits were made for (Apple M series), milliseconds */
const USUAL_MS = 1.8;
/** a machine slower than this is not believed: something else is wrong */
const SLOWEST = 4;
const LONGEST_MS = 6000;
const FEWEST_RUNS = 20;

/** small objects, lists, numbers and texts as keys: what building a house is made of */
function fixedWork(): number {
  const known = new Map<string, number>();
  const all: number[] = [];
  for (let index = 0; index < 9000; index += 1) {
    const corners = [0, 1, 2, 3].map((corner) => ({ x: index * 0.37 + corner, z: Math.sin(index + corner) * 4 }));
    for (const { x, z } of corners) {
      all.push(Math.round(x * 10000) / 10000, Math.round(z * 10000) / 10000);
    }
    const key = `${index % 700} ${corners.length}`;
    known.set(key, (known.get(key) ?? 0) + Math.hypot(corners[0]?.x ?? 0, corners[1]?.z ?? 0));
  }
  return all.length + known.size;
}

function timeOf(run: () => unknown): number {
  const start = performance.now();
  run();
  return performance.now() - start;
}

/** milliseconds a laptop needs for it. Stops as soon as it is below the limit */
export function laptopMs(run: () => unknown, limit: number): number {
  const started = performance.now();
  let [own, fixed] = [Infinity, Infinity];
  const result = () => own / Math.min(SLOWEST, Math.max(1, fixed / USUAL_MS));
  for (
    let count = 0;
    count < FEWEST_RUNS || (result() >= limit && performance.now() - started < LONGEST_MS);
    count += 1
  ) {
    fixed = Math.min(fixed, timeOf(fixedWork));
    own = Math.min(own, timeOf(run));
  }
  return result();
}
