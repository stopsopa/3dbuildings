/*
 * Paths of birds in the picture of the house: a line, a ball for every dot, a thin pole down to what is under it, so that
 * one sees how high it is, and an arrow on the chosen dot to pull it up and down. They are parts like all others, so the
 * hand finds them by itself.
 */
import type { Part, Vec3 } from "../core/parts.ts";
import { assemble, ball, tube, turnedBody } from "../core/parts.ts";
import type { Design } from "../core/schema/types.ts";
import { SITE } from "../core/site/place.ts";
import type { SlotName } from "../theme-api/slots.ts";
import { lineThrough } from "../viewer/birds/flight.ts";
import type { Surface } from "../viewer/birds/surface.ts";
import { findAction, isPerch, pathsOf } from "./model/bird-commands.ts";
import type { Selection } from "./model/selection.ts";

export const BIRD_PATH = "bird-path";
/** pixels: they are as big in every picture, however far the house is */
const LINE = 1.6;
const DOT = 6.5;
const ARROW = { from: 12, to: 46, head: 15, wide: 7.5, thin: 1.8 };
/** and never smaller than this, metres */
const LEAST = { line: 0.02, dot: 0.07 };
const PIECES = 10;
const inPlace = { point: (local: Vec3) => local, direction: (local: Vec3) => local };

/** what a part of a path stands for. up: the arrow */
export function pathPartOf(part: Part): { birdId: string; actionId: string; stopId?: string; up: boolean } | null {
  const [kind, birdId, actionId, stopId, up] = part.label.split("/");
  return kind === BIRD_PATH && birdId && actionId
    ? { birdId, actionId, ...(stopId ? { stopId } : {}), up: up === "up" }
    : null;
}

/** where the arrow of a dot is taken: its middle */
export const arrowAt = ([x, y, z]: Vec3, scale: number): Vec3 => [x, y + ((ARROW.from + ARROW.to) / 2) * scale, z];

/** scale: metres a pixel is wide at the house */
export function birdParts(design: Design, surface: Surface, selection: Selection | null, scale: number): Part[] {
  const thin = Math.max(LEAST.line, LINE * scale);
  const dot = Math.max(LEAST.dot, DOT * scale);
  const chosen = selection?.kind === "bird" ? selection : null;
  return (design.birds ?? []).flatMap((bird) => {
    const isOurs = bird.id === chosen?.birdId;
    return pathsOf(bird).flatMap(({ actionId, type, points }): Part[] => {
      const isHere = isOurs && (chosen.actionId === undefined || chosen.actionId === actionId);
      const slot: SlotName = isHere ? "selection" : isOurs ? "selection.soft" : "faded";
      const action = findAction(bird, actionId);
      const places = points.map(({ id, x, z, y, own }): Vec3 => {
        const stands = !own || isPerch(action, id);
        return [x, stands || y === undefined ? surface(x, z) + 0.1 : y, z];
      });
      const part = (name: string, shapes: Parameters<typeof assemble>[1]): Part =>
        assemble(
          { entityId: bird.id, kind: BIRD_PATH, level: SITE, label: `${BIRD_PATH}/${bird.id}/${actionId}${name}` },
          shapes,
          inPlace,
        );
      const along = lineThrough(places);
      const line = Array.from({ length: (places.length - 1) * PIECES + 1 }, (_, index): Vec3 => {
        const [x, y, z] = along(index / PIECES);
        // walking it follows the roof
        return type === "walk" ? [x, surface(x, z) + 0.1, z] : [x, y, z];
      }).filter(
        (place, index, all) =>
          index === 0 || Math.hypot(...place.map((v, axis) => v - (all[index - 1]?.[axis as 0] ?? 0))) > 1e-3,
      );
      return [
        ...(line.length > 1 ? [part("", [tube(slot, line, isHere ? thin : thin * 0.7, { corners: 6 })])] : []),
        ...(isOurs
          ? points.flatMap((stop, index): Part[] => {
              if (!stop.own) {
                return [];
              }
              const [x, y, z] = places[index] as Vec3;
              const isHeld = chosen.stopId === stop.id;
              const radius = dot * (isHeld ? 1.35 : 1);
              const ground = surface(x, z);
              const isFlying = !isPerch(action, stop.id);
              return [
                part(`/${stop.id}`, [
                  ball(slot, [x, y, z], radius, [undefined]),
                  ...(isFlying && y - ground > 0.4
                    ? [
                        tube(
                          "selection.soft",
                          [
                            [x, ground, z],
                            [x, y - radius, z],
                          ] as Vec3[],
                          0.012,
                          { corners: 4 },
                        ),
                      ]
                    : []),
                ]),
                ...(isHeld && isFlying
                  ? [
                      part(`/${stop.id}/up`, [
                        turnedBody(
                          "selection",
                          [
                            { at: [x, y + ARROW.from * scale, z], radius: ARROW.thin * scale },
                            { at: [x, y + (ARROW.to - ARROW.head) * scale, z], radius: ARROW.thin * scale },
                            { at: [x, y + (ARROW.to - ARROW.head + 0.5) * scale, z], radius: ARROW.wide * scale },
                            { at: [x, y + ARROW.to * scale, z], radius: 0.3 * scale },
                          ],
                          12,
                        ),
                      ]),
                    ]
                  : []),
              ];
            })
          : []),
      ];
    });
  });
}
