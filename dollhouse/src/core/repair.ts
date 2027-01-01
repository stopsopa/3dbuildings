/*
 * Repair of designs which come from elsewhere: older versions, files edited by hand, other programs.
 * Nothing moves in the world. Every change is named, so it can be shown before anything is saved.
 */
import type { IdGenerator } from "./ids.ts";
import { signedOutline } from "./geometry/plane.ts";
import { migrateDesign } from "./schema/migrate.ts";
import { snap } from "./tolerances.ts";
import type { Point } from "./schema/types.ts";

type Document = Record<string, unknown>;
const isDocument = (value: unknown): value is Document =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const listOf = (value: unknown): Document[] => (Array.isArray(value) ? value.filter(isDocument) : []);

/** createIds: gets the ids already present in the document */
export function repairDesign(
  source: unknown,
  createIds: (taken: string[]) => IdGenerator,
): { design: unknown; changes: string[] } {
  const changes: string[] = [];
  const before = isDocument(source) ? source["schemaVersion"] : undefined;
  const migrated = migrateDesign(source);
  if (!isDocument(migrated)) {
    return { design: migrated, changes };
  }
  const design = structuredClone(migrated);
  if (before !== design["schemaVersion"]) {
    changes.push(`format ${String(before)} converted to ${String(design["schemaVersion"])}`);
  }
  const rooms = listOf(design["rooms"]);
  const levels = listOf(design["levels"]);

  const holders: [Document, string][] = [
    ...levels.map((level): [Document, string] => [level, "level"]),
    ...listOf(design["stairs"]).map((stairs): [Document, string] => [stairs, "stairs"]),
    ...listOf(design["railings"]).flatMap((railing): [Document, string][] => [
      [railing, "railing"],
      ...listOf(railing["path"]).map((point): [Document, string] => [point, "v"]),
    ]),
    ...listOf(design["openings"]).map((opening): [Document, string] => [opening, "opening"]),
    ...rooms.flatMap((room): [Document, string][] => [
      [room, "room"],
      ...listOf(room["footprint"]).map((corner): [Document, string] => [corner, "v"]),
    ]),
  ];
  const ids = createIds(holders.flatMap(([{ id }]) => (typeof id === "string" ? [id] : [])));
  const seen = new Set<unknown>();
  for (const [holder, prefix] of holders) {
    if (typeof holder["id"] !== "string" || seen.has(holder["id"])) {
      const old = holder["id"];
      holder["id"] = ids(prefix);
      changes.push(`${old === undefined ? "missing" : `repeated "${String(old)}"`} id replaced with "${holder["id"]}"`);
    }
    seen.add(holder["id"]);
  }

  const openings = listOf(design["openings"]);
  for (const room of rooms) {
    const corners = listOf(room["footprint"]);
    const points = corners as unknown as Point[];
    if (points.length > 2 && signedOutline(points) > 0) {
      // an edge is named by the corner it starts at, which after turning is its other end
      const settings = isDocument(room["walls"]) ? room["walls"] : {};
      room["walls"] = Object.fromEntries(
        corners.flatMap((corner, index) => {
          const wall = settings[corner["id"] as string];
          const next = corners[(index + 1) % corners.length] as Document;
          return wall === undefined ? [] : [[next["id"], wall]];
        }),
      );
      for (const opening of openings) {
        const host = isDocument(opening["host"]) ? opening["host"] : {};
        const index = corners.findIndex(({ id }) => id === host["edgeId"]);
        const [from, to] = [points[index], points[(index + 1) % points.length]];
        if (host["roomId"] === room["id"] && from && to) {
          // measured from the other end now
          const length = Math.hypot(to.x - from.x, to.z - from.z);
          host["edgeId"] = corners[(index + 1) % corners.length]?.["id"];
          opening["offset"] = snap(length - Number(opening["offset"]) - Number(opening["width"]));
        }
      }
      room["footprint"] = [...corners].reverse();
      changes.push(`outline of "${String(room["id"])}" was listed clockwise, turned`);
    }
    const walls = room["walls"];
    if (isDocument(walls)) {
      for (const edge of Object.keys(walls)) {
        if (!corners.some(({ id }) => id === edge)) {
          delete walls[edge];
          changes.push(`settings of a wall "${edge}" which "${String(room["id"])}" does not have were dropped`);
        }
      }
    }
  }
  const kept = openings.filter(({ host }) => {
    const { roomId, edgeId } = isDocument(host) ? host : {};
    const room = rooms.find(({ id }) => id === roomId);
    return listOf(room?.["footprint"]).some(({ id }) => id === edgeId);
  });
  if (kept.length < openings.length) {
    design["openings"] = kept;
    changes.push(`${openings.length - kept.length} doors or windows of walls which do not exist were dropped`);
  }
  return { design, changes };
}
