/* The hand on the plan of the pipes. They are led in the picture of the house: from above only picking them makes sense. */
import { centreOf, lineOf } from "../../core/drains.ts";
import { distance, nearestOnSegment } from "../../core/geometry/plane.ts";
import type { Design, Point } from "../../core/schema/types.ts";
import { drainsOf } from "./drain-commands.ts";
import type { Selection } from "./selection.ts";
import type { Tool, ToolContext } from "./tools.ts";

const flat = ([x, , z]: readonly [number, number, number]): Point => ({ x, z });

/** a dot wins over the pipe it is on */
export function drainOnPlan(design: Design, pointer: Point, reach: number): Selection | null {
  const all = drainsOf(design).flatMap((drain) => [
    ...drain.points.map((point) => ({
      selection: { kind: "drain" as const, roomId: null, drainId: drain.id, pointId: point.id },
      off: distance(flat(centreOf(drain, point)), pointer) - reach / 2,
    })),
    ...drain.runs.flatMap((run) => {
      const line = lineOf(drain, run).map(flat);
      return line.slice(1).map((to, index) => ({
        selection: { kind: "drain" as const, roomId: null, drainId: drain.id, runId: run.id },
        off: distance(nearestOnSegment(pointer, line[index] as Point, to).point, pointer),
      }));
    }),
  ]);
  const near = all.sort((a, b) => a.off - b.off)[0];
  return near && near.off <= reach ? near.selection : null;
}

export function createDrainTool(context: ToolContext): Tool {
  return {
    down: (pointer) => context.select(drainOnPlan(context.design(), pointer, context.reach())),
    move() {},
    up() {},
    finish: () => false,
    cancel() {
      const chosen = context.selection();
      if (chosen?.kind !== "drain") {
        return false;
      }
      // first the dot or piece, then the pipe
      context.select(
        (chosen.pointId ?? chosen.runId) ? { kind: "drain", roomId: null, drainId: chosen.drainId } : null,
      );
      return true;
    },
    reset() {},
    draft: () => null,
    progress: () => ({ placed: 0, dragging: false }),
    wantsPan: () => context.selection() === null,
  };
}
