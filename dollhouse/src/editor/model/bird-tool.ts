/*
 * The hand on the plan of the birds: takes the dots of paths, finds a bird by its line, adds dots to a line.
 */
import { distance, nearestOnSegment } from "../../core/geometry/plane.ts";
import type { Bird, Design, Point } from "../../core/schema/types.ts";
import type { Selection } from "./selection.ts";
import type { Tool, ToolContext } from "./tools.ts";
import { findAction, findBird, insertStop, isPerch, moveStop, pathsOf, surfaceFor, toRidge } from "./bird-commands.ts";

type Chosen = Extract<Selection, { kind: "bird" }>;
/** dots are small: a hand gets them from a little further away */
const DOT_REACH = 1.6;

export function dotAt(bird: Bird, pointer: Point, reach: number, preferred?: string): Chosen | null {
  const near = pathsOf(bird)
    .flatMap(({ actionId, points }) =>
      points
        .filter(({ own }) => own)
        .map((stop) => ({
          actionId,
          stopId: stop.id,
          far: distance(stop, pointer) - (actionId === preferred ? reach / 2 : 0),
        })),
    )
    .sort((a, b) => a.far - b.far)[0];
  return near && near.far <= reach
    ? { kind: "bird", roomId: null, birdId: bird.id, actionId: near.actionId, stopId: near.stopId }
    : null;
}

export function lineAt(bird: Bird, pointer: Point, reach: number): (Chosen & { segment: number }) | null {
  const near = pathsOf(bird)
    .flatMap(({ actionId, points }) =>
      points.slice(1).map((to, segment) => {
        const from = points[segment] as Point;
        return { actionId, segment, far: distance(nearestOnSegment(pointer, from, to).point, pointer) };
      }),
    )
    .sort((a, b) => a.far - b.far)[0];
  // lines are drawn round, the straight way is not far from it
  return near && near.far <= reach * 2
    ? { kind: "bird", roomId: null, birdId: bird.id, actionId: near.actionId, segment: near.segment }
    : null;
}

/** a dot goes with the hand. Where the bird stands it clicks to the ridge of a roof */
export function pullDot(
  design: Design,
  scene: ReturnType<ToolContext["scene"]>,
  chosen: Chosen,
  to: Point,
  free: boolean,
): Design {
  const { birdId, actionId, stopId } = chosen;
  if (actionId === undefined || stopId === undefined) {
    return design;
  }
  const stands = isPerch(findAction(findBird(design, birdId), actionId), stopId);
  const place = stands && !free ? toRidge(surfaceFor(design, scene), to, 0.35) : to;
  return moveStop(design, birdId, actionId, stopId, place);
}

export function createBirdTool(context: ToolContext): Tool {
  let held: { design: Design; chosen: Chosen; merge: string } | null = null;
  let count = 0;
  const all = () => context.design().birds ?? [];
  const chosenBird = (): Chosen | null => {
    const selection = context.selection();
    return selection?.kind === "bird" ? selection : null;
  };
  /** the chosen bird wins where several fly */
  const inOrder = () => {
    const first = chosenBird()?.birdId;
    return [...all()].sort((a, b) => Number(b.id === first) - Number(a.id === first));
  };
  const find = (pointer: Point): Chosen | null => {
    const reach = context.reach();
    for (const bird of inOrder()) {
      const dot = dotAt(bird, pointer, reach * DOT_REACH, chosenBird()?.actionId);
      if (dot) {
        return dot;
      }
    }
    for (const bird of inOrder()) {
      const line = lineAt(bird, pointer, reach);
      if (line) {
        const { segment: _which, ...chosen } = line;
        return chosen;
      }
    }
    return null;
  };
  return {
    down(pointer) {
      const chosen = find(pointer);
      context.select(chosen);
      if (chosen?.stopId !== undefined) {
        count += 1;
        held = { design: context.design(), chosen, merge: `drag-bird-${count}` };
      }
    },
    move(pointer) {
      if (held) {
        context.apply(pullDot(held.design, context.scene(), held.chosen, pointer, context.free()), held.merge);
      }
    },
    up() {
      held = null;
    },
    doubleClick(pointer) {
      const bird = inOrder()[0];
      const line =
        bird && !dotAt(bird, pointer, context.reach() * DOT_REACH) ? lineAt(bird, pointer, context.reach()) : null;
      if (bird && line?.actionId) {
        const surface = surfaceFor(context.design(), context.scene());
        const added = insertStop(context.design(), context.ids, surface, bird.id, line.actionId, line.segment, pointer);
        if (added) {
          context.apply(added.design);
          context.select({
            kind: "bird",
            roomId: null,
            birdId: bird.id,
            actionId: line.actionId,
            stopId: added.stopId,
          });
        }
      }
    },
    finish: () => false,
    cancel() {
      if (held) {
        context.apply(held.design, held.merge);
        held = null;
        return true;
      }
      const chosen = chosenBird();
      if (!chosen) {
        return false;
      }
      // first the dot, then the action, then the bird
      const { stopId, actionId, ...bird } = chosen;
      context.select(
        stopId !== undefined && actionId !== undefined ? { ...bird, actionId } : actionId !== undefined ? bird : null,
      );
      return true;
    },
    reset() {
      held = null;
    },
    draft: () => null,
    progress: () => ({ placed: 0, dragging: held !== null }),
    wantsPan: () => held === null && context.selection() === null,
  };
}
