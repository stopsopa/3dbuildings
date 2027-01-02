/*
 * One canonical form of documents: fixed order of keys, lists without meaningful order sorted by id, numbers rounded,
 * defaults filled in. Every save writes it, so two saves of the same house are byte-identical and diffs are readable.
 * Documents are compared only through it, never as raw JSON text.
 */
import { ANGLE_GRID, snap } from "../tolerances.ts";
import { configSchema } from "./schemas.ts";
import type { AnnexRoof, Bird, BirdAction, BirdStop, Config, Design, Drain, Point, WallSettings } from "./types.ts";

/** locale independent, unlike localeCompare */
export function byId(a: { id: string }, b: { id: string }): number {
  if (a.id === b.id) {
    return 0;
  }
  return a.id < b.id ? -1 : 1;
}

function isDefaultWall(wall: WallSettings): boolean {
  return (
    wall.kind === "full" &&
    wall.height === undefined &&
    wall.thickness === undefined &&
    wall.texture === undefined &&
    wall.finish === undefined
  );
}

const canonicalFinish = ({ color, pattern, second, scale, image }: NonNullable<WallSettings["finish"]>) => ({
  color: color.toLowerCase(),
  ...(pattern === undefined ? {} : { pattern }),
  ...(second === undefined ? {} : { second: second.toLowerCase() }),
  ...(scale === undefined ? {} : { scale: snap(scale) }),
  ...(image === undefined ? {} : { image }),
});

const canonicalFloor = ({
  type,
  color,
  second,
  scale,
  rotationDeg,
  image,
}: NonNullable<NonNullable<Design["rooms"][number]["interior"]>["floor"]>) => ({
  type,
  color: color.toLowerCase(),
  ...(second === undefined ? {} : { second: second.toLowerCase() }),
  ...(scale === undefined ? {} : { scale: snap(scale) }),
  ...(rotationDeg === undefined ? {} : { rotationDeg: snap(rotationDeg, ANGLE_GRID) }),
  ...(image === undefined ? {} : { image }),
});

function canonicalInterior({ walls, floor, ceiling }: NonNullable<Design["rooms"][number]["interior"]>) {
  const interior = {
    ...(walls === undefined ? {} : { walls: canonicalFinish(walls) }),
    ...(floor === undefined ? {} : { floor: canonicalFloor(floor) }),
    ...(ceiling === undefined ? {} : { ceiling: ceiling.toLowerCase() }),
  };
  return Object.keys(interior).length > 0 ? { interior } : {};
}

function canonicalWall({ kind, height, thickness, texture, finish }: WallSettings): WallSettings {
  return {
    kind,
    ...(height === undefined ? {} : { height: snap(height) }),
    ...(thickness === undefined ? {} : { thickness: snap(thickness) }),
    ...(texture === undefined ? {} : { texture }),
    ...(finish === undefined ? {} : { finish: canonicalFinish(finish) }),
  };
}

const canonicalParams = (params: Design["openings"][number]["params"]) =>
  Object.fromEntries(
    Object.entries(params)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, value]) => [name, typeof value === "number" ? snap(value) : value]),
  );

const points = (list: readonly (Point & { id: string })[]) =>
  list.map(({ id, x, z }) => ({ id, x: snap(x), z: snap(z) }));

/** fields every roof has */
function canonicalRoof({
  pitchDeg,
  hipPitchDeg,
  ridge,
  highEdgeId,
  overhang,
  thickness,
  gutters,
  texture,
  planes,
}: AnnexRoof) {
  return {
    pitchDeg: snap(pitchDeg, ANGLE_GRID),
    ...(hipPitchDeg === undefined ? {} : { hipPitchDeg: snap(hipPitchDeg, ANGLE_GRID) }),
    ...(ridge === undefined ? {} : { ridge }),
    ...(highEdgeId === undefined ? {} : { highEdgeId }),
    overhang: { eaves: snap(overhang.eaves), gables: snap(overhang.gables) },
    thickness: snap(thickness),
    gutters,
    texture,
    planes: Object.fromEntries(
      Object.entries(planes)
        .filter(([, plane]) => Object.values(plane).some((value) => value !== undefined))
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([plane, { glass, texture: own, gutter, pipes }]) => [
          plane,
          {
            ...(glass === undefined ? {} : { glass }),
            ...(own === undefined ? {} : { texture: own }),
            ...(gutter === undefined ? {} : { gutter }),
            ...(pipes === undefined
              ? {}
              : { pipes: [...pipes].sort(byId).map(({ id, offset }) => ({ id, offset: snap(offset) })) }),
          },
        ]),
    ),
  };
}

export function canonicalizeDesign(design: Design): Design {
  return {
    schemaVersion: design.schemaVersion,
    meta: design.meta.note === undefined ? {} : { note: design.meta.note },
    walls: {
      exteriorThickness: snap(design.walls.exteriorThickness),
      partitionThickness: snap(design.walls.partitionThickness),
    },
    levels: [...design.levels].sort(byId).map((level) => ({
      id: level.id,
      name: level.name,
      elevation: snap(level.elevation),
      height: snap(level.height),
      slabThickness: snap(level.slabThickness),
    })),
    rooms: [...design.rooms].sort(byId).map((room) => ({
      id: room.id,
      level: room.level,
      ...(room.name === undefined ? {} : { name: room.name }),
      ...(room.ghost ? { ghost: true } : {}),
      ...(room.height === undefined ? {} : { height: snap(room.height) }),
      // order of corners is meaning: edges are named by their start corner
      footprint: room.footprint.map(({ id, x, z }) => ({ id, x: snap(x), z: snap(z) })),
      walls: Object.fromEntries(
        // in the order of the outline. What equals the default is not written
        room.footprint.flatMap(({ id }) => {
          const wall = room.walls[id];
          return wall && !isDefaultWall(wall) ? [[id, canonicalWall(wall)]] : [];
        }),
      ),
      ...(room.interior ? canonicalInterior(room.interior) : {}),
    })),
    furniture: [...design.furniture]
      .sort(byId)
      .map(({ id, roomId, type, place, importance, pluginVersion, params }) => ({
        id,
        roomId,
        type,
        place: {
          ...("edgeId" in place
            ? { edgeId: place.edgeId, offset: snap(place.offset) }
            : { x: snap(place.x), z: snap(place.z), rotationDeg: snap(place.rotationDeg, ANGLE_GRID) }),
          ...(place.up === undefined ? {} : { up: snap(place.up) }),
        },
        ...(importance === undefined ? {} : { importance }),
        pluginVersion,
        params: canonicalParams(params),
      })),
    openings: [...design.openings].sort(byId).map((opening) => ({
      id: opening.id,
      host:
        "roofId" in opening.host
          ? { roofId: opening.host.roofId, planeId: opening.host.planeId }
          : { roomId: opening.host.roomId, edgeId: opening.host.edgeId },
      offset: snap(opening.offset),
      sill: snap(opening.sill),
      width: snap(opening.width),
      height: snap(opening.height),
      type: opening.type,
      frame: opening.frame,
      pluginVersion: opening.pluginVersion,
      params: canonicalParams(opening.params),
    })),
    stairs: [...design.stairs].sort(byId).map((stairs) => ({
      id: stairs.id,
      fromLevel: stairs.fromLevel,
      toLevel: stairs.toLevel,
      type: stairs.type,
      turn: stairs.turn,
      x: snap(stairs.x),
      z: snap(stairs.z),
      rotationDeg: snap(stairs.rotationDeg, ANGLE_GRID),
      width: snap(stairs.width),
      ...(stairs.length === undefined ? {} : { length: snap(stairs.length) }),
      railing: { left: stairs.railing.left ?? true, right: stairs.railing.right ?? true },
    })),
    railings: [...design.railings].sort(byId).map((railing) => ({
      id: railing.id,
      level: railing.level,
      path: railing.path.map(({ id, x, z }) => ({ id, x: snap(x), z: snap(z) })),
      height: snap(railing.height),
      style: railing.style,
    })),
    roofs: [...design.roofs].sort(byId).map((roof) => ({
      id: roof.id,
      ...(roof.group === undefined ? {} : { group: roof.group }),
      ...(roof.ghost === undefined ? {} : { ghost: roof.ghost }),
      coversLevel: roof.coversLevel,
      type: roof.type,
      footprint: points(roof.footprint),
      baseElevation: snap(roof.baseElevation),
      ...canonicalRoof(roof as AnnexRoof),
      customPlanes: [...roof.customPlanes].sort(byId).map((plane) => ({
        id: plane.id,
        outline: points(plane.outline),
        pitchDeg: snap(plane.pitchDeg, ANGLE_GRID),
        fallDirectionDeg: snap(plane.fallDirectionDeg, ANGLE_GRID),
        baseHeight: snap(plane.baseHeight),
      })),
    })),
    chimneys: [...design.chimneys].sort(byId).map((chimney) => ({
      id: chimney.id,
      roofId: chimney.roofId,
      x: snap(chimney.x),
      z: snap(chimney.z),
      width: snap(chimney.width),
      depth: snap(chimney.depth),
      height: snap(chimney.height),
      cap: chimney.cap,
      ...(chimney.smoke ? { smoke: true } : {}),
    })),
    porches: [...design.porches].sort(byId).map((porch) => ({
      id: porch.id,
      level: porch.level,
      footprint: points(porch.footprint),
      height: snap(porch.height),
      support: porch.support,
      texture: porch.texture,
      roof: { type: porch.roof.type, ...canonicalRoof(porch.roof) },
    })),
    conservatories: [...design.conservatories].sort(byId).map((conservatory) => ({
      id: conservatory.id,
      level: conservatory.level,
      footprint: points(conservatory.footprint),
      height: snap(conservatory.height),
      sill: snap(conservatory.sill),
      bay: snap(conservatory.bay),
      texture: conservatory.texture,
      ...(conservatory.floor === undefined ? {} : { floor: canonicalFloor(conservatory.floor) }),
      roof: { type: conservatory.roof.type, ...canonicalRoof(conservatory.roof) },
    })),
    site: {
      northDeg: snap(design.site.northDeg, ANGLE_GRID),
      ground: [...design.site.ground].sort(byId).map(({ id, type, outline }) => ({
        id,
        type,
        outline: points(outline),
      })),
      fences: [...design.site.fences].sort(byId).map((fence) => ({
        id: fence.id,
        type: fence.type,
        path: points(fence.path),
        closed: fence.closed,
        pluginVersion: fence.pluginVersion,
        params: canonicalParams(fence.params),
      })),
      props: [...design.site.props].sort(byId).map((prop) => ({
        id: prop.id,
        type: prop.type,
        x: snap(prop.x),
        z: snap(prop.z),
        rotationDeg: snap(prop.rotationDeg, ANGLE_GRID),
        ...(prop.importance === undefined ? {} : { importance: prop.importance }),
        pluginVersion: prop.pluginVersion,
        params: canonicalParams(prop.params),
      })),
    },
    icons: [...design.icons].sort(byId).map(({ id, anchor, picture, ownColors, color, label, event, camera }) => ({
      id,
      anchor: {
        entityId: anchor.entityId,
        ...(anchor.edgeId === undefined ? {} : { edgeId: anchor.edgeId }),
        x: snap(anchor.x),
        y: snap(anchor.y),
        z: snap(anchor.z),
        normal: anchor.normal.map((value) => snap(value)) as typeof anchor.normal,
      },
      picture,
      ...(ownColors ? { ownColors } : {}),
      ...(color === undefined ? {} : { color: color.toLowerCase() }),
      label,
      ...(event === undefined ? {} : { event }),
      ...(camera === undefined
        ? {}
        : {
            camera: {
              towards: camera.towards.map((value) => snap(value)) as typeof camera.towards,
              angleDeg: snap(camera.angleDeg, ANGLE_GRID),
              reach: snap(camera.reach),
              ...(camera.opacity === undefined ? {} : { opacity: snap(camera.opacity) }),
            },
          }),
    })),
    events: [...new Set(design.events)].sort(),
    ...(design.birds === undefined || design.birds.length === 0
      ? {}
      : { birds: [...design.birds].sort(byId).map(canonicalBird) }),
    ...(design.drains === undefined || design.drains.length === 0
      ? {}
      : { drains: [...design.drains].sort(byId).map(canonicalDrain) }),
  };
}

const canonicalDrain = ({ id, color, points, runs }: Drain): Drain => ({
  ...{ id, color: color.toLowerCase() },
  points: [...points].sort(byId).map(({ id: own, x, y, z, out, away, hole }) => ({
    ...{ id: own, x: snap(x), y: snap(y), z: snap(z) },
    ...{ out: [snap(out[0]), snap(out[1]), snap(out[2])], away: snap(away), hole },
  })),
  runs: [...runs].sort(byId).map(({ id: own, from, to, size }) => ({ id: own, from, to, size: snap(size) })),
});

/** what it does stays in its order, that is what counts */
function canonicalBird(bird: Bird): Bird {
  const { id, name, coat, size, delaySec, againSec } = bird;
  return {
    id,
    ...(name ? { name } : {}),
    ...{ coat, size: snap(size), delaySec: snap(delaySec), againSec: snap(againSec) },
    actions: bird.actions.map((action): BirdAction => {
      const path = "path" in action ? action.path.map(canonicalStop) : [];
      switch (action.type) {
        case "wait":
          return { id: action.id, type: action.type, seconds: snap(action.seconds) };
        case "turn":
          return { ...{ id: action.id, type: action.type }, degrees: snap(action.degrees), speed: snap(action.speed) };
        case "walk":
          return { id: action.id, type: action.type, path, speed: snap(action.speed) };
        default:
          return { id: action.id, type: action.type, path, stepSec: snap(action.stepSec) };
      }
    }),
  };
}

const canonicalStop = ({ id, x, z, y }: BirdStop): BirdStop => ({
  ...{ id, x: snap(x), z: snap(z) },
  ...(y === undefined ? {} : { y: snap(y) }),
});

/** config stays sparse: nothing is filled in, only order of keys (as in the schema) and rounding */
export function canonicalizeConfig(config: Config): Config {
  const ordered = (value: unknown, schema: unknown): unknown => {
    if (typeof value === "number") {
      // finer than can be seen: the start view is kept exactly where it was left
      return snap(value);
    }
    if (Array.isArray(value)) {
      return value.map((item) => ordered(item, undefined));
    }
    const entries = entriesOf(schema);
    if (!entries || typeof value !== "object" || value === null) {
      return value;
    }
    const source = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(entries)
        .filter((key) => source[key] !== undefined)
        .map((key) => [key, ordered(source[key], entries[key])]),
    );
  };
  return ordered(config, configSchema) as Config;
}

function entriesOf(schema: unknown): Record<string, unknown> | undefined {
  const { entries, wrapped } = (schema ?? {}) as { entries?: Record<string, unknown>; wrapped?: unknown };
  return entries ?? (wrapped === undefined ? undefined : entriesOf(wrapped));
}

/** text written to files and sent through the API */
export function stringifyDocument(document: unknown): string {
  return `${JSON.stringify(document, null, 2)}\n`;
}
