/*
 * Shape of design.json and config.json as valibot schemas: types, ranges and unknown fields.
 * Rules which need to look at more than one field (references, direction of outlines...) are in validate.ts.
 */
import * as v from "valibot";

import { SHADINGS } from "../../theme-api/theme.ts";
import { FLOOR_TYPES, WALL_PATTERNS } from "../interior/names.ts";

export const DESIGN_VERSION = 7;
export const CONFIG_VERSION = 0;

/** coordinates beyond this are a mistake, not a house */
const MAX_COORDINATE = 1000;

const finite = v.pipe(v.number(), v.finite());
const coordinate = v.pipe(finite, v.minValue(-MAX_COORDINATE), v.maxValue(MAX_COORDINATE));
const id = v.pipe(v.string(), v.regex(/^[a-z0-9][a-z0-9-]{0,62}$/, "expected an id like room-k3f9q2"));
const height = v.pipe(finite, v.minValue(0.5), v.maxValue(20));
const thickness = v.pipe(finite, v.minValue(0.05), v.maxValue(1));
export const DEFAULT_SLAB = 0.25;
export const STAIR_TYPES = ["straight", "L", "U"] as const;
export const RAILING_STYLES = ["bars", "panel", "glass"] as const;
export const DEFAULT_WALLS = { exteriorThickness: 0.3, partitionThickness: 0.1 };
const name = v.pipe(v.string(), v.maxLength(200));

const openingSize = v.pipe(finite, v.minValue(0.1), v.maxValue(20));
const pluginId = v.pipe(v.string(), v.regex(/^[a-z]+\.[a-z0-9-]+$/, "expected a name like door.panel"));
export const DEFAULT_FRAME = "frame.upvc-white";

const hex = v.pipe(v.string(), v.regex(/^#[0-9a-f]{6}$/i, "expected a colour like #f6f1e7"));
const patternScale = v.pipe(finite, v.minValue(0.1), v.maxValue(10));
const pictureKey = v.pipe(v.string(), v.regex(/^[a-zA-Z0-9._-]{1,200}$/, "expected the key of an uploaded picture"));
/** surface of a wall inside. image: key of an uploaded picture. scale: 1 = usual size, of an image its width in metres */
const finish = v.strictObject({
  color: hex,
  pattern: v.optional(v.picklist(WALL_PATTERNS)),
  second: v.optional(hex),
  scale: v.optional(patternScale),
  image: v.optional(pictureKey),
});
/** image: shown in place of the type */
const floorFinish = v.strictObject({
  type: v.picklist(FLOOR_TYPES),
  color: hex,
  second: v.optional(hex),
  scale: v.optional(patternScale),
  rotationDeg: v.optional(finite),
  image: v.optional(pictureKey),
});
/** name a host page listens to */
const eventName = v.pipe(
  v.string(),
  v.regex(/^[a-zA-Z][a-zA-Z0-9_.:-]{0,99}$/, "expected a name like kitchen.open: letters, digits and . : _ -"),
);
const direction = v.pipe(finite, v.minValue(-1), v.maxValue(1));
const params = v.optional(v.record(v.string(), v.union([finite, v.string(), v.boolean()])), {});
const pluginVersion = v.optional(v.pipe(v.number(), v.integer(), v.minValue(1)), 1);
export const DEFAULT_DRAIN = { size: 0.11, color: "#8d9296" } as const;
export const DEFAULT_BIRD = {
  coat: "grey",
  size: 2,
  delaySec: 3,
  againSec: 15,
  stepSec: 1.2,
  speed: 0.35,
  turning: 120,
} as const;
export const EMPTY_SITE = { northDeg: 0, ground: [], fences: [], props: [] };

/** custom = planes drawn by hand */
export const ROOF_TYPES = ["flat", "mono", "gable", "hip", "custom"] as const;
export const PORCH_SUPPORTS = ["pillars", "walls", "glass"] as const;
export const CHIMNEY_CAPS = ["slab", "pots", "none"] as const;
export const DEFAULT_ROOF = { pitchDeg: 40, thickness: 0.25, overhang: { eaves: 0.4, gables: 0.25 } };
const corners = v.array(v.strictObject({ id, x: coordinate, z: coordinate }));
const outline = v.pipe(corners, v.minLength(3, "an outline needs at least 3 corners"));
/** what can be built is narrower, see roof/roofs.ts */
const pitch = v.pipe(finite, v.minValue(0), v.maxValue(89));
const reach = v.pipe(finite, v.minValue(0), v.maxValue(3));
const covering = v.picklist(["primary", "secondary"]);

/** the same for roofs of the house, of porches and of conservatories */
const roofEntries = {
  pitchDeg: v.optional(pitch, DEFAULT_ROOF.pitchDeg),
  /** of the two short sides of a hip roof, when different */
  hipPitchDeg: v.optional(pitch),
  /** direction of the ridge: along the long or the short side */
  ridge: v.optional(v.picklist(["long", "short"])),
  /** mono: side it rises to */
  highEdgeId: v.optional(id),
  overhang: v.optional(
    v.strictObject({
      eaves: v.optional(reach, DEFAULT_ROOF.overhang.eaves),
      gables: v.optional(reach, DEFAULT_ROOF.overhang.gables),
    }),
    DEFAULT_ROOF.overhang,
  ),
  thickness: v.optional(thickness, DEFAULT_ROOF.thickness),
  /** along its lower edges, with pipes down the walls */
  gutters: v.optional(v.boolean(), false),
  texture: v.optional(covering, "primary"),
  /** settings of single sides, by the edge they rise from. Flat roof: "top" */
  planes: v.optional(
    v.record(
      id,
      v.strictObject({
        glass: v.optional(v.boolean()),
        texture: v.optional(covering),
        /** missing = as the whole roof */
        gutter: v.optional(v.boolean()),
        /** pipes down from its gutter, measured along its lower edge. Missing = placed by themselves */
        pipes: v.optional(v.array(v.strictObject({ id, offset: coordinate }))),
      }),
    ),
    {},
  ),
};
/** seconds somebody waits for something */
const pause = v.pipe(finite, v.minValue(0), v.maxValue(600));
/** of a waste pipe: a place on a surface. out: direction away from it. away: metres between them, more than usual */
const partOfOne = v.pipe(finite, v.minValue(-1), v.maxValue(1));
const drainPoint = v.strictObject({
  id,
  x: coordinate,
  y: v.pipe(finite, v.minValue(-5), v.maxValue(100)),
  z: coordinate,
  out: v.strictTuple([partOfOne, partOfOne, partOfOne]),
  away: v.optional(v.pipe(finite, v.minValue(0), v.maxValue(5)), 0),
  /** it comes out of the wall, or goes into the ground, here */
  hole: v.optional(v.boolean(), false),
});
/** net of dots and straight runs between them. Where more than two runs meet pipes are joined */
const drain = v.strictObject({
  id,
  color: v.optional(hex, DEFAULT_DRAIN.color),
  points: v.pipe(v.array(drainPoint), v.minLength(2), v.maxLength(200)),
  runs: v.pipe(
    v.array(
      v.strictObject({
        ...{ id, from: id, to: id },
        /** from side to side, metres */
        size: v.optional(v.pipe(finite, v.minValue(0.03), v.maxValue(0.4)), DEFAULT_DRAIN.size),
      }),
    ),
    v.minLength(1),
    v.maxLength(300),
  ),
});
/** of a path of a bird. y: metres above the ground, missing = on what is there: roof, lawn, car */
const stop = v.strictObject({
  id,
  x: coordinate,
  z: coordinate,
  y: v.optional(v.pipe(finite, v.minValue(0), v.maxValue(100))),
});
/** from one point of a path to the next one it is always as long: far ones are flown to quickly */
const stepSec = v.optional(v.pipe(finite, v.minValue(0.2), v.maxValue(20)), DEFAULT_BIRD.stepSec);
/**
 * A bird and what it does, one after another. Every path goes on where the last one ended. It is in the picture from
 * "arrive" to "leave"
 */
const bird = v.strictObject({
  id,
  name: v.optional(v.pipe(v.string(), v.maxLength(100))),
  /** the first three are pigeons */
  coat: v.optional(v.picklist(["grey", "white", "brown", "crow", "crow-hooded"]), DEFAULT_BIRD.coat),
  /** 1 = as big as a real one */
  size: v.optional(v.pipe(finite, v.minValue(0.5), v.maxValue(5)), DEFAULT_BIRD.size),
  /** from when the house is seen until it comes */
  delaySec: v.optional(pause, DEFAULT_BIRD.delaySec),
  /** the last thing always: after all it does this long passes, then it begins again */
  againSec: v.optional(pause, DEFAULT_BIRD.againSec),
  actions: v.pipe(
    v.array(
      v.variant("type", [
        v.strictObject({ id, type: v.literal("arrive"), path: v.pipe(v.array(stop), v.minLength(2)), stepSec }),
        v.strictObject({ id, type: v.literal("fly"), path: v.pipe(v.array(stop), v.minLength(1)), stepSec }),
        v.strictObject({ id, type: v.literal("leave"), path: v.pipe(v.array(stop), v.minLength(1)), stepSec }),
        v.strictObject({
          ...{ id, type: v.literal("walk"), path: v.pipe(v.array(stop), v.minLength(1)) },
          /** metres in a second */
          speed: v.optional(v.pipe(finite, v.minValue(0.05), v.maxValue(2)), DEFAULT_BIRD.speed),
        }),
        v.strictObject({ id, type: v.literal("wait"), seconds: pause }),
        v.strictObject({
          ...{ id, type: v.literal("turn") },
          /** clockwise as seen from above */
          degrees: v.pipe(finite, v.minValue(-720), v.maxValue(720)),
          /** degrees in a second */
          speed: v.optional(v.pipe(finite, v.minValue(10), v.maxValue(720)), DEFAULT_BIRD.turning),
        }),
      ]),
    ),
    v.minLength(1),
    v.maxLength(60),
    v.check(([first]) => first?.type === "arrive", "a bird has to arrive first"),
    v.check((all) => all.every(({ type }, index) => type !== "arrive" || index === 0), "a bird arrives only once"),
    v.check(
      (all) => all.every(({ type }, index) => type !== "leave" || index === all.length - 1),
      "nothing comes after leaving",
    ),
  ),
});

const annexRoof = v.strictObject({ type: v.picklist(["flat", "mono", "gable", "hip"]), ...roofEntries });

export const WALL_TEXTURES = ["primary", "secondary", "accent"] as const;
/** low = counter or balustrade, none = nothing stands there (open plan) */
export const WALL_KINDS = ["full", "low", "none"] as const;

export const designSchema = v.strictObject({
  schemaVersion: v.literal(DESIGN_VERSION),
  meta: v.optional(v.strictObject({ note: v.optional(name) }), {}),
  /** thickness belongs to the role of a wall, not to a room */
  walls: v.optional(
    v.strictObject({
      exteriorThickness: v.optional(thickness, DEFAULT_WALLS.exteriorThickness),
      partitionThickness: v.optional(thickness, DEFAULT_WALLS.partitionThickness),
    }),
    DEFAULT_WALLS,
  ),
  levels: v.array(
    v.strictObject({
      id,
      name,
      elevation: v.pipe(coordinate, v.minValue(0)),
      height,
      slabThickness: v.optional(thickness, DEFAULT_SLAB),
    }),
  ),
  rooms: v.array(
    v.strictObject({
      id,
      level: id,
      name: v.optional(name),
      /** part of the neighbour's house: shown faded, with everything which belongs to it */
      ghost: v.optional(v.boolean()),
      /** own height when it differs from the level */
      height: v.optional(height),
      /** centre line of the walls. An edge has the id of the corner it starts at */
      footprint: v.pipe(
        v.array(v.strictObject({ id, x: coordinate, z: coordinate })),
        v.minLength(3, "an outline needs at least 3 corners"),
      ),
      /** settings of single walls, by edge id. Missing = full wall */
      walls: v.optional(
        v.record(
          id,
          v.strictObject({
            kind: v.optional(v.picklist(WALL_KINDS), "full"),
            /** top of a low wall */
            height: v.optional(v.pipe(finite, v.minValue(0.1), v.maxValue(20))),
            thickness: v.optional(thickness),
            /** which of the materials of the theme is outside */
            texture: v.optional(v.picklist(WALL_TEXTURES)),
            /** inside, seen from this room. Missing = as the other walls of the room */
            finish: v.optional(finish),
          }),
        ),
        {},
      ),
      /** missing = usual colours, see interior/palette.ts */
      interior: v.optional(
        v.strictObject({
          walls: v.optional(finish),
          floor: v.optional(floorFinish),
          ceiling: v.optional(hex),
        }),
      ),
    }),
  ),
  furniture: v.array(
    v.strictObject({
      id,
      roomId: id,
      type: pluginId,
      /** up: metres above the floor. On a wall: offset from the start of the wall to the middle of the thing */
      place: v.union([
        v.strictObject({
          x: coordinate,
          z: coordinate,
          rotationDeg: v.optional(finite, 0),
          up: v.optional(v.pipe(finite, v.minValue(0), v.maxValue(20))),
        }),
        v.strictObject({
          edgeId: id,
          offset: coordinate,
          up: v.optional(v.pipe(finite, v.minValue(0), v.maxValue(20))),
        }),
      ]),
      /** high = shown on weak devices too */
      importance: v.optional(v.literal("high")),
      pluginVersion,
      params,
    }),
  ),
  openings: v.array(
    v.strictObject({
      id,
      /**
       * wall it sits in, measured from the corner the wall starts at. Or side of a roof: offset along its lower edge,
       * sill up the slope
       */
      host: v.union([v.strictObject({ roomId: id, edgeId: id }), v.strictObject({ roofId: id, planeId: id })]),
      offset: coordinate,
      sill: v.pipe(finite, v.minValue(0), v.maxValue(20)),
      width: openingSize,
      height: openingSize,
      type: pluginId,
      frame: v.optional(pluginId, DEFAULT_FRAME),
      pluginVersion,
      params,
    }),
  ),
  stairs: v.array(
    v.strictObject({
      id,
      fromLevel: id,
      toLevel: id,
      type: v.picklist(STAIR_TYPES),
      /** side the second flight goes to, for L and U */
      turn: v.optional(v.picklist(["left", "right"]), "right"),
      /** middle of the first step, and where it leads: compass of the plan, 0 = up, 90 = right */
      x: coordinate,
      z: coordinate,
      rotationDeg: v.optional(finite, 0),
      width: v.optional(v.pipe(finite, v.minValue(0.5), v.maxValue(3)), 0.9),
      /** of all steps together, without landings. Missing = comfortable steps */
      length: v.optional(v.pipe(finite, v.minValue(0.5), v.maxValue(15))),
      railing: v.optional(
        v.strictObject({ left: v.optional(v.boolean(), true), right: v.optional(v.boolean(), true) }),
        {},
      ),
    }),
  ),
  /** standing free, for landings, galleries and balconies */
  railings: v.array(
    v.strictObject({
      id,
      level: id,
      path: v.pipe(v.array(v.strictObject({ id, x: coordinate, z: coordinate })), v.minLength(2)),
      height: v.optional(v.pipe(finite, v.minValue(0.3), v.maxValue(2)), 1),
      style: v.optional(v.picklist(RAILING_STYLES), "bars"),
    }),
  ),
  roofs: v.array(
    v.strictObject({
      id,
      /** edited together: main roof and its wings */
      group: v.optional(id),
      /** of the neighbour. Missing = when there are only rooms of the neighbour under it */
      ghost: v.optional(v.boolean()),
      /** level it stands on: it is taken off before this level is */
      coversLevel: id,
      type: v.picklist(ROOF_TYPES),
      /** outer side of the walls, overhang is added. Empty for custom */
      footprint: corners,
      /** underside of the roof above the outer side of the walls */
      baseElevation: v.pipe(coordinate, v.minValue(0)),
      ...roofEntries,
      customPlanes: v.optional(
        v.array(
          v.strictObject({
            id,
            outline,
            pitchDeg: pitch,
            /** where water runs: compass of the plan, 0 = up, 90 = right */
            fallDirectionDeg: finite,
            /** underside at the lowest point */
            baseHeight: v.pipe(coordinate, v.minValue(0)),
          }),
        ),
        [],
      ),
    }),
  ),
  chimneys: v.array(
    v.strictObject({
      id,
      roofId: id,
      /** middle of it */
      x: coordinate,
      z: coordinate,
      width: v.optional(v.pipe(finite, v.minValue(0.2), v.maxValue(3)), 0.6),
      depth: v.optional(v.pipe(finite, v.minValue(0.2), v.maxValue(3)), 0.45),
      /** above the highest point of the roof */
      height: v.optional(v.pipe(finite, v.minValue(0), v.maxValue(5)), 0.6),
      cap: v.optional(v.picklist(CHIMNEY_CAPS), "slab"),
      /** missing = no */
      smoke: v.optional(v.boolean()),
    }),
  ),
  porches: v.array(
    v.strictObject({
      id,
      level: id,
      footprint: outline,
      height,
      support: v.optional(v.picklist(PORCH_SUPPORTS), "pillars"),
      texture: v.optional(v.picklist(WALL_TEXTURES), "primary"),
      roof: annexRoof,
    }),
  ),
  conservatories: v.array(
    v.strictObject({
      id,
      level: id,
      footprint: outline,
      height,
      /** low wall under the glass, 0 = none */
      sill: v.optional(v.pipe(finite, v.minValue(0), v.maxValue(2)), 0.5),
      /** width of one pane */
      bay: v.optional(v.pipe(finite, v.minValue(0.3), v.maxValue(3)), 0.8),
      texture: v.optional(v.picklist(WALL_TEXTURES), "primary"),
      /** missing = usual boards */
      floor: v.optional(floorFinish),
      /** glass, sides can be switched to the covering one by one */
      roof: annexRoof,
    }),
  ),
  /** everything around the house, standing on the ground */
  site: v.optional(
    v.strictObject({
      /** compass of the plan: where north is, 0 = up, clockwise */
      northDeg: v.optional(finite, 0),
      /** where two patches lie on each other the smaller one is seen */
      ground: v.optional(v.array(v.strictObject({ id, type: pluginId, outline })), []),
      /** and everything else which runs along a line on the ground, as a garden hose or a street */
      fences: v.optional(
        v.array(
          v.strictObject({
            id,
            type: pluginId,
            path: v.pipe(corners, v.minLength(2, "a fence needs at least 2 points")),
            /** goes on from the last point to the first one */
            closed: v.optional(v.boolean(), false),
            pluginVersion,
            params,
          }),
        ),
        [],
      ),
      /** trees, cars... x, z: its middle. rotationDeg: where its front looks, 0 = up, 90 = right */
      props: v.optional(
        v.array(
          v.strictObject({
            id,
            type: pluginId,
            x: coordinate,
            z: coordinate,
            rotationDeg: v.optional(finite, 0),
            importance: v.optional(v.literal("high")),
            pluginVersion,
            params,
          }),
        ),
        [],
      ),
    }),
    EMPTY_SITE,
  ),
  icons: v.array(
    v.strictObject({
      id,
      /** place measured from what it sits on, see icons/icons.ts. edgeId: on this wall of a room */
      anchor: v.strictObject({
        entityId: id,
        edgeId: v.optional(id),
        x: coordinate,
        y: coordinate,
        z: coordinate,
        normal: v.strictTuple([direction, direction, direction]),
      }),
      /** built-in one (icons/glyphs.ts), or the key of an uploaded picture, which always has a dot in it */
      picture: pictureKey,
      /** an uploaded SVG is drawn white on the badge, as the default ones. true = as it was painted */
      ownColors: v.optional(v.literal(true)),
      /** of its badge. Missing = accent colour of the page */
      color: v.optional(hex),
      /** read aloud and shown beside it */
      label: v.pipe(v.string(), v.minLength(1, "an icon needs a label"), v.maxLength(100)),
      /** sent when it is clicked, one of events. Missing = only the label is shown */
      event: v.optional(eventName),
      /** a small camera beside it, with a beam where it looks. towards: measured as the anchor is. reach: metres */
      camera: v.optional(
        v.strictObject({
          towards: v.pipe(
            v.strictTuple([direction, direction, direction]),
            v.check((way) => Math.hypot(...way) > 0.5, "a camera has to look somewhere"),
          ),
          angleDeg: v.pipe(finite, v.minValue(10), v.maxValue(150)),
          reach: v.pipe(finite, v.minValue(0.5), v.maxValue(50)),
          /** how much of the beam is seen. Missing = 0.37 */
          opacity: v.optional(v.pipe(finite, v.minValue(0.05), v.maxValue(1))),
        }),
      ),
    }),
  ),
  /** all names icons can send. One may wait here for its icon */
  events: v.array(eventName),
  /** missing = none */
  birds: v.optional(v.array(bird)),
  drains: v.optional(v.array(drain)),
});

const elevation = v.pipe(finite, v.minValue(0), v.maxValue(90));
/** free margin around the house, share of the picture */
const padding = v.pipe(finite, v.minValue(0), v.maxValue(0.5));
const percent = v.pipe(finite, v.minValue(0), v.maxValue(1));
const offset = v.pipe(finite, v.minValue(-1), v.maxValue(1));
const zoom = v.pipe(finite, v.minValue(0.1), v.maxValue(20));

/** not used any more, whatever is in them. Files which have such fields can still be read */
const given = <Name extends string>(...names: Name[]) =>
  Object.fromEntries(names.map((name) => [name, v.optional(v.unknown())])) as Record<
    Name,
    v.OptionalSchema<v.UnknownSchema, undefined>
  >;
const framingEntries = { fit: v.optional(v.picklist(["contain", "cover"])), padding: v.optional(padding) };

/** something turns by itself when nobody did anything for a while */
const turning = v.optional(
  v.strictObject({
    enabled: v.optional(v.boolean()),
    delaySec: v.optional(v.pipe(finite, v.minValue(0), v.maxValue(600))),
    speedDegPerSec: v.optional(v.pipe(finite, v.minValue(0.5), v.maxValue(90))),
    /** of the house, seen from above */
    direction: v.optional(v.picklist(["cw", "ccw"])),
    ...given("easeSec"),
  }),
);

/** fields of one config layer: everything optional */
const layerEntries = {
  view: v.optional(
    v.strictObject({
      azimuthDeg: v.optional(finite),
      elevationDeg: v.optional(elevation),
      distance: v.optional(zoom),
      /** how far from the middle of the house the camera looks, in sizes of the house: right / left, up, front / back */
      targetOffset: v.optional(v.strictTuple([offset, offset, offset])),
      /** what fits into the picture: the house alone, or with its garden and neighbour */
      frame: v.optional(v.picklist(["house", "site"])),
      /** small = as through a telescope, big = as from very near */
      fovDeg: v.optional(v.pipe(finite, v.minValue(10), v.maxValue(80))),
    }),
  ),
  responsive: v.optional(v.strictObject(framingEntries)),
  quality: v.optional(
    v.strictObject({
      tier: v.optional(v.picklist(["auto", "low", "medium", "high"])),
      maxPixelRatio: v.optional(v.pipe(finite, v.minValue(0.5), v.maxValue(4))),
      /** a weak device gets a lighter house: small things first, see viewer/detail.ts */
      adaptive: v.optional(v.boolean()),
    }),
  ),
  interior: v.optional(
    v.strictObject({
      peel: v.optional(
        v.strictObject({
          /** how many floors are off at the start */
          start: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
          control: v.optional(v.picklist(["stepper", "none"])),
          animate: v.optional(v.boolean()),
        }),
      ),
      /** furniture is seen through the windows of a closed house */
      showWhenClosed: v.optional(v.boolean()),
    }),
  ),
  /** doors and windows open when they are clicked */
  openings: v.optional(v.strictObject({ click: v.optional(v.boolean()) })),
  /** balls, bicycles, trees, a hose and the like can be played with */
  things: v.optional(v.strictObject({ play: v.optional(v.boolean()) })),
  motion: v.optional(
    v.strictObject({
      /** the house turns by itself when nobody did anything for a while */
      autoRotate: turning,
    }),
  ),
  theme: v.optional(
    v.strictObject({
      id: v.optional(id),
      /** theme = as it was made. The others draw any theme in another way */
      drawing: v.optional(v.picklist(["theme", ...SHADINGS])),
    }),
  ),
  lighting: v.optional(
    v.strictObject({
      sun: v.optional(
        v.strictObject({
          /** direction and height, see viewer/sun.ts */
          azimuthDeg: v.optional(finite),
          elevationDeg: v.optional(elevation),
          /** world = turned with the house, camera = stays where it is in the picture */
          relativeTo: v.optional(v.picklist(["world", "camera"])),
          intensity: v.optional(v.pipe(finite, v.minValue(0), v.maxValue(10))),
          /** auto = the lower the sun, the warmer */
          color: v.optional(v.union([v.literal("auto"), hex])),
          /** goes round the house, or round the picture when it is fixed to that */
          autoRotate: turning,
          ...given("mode", "hour", "season", "animated"),
        }),
      ),
      ambient: v.optional(v.strictObject({ intensity: v.optional(v.pipe(finite, v.minValue(0), v.maxValue(5))) })),
      shadows: v.optional(v.strictObject({ enabled: v.optional(v.boolean()), ...given("softness") })),
      /** none = the page is seen behind the house, theme = what the theme has there */
      sky: v.optional(v.union([v.picklist(["none", "auto", "theme"]), hex])),
      ...given("exposure", "nightGlow"),
    }),
  ),
  glass: v.optional(
    v.strictObject({
      mode: v.optional(v.picklist(["shine", "simple", "opaque"])),
      reflectivity: v.optional(percent),
      tint: v.optional(v.pipe(v.string(), v.regex(/^#[0-9a-f]{6}$/i))),
      opacity: v.optional(percent),
      /** how sharp the sun is mirrored in panes */
      glint: v.optional(percent),
    }),
  ),
  /** house of the neighbour. fade = the further away the paler */
  ghost: v.optional(
    v.strictObject({
      mode: v.optional(v.picklist(["fade", "flat", "solid", "off"])),
      fadeDistance: v.optional(v.pipe(finite, v.minValue(0.5), v.maxValue(50))),
      opacity: v.optional(percent),
      desaturate: v.optional(percent),
    }),
  ),
  /** slab under everything, as under a model */
  base: v.optional(
    v.strictObject({
      mode: v.optional(v.picklist(["none", "slab"])),
      margin: v.optional(v.pipe(finite, v.minValue(0), v.maxValue(20))),
      thickness: v.optional(v.pipe(finite, v.minValue(0.05), v.maxValue(5))),
    }),
  ),
  icons: v.optional(
    v.strictObject({
      scale: v.optional(v.pipe(finite, v.minValue(0.5), v.maxValue(3))),
      /** what happens to one which is behind the house */
      occlusion: v.optional(v.picklist(["hide", "dim", "always"])),
    }),
  ),
  limits: v.optional(
    v.strictObject({
      /** moving the house sideways */
      pan: v.optional(v.boolean()),
      zoom: v.optional(v.strictObject({ min: v.optional(zoom), max: v.optional(zoom) })),
      elevationDeg: v.optional(v.strictObject({ min: v.optional(elevation), max: v.optional(elevation) })),
    }),
  ),
};

const entries = {
  ...layerEntries,
  responsive: v.optional(
    v.strictObject({
      ...framingEntries,
      /** parts of a config for elements (not windows) up to this many pixels wide, see breakpoints.ts */
      breakpoints: v.optional(
        v.array(
          v.strictObject({
            maxWidth: v.pipe(v.number(), v.integer(), v.minValue(100), v.maxValue(5000)),
            overrides: v.strictObject(layerEntries),
          }),
        ),
      ),
    }),
  ),
};
const side = v.pipe(finite, v.minValue(0));

export const configLayerSchema = v.strictObject(entries);
export const configSchema = v.strictObject({
  schemaVersion: v.literal(CONFIG_VERSION),
  ...entries,
  /** the house as it was when somebody looked at its presentation last, see core/tuned.ts */
  tunedFor: v.optional(
    v.strictObject({
      size: v.strictTuple([side, side, side]),
      levels: v.pipe(v.number(), v.integer(), v.minValue(0)),
      at: v.string(),
    }),
  ),
});
