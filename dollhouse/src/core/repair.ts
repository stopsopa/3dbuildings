/*
 * Repair of designs which come from elsewhere: older versions, files edited by hand, other programs.
 * Nothing moves in the world. Every change is named, so it can be shown before anything is saved.
 */
import { SITE } from "./site/place.ts";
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

  const site = isDocument(design["site"]) ? design["site"] : {};
  const planes = listOf(design["roofs"]).flatMap((roof) => listOf(roof["customPlanes"]));
  const outlined = [
    ...listOf(design["roofs"]).map((holder) => ({ holder, prefix: "roof", key: "footprint", settings: holder })),
    ...planes.map((holder) => ({ holder, prefix: "plane", key: "outline", settings: null })),
    ...(["porches", "conservatories"] as const).flatMap((list) =>
      listOf(design[list]).map((holder) => ({
        holder,
        prefix: list === "porches" ? "porch" : "conservatory",
        key: "footprint",
        settings: isDocument(holder["roof"]) ? holder["roof"] : null,
      })),
    ),
    ...listOf(site["ground"]).map((holder) => ({ holder, prefix: "ground", key: "outline", settings: null })),
  ].map((item) => ({ ...item, outline: listOf(item.holder[item.key]) }));

  const holders: [Document, string][] = [
    ...levels.map((level): [Document, string] => [level, "level"]),
    ...listOf(design["stairs"]).map((stairs): [Document, string] => [stairs, "stairs"]),
    ...listOf(design["railings"]).flatMap((railing): [Document, string][] => [
      [railing, "railing"],
      ...listOf(railing["path"]).map((point): [Document, string] => [point, "v"]),
    ]),
    ...listOf(design["chimneys"]).map((chimney): [Document, string] => [chimney, "chimney"]),
    ...outlined.flatMap(({ holder, prefix, outline }): [Document, string][] => [
      [holder, prefix],
      ...outline.map((corner): [Document, string] => [corner, "v"]),
    ]),
    ...listOf(design["furniture"]).map((item): [Document, string] => [item, "furniture"]),
    ...listOf(design["openings"]).map((opening): [Document, string] => [opening, "opening"]),
    ...listOf(site["fences"]).flatMap((fence): [Document, string][] => [
      [fence, "fence"],
      ...listOf(fence["path"]).map((point): [Document, string] => [point, "v"]),
    ]),
    ...listOf(site["props"]).map((prop): [Document, string] => [prop, "prop"]),
    ...listOf(design["icons"]).map((icon): [Document, string] => [icon, "icon"]),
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
      for (const item of listOf(design["furniture"])) {
        const place = isDocument(item["place"]) ? item["place"] : {};
        const index = corners.findIndex(({ id }) => id === place["edgeId"]);
        const [from, to] = [points[index], points[(index + 1) % points.length]];
        if (item["roomId"] === room["id"] && from && to) {
          place["edgeId"] = corners[(index + 1) % corners.length]?.["id"];
          place["offset"] = snap(Math.hypot(to.x - from.x, to.z - from.z) - Number(place["offset"]));
        }
      }
      for (const icon of listOf(design["icons"])) {
        const anchor = isDocument(icon["anchor"]) ? icon["anchor"] : {};
        const index = corners.findIndex(({ id }) => id === anchor["edgeId"]);
        const [from, to] = [points[index], points[(index + 1) % points.length]];
        if (anchor["entityId"] === room["id"] && from && to) {
          // seen from the other end everything is turned by half a circle
          const normal = Array.isArray(anchor["normal"]) ? anchor["normal"].map(Number) : [0, 1, 0];
          anchor["edgeId"] = corners[(index + 1) % corners.length]?.["id"];
          anchor["x"] = snap(Math.hypot(to.x - from.x, to.z - from.z) - Number(anchor["x"]));
          anchor["z"] = snap(0 - Number(anchor["z"]));
          anchor["normal"] = normal.map((value, axis) => (axis === 1 ? value : 0 - value));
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
  for (const { holder, key, settings, outline } of outlined) {
    const points = outline as unknown as Point[];
    if (points.length < 3 || signedOutline(points) <= 0) {
      continue;
    }
    // as with rooms: an edge starts at its other end now
    const nextOf = new Map(outline.map(({ id }, index) => [id, outline[(index + 1) % outline.length]?.["id"]]));
    if (settings) {
      const sides = isDocument(settings["planes"]) ? settings["planes"] : {};
      settings["planes"] = Object.fromEntries(
        Object.entries(sides).map(([side, value]) => [String(nextOf.get(side) ?? side), value]),
      );
      if (nextOf.has(settings["highEdgeId"])) {
        settings["highEdgeId"] = nextOf.get(settings["highEdgeId"]);
      }
    }
    for (const opening of openings) {
      const host = isDocument(opening["host"]) ? opening["host"] : {};
      const index = outline.findIndex(({ id }) => id === host["planeId"]);
      const [from, to] = [points[index], points[(index + 1) % points.length]];
      if (host["roofId"] === holder["id"] && from && to) {
        host["planeId"] = nextOf.get(host["planeId"]);
        opening["offset"] = snap(
          Math.hypot(to.x - from.x, to.z - from.z) - Number(opening["offset"]) - Number(opening["width"]),
        );
      }
    }
    holder[key] = [...outline].reverse();
    changes.push(`outline of "${String(holder["id"])}" was listed clockwise, turned`);
  }
  const kept = openings.filter(({ host }) => {
    const { roomId, edgeId, roofId } = isDocument(host) ? host : {};
    if (roofId !== undefined) {
      return listOf(design["roofs"]).some(({ id }) => id === roofId);
    }
    const room = rooms.find(({ id }) => id === roomId);
    return listOf(room?.["footprint"]).some(({ id }) => id === edgeId);
  });
  if (kept.length < openings.length) {
    design["openings"] = kept;
    changes.push(`${openings.length - kept.length} doors or windows of walls which do not exist were dropped`);
  }
  const furniture = listOf(design["furniture"]);
  const housed = furniture.filter(({ roomId, place }) => {
    const room = rooms.find(({ id }) => id === roomId);
    const edgeId = isDocument(place) ? place["edgeId"] : undefined;
    return room && (edgeId === undefined || listOf(room["footprint"]).some(({ id }) => id === edgeId));
  });
  if (housed.length < furniture.length) {
    design["furniture"] = housed;
    changes.push(`${furniture.length - housed.length} pieces of furniture in rooms which do not exist were dropped`);
  }
  const things = new Set(holders.filter(([, prefix]) => !["v", "icon"].includes(prefix)).map(([{ id }]) => id)).add(
    SITE,
  );
  const icons = listOf(design["icons"]);
  const anchored = icons.filter(({ anchor }) => {
    const { entityId, edgeId } = isDocument(anchor) ? anchor : {};
    const corners = listOf(rooms.find(({ id }) => id === entityId)?.["footprint"]);
    return things.has(entityId) && (edgeId === undefined || corners.some(({ id }) => id === edgeId));
  });
  if (anchored.length < icons.length) {
    design["icons"] = anchored;
    changes.push(`${icons.length - anchored.length} icons on things which do not exist were dropped`);
  }
  const events = Array.isArray(design["events"]) ? design["events"] : [];
  const missing = [...new Set(anchored.flatMap(({ event }) => (typeof event === "string" ? [event] : [])))].filter(
    (event) => !events.includes(event),
  );
  if (missing.length > 0) {
    design["events"] = [...events, ...missing];
    changes.push(`events sent by icons were added to the list: ${missing.join(", ")}`);
  }
  return { design, changes };
}
