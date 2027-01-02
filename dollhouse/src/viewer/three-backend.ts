/*
 * Drawing with three.js: the only file of the viewer which imports it.
 *
 * - all parts sharing a surface become one mesh, so a house is a few draw calls. Glass is cut further, see dress/glass.ts
 * - many equal things are one thing drawn many times, see dress/copies.ts. The neighbour is one faded mesh, dress/ghost.ts
 * - a surface has its plain colour until its textures arrive, a missing texture leaves it so
 * - glass and metal reflect a small sky calculated from the sun, nothing is downloaded for it
 */
import type { Material, WebGLRenderTarget } from "three";
import {
  ACESFilmicToneMapping,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DirectionalLight,
  DoubleSide,
  DynamicDrawUsage,
  EdgesGeometry,
  EquirectangularReflectionMapping,
  FloatType,
  FrontSide,
  IcosahedronGeometry,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NotEqualStencilFunc,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Quaternion,
  RepeatWrapping,
  ReplaceStencilOp,
  Scene,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";

import type { Bounds, Part, Place, Vec3 } from "../core/parts.ts";
import type { MeshStandardMaterialParameters } from "three";
import { boundsOf } from "../core/parts.ts";
import type { SlotName } from "../theme-api/slots.ts";
import { SLOTS } from "../theme-api/slots.ts";
import { CAMERA } from "../core/icons/cameras.ts";
import { edgesOf, THIN } from "./dress/edges.ts";
import { splitCopies } from "./dress/copies.ts";
import { GHOST_ORDER, ghostMesh } from "./dress/ghost.ts";
import { GLASS_ORDER, groupGlass, withShine } from "./dress/glass.ts";
import type { Style, SurfaceLook } from "./dress/look.ts";
import { PLAIN_STYLE, plainLook, styled } from "./dress/look.ts";
import { MOST_LEAVES } from "./leaves.ts";
import { paintLook, parseLook } from "../core/interior/patterns.ts";
import { keyOfPart } from "./peel.ts";
import { bentPoint } from "./play.ts";
import type { DrawnBird } from "./birds/birds.ts";
import type { Coat } from "./birds/pigeon.ts";
import { birdMesh, birdPlaces } from "./birds/pigeon.ts";
import type { Camera } from "./camera.ts";
import { mixColors } from "./sun.ts";
import type { BackendEvents, DrawnToy, Lighting, RenderBackend } from "./render-backend.ts";
import { UnsupportedBrowserError } from "./render-backend.ts";
import type { Brick } from "./slam.ts";
import { BRICK, MOST_BRICKS } from "./slam.ts";
import type { Puff } from "./smoke.ts";
import { PUFF_SHAPES, puffSurface } from "./smoke.ts";

const ANISOTROPY = 4;
/** veil over what is selected: seen, but what is under it too */
const VEIL = 0.16;
/** edges of bigger things (trees, fences) would be a tangle of lines */
const FEW_TRIANGLES = 300;
const MARK_ORDER = 3;
/** surfaces without a texture of their own: all of them are one mesh, each in its colour */
const FLAT: ReadonlySet<SlotName> = new Set([
  "furniture",
  "interior.wall",
  "interior.floor",
  "interior.ceiling",
  "interior.stairs",
]);
/** before the neighbour, who may stand behind it */
const FADING_ORDER = GHOST_ORDER - 0.7;
const SMOKE_ORDER = GLASS_ORDER + 0.5;
/** seen through windows, smoke lies over them */
const BIRD_ORDER = GLASS_ORDER + 0.4;
/** seen through windows too */
const BEAM_ORDER = GLASS_ORDER + 0.3;

type Drawn = Mesh | LineSegments;

function createRenderer(canvas: HTMLCanvasElement): WebGLRenderer {
  try {
    return new WebGLRenderer({ canvas, antialias: true, alpha: true, stencil: true });
  } catch {
    throw new UnsupportedBrowserError();
  }
}

function geometryOf(positions: number[], normals: number[], uvs?: number[], indices?: number[]): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  if (uvs) {
    geometry.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
  }
  if (indices) {
    geometry.setIndex(indices);
  }
  return geometry;
}

/** see placing() in core/parts.ts */
function matrixOf({ at, turnDeg, scale }: Place): Matrix4 {
  const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (-turnDeg * Math.PI) / 180);
  return new Matrix4().compose(new Vector3(...at), turn, new Vector3(...scale));
}

/** triangles of all parts which show the same surface in the same colour */
function mergeSurface(
  parts: readonly Part[],
  isPart: (group: Part["groups"][number]) => boolean,
  /** every corner gets the colour of its surface, which then share one material */
  paint: ((group: Part["groups"][number]) => Color) | null = null,
): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  /** white with the clearness of the corner, multiplied with the surface */
  const colors: number[] = [];
  for (const part of parts) {
    // only used vertices are taken, a part usually shows several surfaces
    let placed = new Map<number, number>();
    for (const group of part.groups.filter(isPart)) {
      const own = paint?.(group);
      // the same corner may be painted in two colours
      placed = own ? new Map() : placed;
      for (const index of part.indices.slice(group.start, group.start + group.count)) {
        let vertex = placed.get(index);
        if (vertex === undefined) {
          vertex = positions.length / 3;
          placed.set(index, vertex);
          positions.push(...part.positions.slice(index * 3, index * 3 + 3));
          normals.push(...part.normals.slice(index * 3, index * 3 + 3));
          uvs.push(...part.uvs.slice(index * 2, index * 2 + 2));
          colors.push(own?.r ?? 1, own?.g ?? 1, own?.b ?? 1, part.fades?.[index] ?? 1);
        }
        indices.push(vertex);
      }
    }
  }
  const geometry = geometryOf(positions, normals, uvs, indices);
  if (paint || parts.some(({ fades }) => fades)) {
    geometry.setAttribute("color", new BufferAttribute(new Float32Array(colors), 4));
  }
  return geometry;
}

/** long and thin, also bigger than a real one. Two crossed blades, so it is seen from every side */
function needleGeometry(): BufferGeometry {
  const [long, wide] = [0.13, 0.009];
  const corners = [-long, 0, 0, 0, 0, wide, long, 0, 0, 0, 0, -wide, -long, 0, 0, 0, wide, 0, long, 0, 0, 0, -wide, 0];
  const up = Array.from({ length: 8 }, () => [0, 1, 0]).flat();
  return geometryOf(corners, up, undefined, [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
}

/** pointed at both ends, lying flat. Bigger than a real one, which would not be seen */
function leafGeometry(): BufferGeometry {
  const corners = [
    -0.11, 0, 0, -0.03, 0.01, 0.055, 0.05, 0.008, 0.045, 0.12, 0, 0, 0.05, 0.008, -0.045, -0.03, 0.01, -0.055,
  ];
  const up = Array.from({ length: 6 }, () => [0, 1, 0]).flat();
  return geometryOf(corners, up, undefined, [0, 1, 5, 1, 2, 5, 2, 4, 5, 2, 3, 4]);
}

/** flat round spot, dark in the middle and nothing at its edge */
function shadeGeometry(): BufferGeometry {
  const AROUND = 24;
  const RINGS = [
    [0, 1],
    [0.3, 0.82],
    [0.6, 0.36],
    [0.82, 0.1],
    [1, 0],
  ] as const;
  const corners = RINGS.flatMap(([far]) =>
    Array.from({ length: AROUND }, (_, index) => {
      const turn = (index / AROUND) * Math.PI * 2;
      return [Math.cos(turn) * far, 0, -Math.sin(turn) * far];
    }),
  );
  const indices = RINGS.slice(1).flatMap((_ring, row) =>
    Array.from({ length: AROUND }, (_unused, index) => {
      const next = (index + 1) % AROUND;
      const [a, b, c, d] = [
        row * AROUND + index,
        (row + 1) * AROUND + index,
        (row + 1) * AROUND + next,
        row * AROUND + next,
      ];
      return [a, b, c, a, c, d];
    }).flat(),
  );
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(corners.flat()), 3));
  const colors = RINGS.flatMap(([, dark]) => Array.from({ length: AROUND }, () => [0, 0, 0, dark]).flat());
  geometry.setAttribute("color", new BufferAttribute(new Float32Array(colors), 4));
  geometry.setIndex(indices);
  return geometry;
}

/** lumps of smoke, one geometry for each shape */
function puffGeometry(shape: number): BufferGeometry {
  const geometry = new IcosahedronGeometry(1, 14);
  const [positions, normals] = [geometry.getAttribute("position"), geometry.getAttribute("normal")];
  for (let index = 0; index < positions.count; index += 1) {
    const towards = new Vector3().fromBufferAttribute(positions, index).normalize();
    const { at, normal } = puffSurface(shape, towards.toArray() as Vec3);
    positions.setXYZ(index, ...at);
    normals.setXYZ(index, ...normal);
  }
  geometry.computeBoundingSphere();
  return geometry;
}

/** blue above, pale at the horizon, grey ground, bright spot where the sun is */
function paintSky([sunX, sunY, sunZ]: Lighting["sun"], colors: Lighting["sky"], strength: number): DataTexture {
  const linear = (hex: string) => new Color(hex).toArray();
  const [top, horizon] = colors ? [linear(colors.top), linear(colors.horizon)] : [null, null];
  const [WIDTH, HEIGHT] = [64, 32];
  const data = new Float32Array(WIDTH * HEIGHT * 4);
  for (let row = 0; row < HEIGHT; row += 1) {
    for (let column = 0; column < WIDTH; column += 1) {
      const up = Math.sin(((row + 0.5) / HEIGHT - 0.5) * Math.PI);
      const around = ((column + 0.5) / WIDTH - 0.5) * 2 * Math.PI;
      const flat = Math.sqrt(1 - up * up);
      const facing = Math.cos(around) * flat * sunX + up * sunY + Math.sin(around) * flat * sunZ;
      const glow = Math.max(0, facing) ** 60 * 12 * strength;
      const above =
        top && horizon
          ? horizon.map((value, at) => value + ((top[at] as number) - value) * Math.max(0, up) ** 0.6)
          : [0.85 - 0.55 * up, 0.92 - 0.35 * up, 1];
      const sky = up > 0 ? above : [0.42, 0.41, 0.39];
      data.set([...sky.map((value) => value + glow), 1], (row * WIDTH + column) * 4);
    }
  }
  const texture = new DataTexture(data, WIDTH, HEIGHT, undefined, FloatType);
  texture.mapping = EquirectangularReflectionMapping;
  texture.needsUpdate = true;
  return texture;
}

/** what flies around: of a roof which fell, of a shaken tree */
type Debris = "bricks" | "leaves" | "petals" | "needles";

/** degrees: flatter than this two faces belong together */
const EDGE_DEG = 25;
/** painting what is mirrored takes time: a sun which moves does it only now and then */
const SKY_STEP = 0.1;
function skyIsOther(before: Lighting | null, { sun, sky, sunIntensity }: Lighting): boolean {
  if (!before) {
    return true;
  }
  const far = Math.hypot(...sun.map((value, axis) => value - (before.sun[axis] as number)));
  const colors = (one: Lighting["sky"]) =>
    one ? [...new Color(one.top).toArray(), ...new Color(one.horizon).toArray()] : [];
  const [was, is] = [colors(before.sky), colors(sky)];
  const paler = was.length === is.length ? Math.hypot(...is.map((value, at) => value - (was[at] as number))) : 1;
  return (
    far > SKY_STEP || paler > SKY_STEP || Math.abs(Math.min(1, sunIntensity) - Math.min(1, before.sunIntensity)) > 0.3
  );
}

/** the smoother the pane, the smaller and brighter the sun in it. Glint 0.5 = as the theme made it */
const sharpness = (roughness: number, glint: number): number =>
  glint < 0.5 ? 0.7 + (roughness - 0.7) * glint * 2 : roughness * (1 - (glint - 0.5) * 1.4);

export function createThreeBackend(canvas: HTMLCanvasElement, events: BackendEvents): RenderBackend {
  const renderer = createRenderer(canvas);
  renderer.toneMapping = ACESFilmicToneMapping;
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  // the sun stands still while the house turns: shadows are made only when something else changed
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const light = new DirectionalLight(0xffffff);
  light.castShadow = true;
  light.shadow.normalBias = 0.03;
  scene.add(light, light.target);
  const skies = new PMREMGenerator(renderer);
  let mirrored: WebGLRenderTarget | null = null;
  /** box around everything which throws shadows, as long as the parts stay the same */
  let shaded: Bounds | null = null;
  let mirroredAs: Lighting | null = null;
  const loader = new TextureLoader();

  let parts: readonly Part[] = [];
  let house: Bounds | null = null;
  let look = plainLook();
  let style: Style = PLAIN_STYLE;
  let lighting: Lighting | null = null;
  let meshes: Drawn[] = [];
  const levelOf = new WeakMap<Drawn, string>();
  let lifts: ReadonlyMap<string, number | null> = new Map();
  let swings: ReadonlyMap<string, number> = new Map();
  /** leaves of doors and windows: closed ones are merged, each open one is a mesh which turns */
  let leaves: { mesh: Drawn; part: Part | null }[] = [];
  /** made when the first floor falls, when the first tree is shaken */
  const debris: Record<Debris, InstancedMesh | null> = { bricks: null, leaves: null, petals: null, needles: null };
  /** parts a visitor has touched: taken out of the big meshes, each drawn on its own. rest: corners before bending */
  let toys: ReadonlyMap<string, DrawnToy> = new Map();
  let loose = new Map<string, { part: Part; meshes: { mesh: Drawn; rest: Float32Array }[] }>();
  /** smoke: each puff is as clear as it is old, so each has a material of its own */
  const puffs: Mesh<BufferGeometry, MeshStandardMaterial>[] = [];
  let lumps: BufferGeometry[] = [];
  let disposed = false;
  /** by address: shared by all surfaces which use them */
  const textures = new Map<string, Promise<Texture | null>>();
  const materials = new Map<string, MeshStandardMaterial>();

  function loadTexture(url: string, repeatMeters: number, isColor: boolean): Promise<Texture | null> {
    const key = `${url} ${repeatMeters}`;
    const known = textures.get(key);
    if (known) {
      return known;
    }
    const loading = loader.loadAsync(url).then(
      (texture) => {
        texture.wrapS = RepeatWrapping;
        texture.wrapT = RepeatWrapping;
        texture.repeat.setScalar(1 / repeatMeters);
        texture.anisotropy = ANISOTROPY;
        if (isColor) {
          texture.colorSpace = SRGBColorSpace;
        }
        return texture;
      },
      () => {
        events.problem("missing-texture", `texture ${url} could not be loaded, its surface stays plain`);
        return null;
      },
    );
    textures.set(key, loading);
    return loading;
  }

  async function addTextures(material: MeshStandardMaterial, surface: SurfaceLook, color: string): Promise<void> {
    if (!surface.texture) {
      return;
    }
    const { files, repeatMeters } = surface.texture;
    const [albedo, normal, roughness] = await Promise.all([
      loadTexture(files.albedo, repeatMeters, true),
      loadTexture(files.normal, repeatMeters, false),
      loadTexture(files.roughness, repeatMeters, false),
    ]);
    if (disposed || !albedo) {
      return;
    }
    material.map = albedo;
    material.normalMap = normal;
    material.roughnessMap = roughness;
    material.color.set(color);
    material.needsUpdate = true;
    events.changed();
  }

  /** wallpaper, floor, picture: see core/interior/patterns.ts */
  function addPattern(material: MeshStandardMaterial, text: string): void {
    const parsed = parseLook(text);
    if (parsed?.kind === "pattern") {
      const picture = paintLook(text);
      if (picture) {
        const texture = new DataTexture(picture.rgba, picture.size, picture.size);
        texture.wrapS = RepeatWrapping;
        texture.wrapT = RepeatWrapping;
        texture.repeat.setScalar(1 / picture.metres);
        texture.rotation = ((parsed.turnDeg ?? 0) * Math.PI) / 180;
        texture.anisotropy = ANISOTROPY;
        texture.colorSpace = SRGBColorSpace;
        texture.magFilter = LinearFilter;
        texture.minFilter = LinearMipmapLinearFilter;
        texture.generateMipmaps = true;
        texture.needsUpdate = true;
        material.map = texture;
      }
      return;
    }
    const address = parsed?.kind === "image" ? events.addressOf(parsed.key) : null;
    if (parsed?.kind !== "image" || !address) {
      events.problem(
        "missing-picture",
        `picture "${parsed?.kind === "image" ? parsed.key : text}" is not in this project`,
      );
      return;
    }
    const { width, height, turnDeg } = parsed;
    loader.loadAsync(address).then(
      (texture) => {
        if (disposed) {
          texture.dispose();
          return;
        }
        const { width: wide, height: high } = texture.image as { width: number; height: number };
        texture.wrapS = RepeatWrapping;
        texture.wrapT = RepeatWrapping;
        texture.repeat.set(1 / width, 1 / (height || (width * high) / wide));
        texture.rotation = ((turnDeg ?? 0) * Math.PI) / 180;
        texture.colorSpace = SRGBColorSpace;
        texture.anisotropy = ANISOTROPY;
        material.map = texture;
        material.needsUpdate = true;
        events.changed();
      },
      () => events.problem("missing-picture", `picture "${parsed.key}" could not be loaded`),
    );
  }

  /** colour chosen by the user, as this style takes it. undefined = the one of the surface */
  function paintOf(slot: SlotName, color: string | undefined): string | undefined {
    if (style.paper) {
      return undefined;
    }
    // rooms have one style in every theme
    if (color === undefined || style.userColors === "keep" || FLAT.has(slot) || slot.startsWith("interior.")) {
      return color;
    }
    return style.userColors === "ignore" ? undefined : mixColors(color, look[slot].color, 0.5);
  }

  /** what is the same for every solid surface of a style */
  const drawn = (color: string): MeshStandardMaterialParameters =>
    style.shading === "lines"
      ? // no light and no shade: only what is between the lines
        {
          color: "#000000",
          emissive: color,
          envMapIntensity: 0,
          toneMapped: false,
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
        }
      : { color };

  function materialOf(
    slot: SlotName,
    chosen: string | undefined,
    fading = false,
    wanted: string | undefined = undefined,
  ): MeshStandardMaterial {
    const pattern = style.shading === "pbr" ? wanted : undefined;
    const color = paintOf(slot, chosen);
    const key = `${slot} ${color ?? ""}${fading ? " fading" : ""}${pattern ? ` ${pattern}` : ""}`;
    const known = materials.get(key);
    if (known) {
      return known;
    }
    if (pattern) {
      const material = new MeshStandardMaterial({ color: "#ffffff", roughness: 0.9 });
      materials.set(key, material);
      addPattern(material, pattern);
      return material;
    }
    const surface = look[slot];
    const final = color ?? surface.color;
    // colour of a textured surface means nothing before its texture is there
    const first = surface.texture && !color ? SLOTS[slot] : final;
    const material = new MeshStandardMaterial({
      ...drawn(first),
      roughness: surface.roughness,
      metalness: surface.metalness,
      ...(fading ? { transparent: true, vertexColors: true } : {}),
    });
    materials.set(key, material);
    void addTextures(material, surface, final);
    return material;
  }

  function glassMaterial(): MeshStandardMaterial {
    const known = materials.get("glass");
    if (known) {
      return known;
    }
    const { mode, reflectivity, tint, opacity, glint } = (lighting as Lighting).glass;
    const solid = mode === "opaque";
    if (style.shading === "lines") {
      // only its edges are drawn
      const clear = new MeshStandardMaterial({ transparent: true, opacity: 0, depthWrite: false });
      materials.set("glass", clear);
      return clear;
    }
    const material = new MeshStandardMaterial({
      color: tint,
      roughness: sharpness(look.glass.roughness, glint),
      metalness: 0,
      transparent: !solid,
      opacity: solid ? 1 : opacity,
      depthWrite: solid,
      envMapIntensity: mode === "shine" ? 1 + reflectivity : 0.5,
    });
    if (mode === "shine") {
      material.onBeforeCompile = (shader) => {
        const changed = withShine(shader.fragmentShader);
        if (changed) {
          shader.uniforms["dhReflectivity"] = { value: reflectivity };
          shader.fragmentShader = changed;
        } else {
          events.problem("plain-glass", "glass cannot shine with this version of three.js, it is only see-through");
        }
      };
    }
    materials.set("glass", material);
    return material;
  }

  /** what a camera sees: light in the air, the same in every style and at every hour */
  const beamMaterial = (color = "#ffffff") =>
    kept(
      `beam ${color}`,
      () =>
        new MeshBasicMaterial({
          color,
          vertexColors: true,
          transparent: true,
          depthWrite: false,
          side: DoubleSide,
          toneMapped: false,
        }),
    );

  function clearMeshes(gone: readonly Drawn[] = meshes): void {
    for (const mesh of gone) {
      scene.remove(mesh);
      mesh.geometry.dispose();
      if (mesh instanceof InstancedMesh) {
        mesh.dispose();
      }
    }
    meshes = meshes.filter((mesh) => !gone.includes(mesh));
  }

  function clearMaterials(): void {
    for (const material of materials.values()) {
      // pictures of patterns belong to one material only, those of themes are shared and freed at the end
      if (material.map instanceof DataTexture) {
        material.map.dispose();
      }
      (material as Material).dispose();
    }
    materials.clear();
  }

  function addGhost(level: string, own: readonly Part[], ghost: Lighting["ghost"]): void {
    const { positions, normals, colors, indices } = ghostMesh(own, look, ghost, house);
    const geometry = geometryOf(positions, normals, undefined, indices);
    geometry.setAttribute("color", new BufferAttribute(new Float32Array(colors), 4));
    // drawn twice: first only how far away it is, so that walls behind its front walls do not shine through
    const depth = new Mesh(
      geometry,
      kept("ghost depth", () => new MeshBasicMaterial({ colorWrite: false })),
    );
    depth.renderOrder = GHOST_ORDER - 0.5;
    const faded = new Mesh(
      geometry,
      kept("ghost", () => new MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 1 })),
    );
    faded.renderOrder = GHOST_ORDER;
    addMesh(level, depth);
    addMesh(level, faded);
  }

  /** one shade for every face. Not left to three.js: it works the direction out from pixels, which tears thin triangles */
  function inFacets(geometry: BufferGeometry): BufferGeometry {
    if (style.shading !== "flat") {
      return geometry;
    }
    const faces = geometry.toNonIndexed();
    geometry.dispose();
    const normals = (faces.getAttribute("normal").array as Float32Array).slice();
    faces.computeVertexNormals();
    const made = faces.getAttribute("normal");
    const corners = faces.getAttribute("position");
    const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
    for (let index = 0; index < corners.count; index += 3) {
      [a, b, c].forEach((corner, at) => corner.fromBufferAttribute(corners, index + at));
      const longest = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
      if (b.sub(a).cross(c.sub(a)).length() < longest * THIN) {
        // too thin to have a direction of its own
        made.array.set(normals.subarray(index * 3, index * 3 + 9), index * 3);
      }
    }
    return faces;
  }

  function addRepeated(level: string, { shape, places }: ReturnType<typeof splitCopies>["repeated"][number]): void {
    const part = { ...shape, entityId: "", kind: "", level, label: "" };
    shape.groups.forEach((group, index) => {
      const painted = places.some(({ colors }) => colors[index] !== undefined);
      // paint of each copy is multiplied with the colour of the material
      const mesh = new InstancedMesh(
        inFacets(mergeSurface([{ ...part, groups: [group] }], () => true)),
        materialOf(group.slot, painted ? "#ffffff" : undefined),
        places.length,
      );
      places.forEach(({ place, colors }, at) => {
        mesh.setMatrixAt(at, matrixOf(place));
        if (painted) {
          mesh.setColorAt(at, new Color(paintOf(group.slot, colors[index]) ?? look[group.slot].color));
        }
      });
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      addMesh(level, mesh);
    });
  }

  function makeDebris(kind: Debris): InstancedMesh {
    const bricks = kind === "bricks";
    const most = bricks ? MOST_BRICKS : MOST_LEAVES;
    const mesh = new InstancedMesh(
      bricks ? new BoxGeometry(...BRICK) : kind === "needles" ? needleGeometry() : leafGeometry(),
      new MeshStandardMaterial({ color: "#ffffff", roughness: 0.95, side: bricks ? FrontSide : DoubleSide }),
      most,
    );
    const colors = (bricks ? ["chimney"] : ["foliage.primary", "foliage.secondary"]) as SlotName[];
    // not all bricks were fired the same, nor are all leaves equally green
    for (let index = 0; index < most; index += 1) {
      const slot = colors[index % colors.length] as SlotName;
      // as the tree or the chimney is in this style. The colour of a texture says nothing without its picture
      const shade = new Color(look[slot].texture ? SLOTS[slot] : look[slot].color);
      mesh.setColorAt(index, shade.multiplyScalar((bricks ? 0.75 : 1) + ((index * 7) % 10) / (bricks ? 20 : 12)));
    }
    mesh.castShadow = bricks;
    mesh.receiveShadow = true;
    // they are somewhere else in every frame
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  }

  /** another style: they are made again in its colours when they are needed next */
  function forgetDebris(): void {
    for (const kind of Object.keys(debris) as Debris[]) {
      const mesh = debris[kind];
      if (mesh) {
        scene.remove(mesh);
        mesh.geometry.dispose();
        (mesh.material as Material).dispose();
        mesh.dispose();
        debris[kind] = null;
      }
    }
  }

  function placeDebris(kind: Debris, pieces: readonly Brick[]): void {
    if (!debris[kind] && pieces.length === 0) {
      return;
    }
    const mesh = (debris[kind] ??= makeDebris(kind));
    mesh.count = pieces.length;
    mesh.visible = pieces.length > 0;
    pieces.forEach(({ at, axis, tumble, turn, size, color }, index) => {
      if (color) {
        // the colour its tree has in this style
        const shade = new Color(paintOf("foliage.primary", color) ?? look["foliage.primary"].color);
        mesh.setColorAt(index, shade.multiplyScalar(0.92 + (index % 5) * 0.04));
      }
      const turned = new Quaternion()
        .setFromAxisAngle(new Vector3(...axis), tumble)
        .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn));
      const place = new Matrix4().compose(new Vector3(...at), turned, new Vector3().setScalar(size));
      mesh.setMatrixAt(index, place);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (kind === "petals" && mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
    if (kind === "bricks") {
      renderer.shadowMap.needsUpdate = true;
    }
  }

  function placePuffs(next: readonly Puff[]): void {
    if (next.length > 0 && lumps.length === 0) {
      lumps = Array.from({ length: PUFF_SHAPES }, (_, shape) => puffGeometry(shape));
    }
    while (puffs.length < next.length) {
      const puff = new Mesh(lumps[0], new MeshStandardMaterial({ color: "#f4f2ee", roughness: 1, transparent: true }));
      puff.renderOrder = SMOKE_ORDER;
      puffs.push(puff);
      scene.add(puff);
    }
    puffs.forEach((mesh, index) => {
      const puff = next[index];
      mesh.visible = puff !== undefined;
      if (puff) {
        mesh.geometry = lumps[puff.shape] as BufferGeometry;
        mesh.position.set(...puff.at);
        mesh.rotation.y = puff.turn;
        mesh.scale.setScalar(puff.size);
        mesh.material.opacity = puff.clear;
      }
    });
  }

  /** birds: one mesh each, its corners are put elsewhere for every picture */
  type OwnBird = {
    coat: string;
    mesh: Mesh<BufferGeometry, MeshStandardMaterial>;
    shade: Mesh<BufferGeometry, MeshBasicMaterial>;
  };
  const birds = new Map<string, OwnBird>();

  function makeBird(coat: Coat): OwnBird {
    const { colors, indices, corners } = birdMesh(coat);
    const geometry = new BufferGeometry();
    const places = new BufferAttribute(new Float32Array(corners * 3), 3);
    places.setUsage(DynamicDrawUsage);
    geometry.setAttribute("position", places);
    geometry.setAttribute("color", new BufferAttribute(colors, 3));
    geometry.setIndex(new BufferAttribute(indices, 1));
    const mesh = new Mesh(
      geometry,
      // feathers are seen from both sides
      new MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: DoubleSide, transparent: true }),
    );
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.renderOrder = BIRD_ORDER;
    const shade = new Mesh(
      shadeGeometry(),
      new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false }),
    );
    Object.assign(shade.material, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    shade.renderOrder = BIRD_ORDER - 0.01;
    scene.add(shade, mesh);
    return { coat, mesh, shade };
  }

  function freeBird(key: string): void {
    const own = birds.get(key);
    if (own) {
      scene.remove(own.mesh, own.shade);
      for (const { geometry, material } of [own.mesh, own.shade]) {
        geometry.dispose();
        material.dispose();
      }
      birds.delete(key);
    }
  }

  function placeBirds(next: readonly DrawnBird[]): void {
    const wanted = new Map(next.map((bird) => [bird.key, bird]));
    for (const [key, { coat }] of [...birds]) {
      if (wanted.get(key)?.coat !== coat) {
        freeBird(key);
      }
    }
    for (const { key, coat, pose, seen, shade: under } of next) {
      const own = birds.get(key) ?? makeBird(coat);
      birds.set(key, own);
      const { mesh, shade } = own;
      const places = mesh.geometry.getAttribute("position") as BufferAttribute;
      birdPlaces(pose, places.array as Float32Array, coat);
      places.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
      const { material } = mesh;
      material.opacity = seen;
      // a white model and a line drawing have birds of their own kind: of plaster, and of ink
      const plain = style.shading === "lines" ? style.edges : style.paper;
      if (material.vertexColors === (plain !== null)) {
        material.vertexColors = plain === null;
        material.needsUpdate = true;
      }
      material.color.set(plain ?? "#ffffff");
      shade.visible = under.strength > 0.004 && style.shading !== "lines";
      shade.position.set(...under.at);
      shade.scale.setScalar(under.radius);
      shade.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(...under.normal));
      shade.material.opacity = under.strength;
    }
  }

  function kept<T extends Material>(name: string, make: () => T): T {
    const made = (materials.get(name) as unknown as T | undefined) ?? make();
    materials.set(name, made as unknown as MeshStandardMaterial);
    return made;
  }

  function addMarks(level: string, own: readonly Part[]): void {
    for (const { positions, normals, indices, fades } of own.filter(({ marked }) => marked)) {
      const geometry = geometryOf(positions, normals, undefined, indices);
      if (fades) {
        const colors = new Float32Array(fades.flatMap((clear) => [1, 1, 1, clear]));
        geometry.setAttribute("color", new BufferAttribute(colors, 4));
      }
      const veil = new Mesh(
        geometry,
        kept(
          fades ? "veil fading" : "veil",
          () =>
            new MeshBasicMaterial({
              vertexColors: fades !== undefined,
              color: SLOTS.selection,
              transparent: true,
              opacity: VEIL,
              depthWrite: false,
              // lies on the same surface: without it the two would flicker
              polygonOffset: true,
              polygonOffsetFactor: -2,
              polygonOffsetUnits: -2,
              // once for every pixel: a front lies close before its cupboard, both together would be twice as blue
              stencilWrite: true,
              stencilRef: 1,
              stencilFunc: NotEqualStencilFunc,
              stencilZPass: ReplaceStencilOp,
            }),
        ),
      );
      veil.renderOrder = MARK_ORDER;
      addMesh(level, veil);
      if (!fades && indices.length / 3 < FEW_TRIANGLES) {
        const edges = new LineSegments(
          new EdgesGeometry(geometry, 30),
          kept("edges", () => new LineBasicMaterial({ color: SLOTS.selection })),
        );
        edges.renderOrder = MARK_ORDER;
        addMesh(level, edges);
      }
    }
  }

  function addMesh(level: string, mesh: Drawn): void {
    levelOf.set(mesh, level);
    meshes.push(mesh);
  }

  /** everything inside of a box as seen from the sun, no more: the smaller it is, the sharper shadows are */
  function aimSun(): void {
    // a street goes on and on, and throws no shadow
    shaded ??= boundsOf(parts.filter(({ fades }) => !fades)) ?? boundsOf(parts);
    const bounds = shaded;
    if (!bounds || !lighting) {
      return;
    }
    const middle = bounds.min.map((low, axis) => (low + (bounds.max[axis] as number)) / 2) as [number, number, number];
    const radius = Math.hypot(...bounds.min.map((low, axis) => (bounds.max[axis] as number) - low)) / 2;
    light.target.position.set(...middle);
    light.position.set(
      ...(middle.map((at, axis) => at + (lighting?.sun[axis] as number) * radius * 2) as typeof middle),
    );
    Object.assign(light.shadow.camera, {
      left: -radius,
      right: radius,
      top: radius,
      bottom: -radius,
      near: radius / 2,
      far: radius * 3.5,
    });
    light.shadow.camera.updateProjectionMatrix();
    renderer.shadowMap.needsUpdate = true;
  }

  function applyLifts(): void {
    renderer.shadowMap.needsUpdate = true;
    for (const mesh of meshes) {
      const lift = lifts.get(levelOf.get(mesh) as string);
      mesh.visible = lift !== null;
      // what stands in the garden is never lifted, and a toy has a place of its own
      if (lift !== undefined) {
        mesh.position.y = lift ?? 0;
      }
    }
    for (const { mesh, part } of leaves) {
      if (part?.swing) {
        const { key, at, axis, degrees, by } = part.swing;
        const turn = ((swings.get(key) ?? 0) * degrees * Math.PI) / 180;
        mesh.quaternion.setFromAxisAngle(new Vector3(...axis), turn);
        // turned around its hinges, not around the middle of the house
        const hinge = new Vector3(...at);
        const lift = lifts.get(levelOf.get(mesh) as string) ?? 0;
        mesh.position.copy(hinge).sub(hinge.clone().applyQuaternion(mesh.quaternion));
        mesh.position.y += lift;
        if (by) {
          mesh.position.addScaledVector(new Vector3(...by), swings.get(key) ?? 0);
        }
      }
    }
  }

  const keyOf = (part: Part) => keyOfPart(part);
  const isOpen = ({ swing }: Part) => swing !== undefined && swings.has(swing.key);

  /** lines where two faces meet at an angle, and around what is open */
  function addEdges(level: string, geometry: BufferGeometry): void {
    const { edges } = style;
    if (edges !== null) {
      const ink = () => new LineBasicMaterial({ color: edges, toneMapped: false });
      const corners = geometry.getAttribute("position").array;
      const indices = geometry.index?.array ?? Array.from({ length: corners.length / 3 }, (_, index) => index);
      const lines = new BufferGeometry();
      lines.setAttribute("position", new BufferAttribute(new Float32Array(edgesOf(corners, indices, EDGE_DEG)), 3));
      addMesh(level, new LineSegments(lines, kept("ink", ink)));
    }
  }

  /** everything of the parts by surface, glass by the side it looks to */
  function addSurfaces(level: string, all: readonly Part[]): void {
    const own = all.filter(({ fades }) => !fades);
    for (const part of all.filter(({ fades }) => fades)) {
      const isBeam = part.kind === CAMERA;
      for (const { slot, color } of part.groups) {
        const mesh = new Mesh(
          mergeSurface([part], (group) => group.slot === slot && group.color === color),
          isBeam ? beamMaterial(color) : materialOf(slot, color, true),
        );
        mesh.receiveShadow = !isBeam;
        mesh.renderOrder = isBeam ? BEAM_ORDER : FADING_ORDER;
        addMesh(level, mesh);
      }
    }
    const isFlat = ({ slot, look: pattern }: Part["groups"][number]) => FLAT.has(slot) && pattern === undefined;
    const nameOf = ({ slot, color, look: pattern }: Part["groups"][number]) =>
      `${slot} ${color ?? ""} ${pattern ?? ""}`;
    const surfaces = new Map(
      own.flatMap(({ groups }) =>
        groups.filter((group) => !isFlat(group)).map((group) => [nameOf(group), group] as const),
      ),
    );
    const addSolid = (surface: BufferGeometry, material: MeshStandardMaterial) => {
      const geometry = inFacets(surface);
      const mesh = new Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      addMesh(level, mesh);
      addEdges(level, geometry);
    };
    for (const [name, { slot, color, look: pattern }] of surfaces) {
      if (slot !== "glass") {
        addSolid(
          mergeSurface(own, (group) => nameOf(group) === name),
          materialOf(slot, color, false, pattern),
        );
      }
    }
    if (own.some(({ groups }) => groups.some(isFlat))) {
      const paints = new Map<string, Color>();
      const paint = ({ slot, color }: Part["groups"][number]): Color => {
        const name = paintOf(slot, color) ?? look[slot].color;
        const made = paints.get(name) ?? new Color(name);
        paints.set(name, made);
        return made;
      };
      addSolid(
        mergeSurface(own, isFlat, paint),
        kept("flat", () =>
          style.shading === "lines"
            ? new MeshStandardMaterial(drawn(style.paper ?? "#ffffff"))
            : new MeshStandardMaterial({ ...drawn("#ffffff"), vertexColors: true, roughness: 0.85 }),
        ),
      );
    }
    for (const { positions, normals } of groupGlass(own)) {
      const pane = new Mesh(geometryOf(positions, normals), glassMaterial());
      pane.renderOrder = GLASS_ORDER;
      addMesh(level, pane);
      addEdges(level, pane.geometry);
    }
  }

  /** apart from the rest, so opening a door makes only doors and windows again */
  function buildLeaves(): void {
    clearMeshes(leaves.map(({ mesh }) => mesh));
    leaves = [];
    const all = parts.filter((part) => part.swing && !isFaded(part));
    const add = (level: string, own: readonly Part[], part: Part | null) => {
      const before = meshes.length;
      addSurfaces(level, own);
      addMarks(level, own);
      for (const mesh of meshes.slice(before)) {
        leaves.push({ mesh, part });
        scene.add(mesh);
      }
    };
    for (const level of new Set(all.map(keyOf))) {
      add(
        level,
        all.filter((part) => keyOf(part) === level && !isOpen(part)),
        null,
      );
    }
    all.filter(isOpen).forEach((part) => add(keyOf(part), [part], part));
    applyLifts();
  }

  /** equal pieces drawn at once have no lines along their edges: with lines every piece is drawn by itself */
  const splitted = (own: readonly Part[]) =>
    style.edges === null ? splitCopies(own) : { single: [...own], repeated: [] };

  const isFaded = ({ ghost }: Part) => ghost === true && lighting?.ghost.mode !== "solid";

  const isLoose = ({ play, label }: Part) => play !== undefined && toys.has(label);

  function buildLevel(level: string): void {
    const all = parts.filter((part) => keyOf(part) === level);
    const faded = all.filter(isFaded);
    if (faded.length > 0) {
      addGhost(level, faded, (lighting as Lighting).ghost);
    }
    const still = all.filter((part) => !part.swing && !isLoose(part));
    const { single: own, repeated } = splitted(still.filter((part) => !isFaded(part)));
    repeated.forEach((copies) => addRepeated(level, copies));
    addSurfaces(level, own);
    addMarks(level, still);
  }

  function makeLoose(part: Part): void {
    const before = meshes.length;
    addSurfaces(keyOf(part), [part]);
    addMarks(keyOf(part), [part]);
    const made = meshes.slice(before).map((mesh) => {
      // it may be far away from where it was built
      mesh.frustumCulled = false;
      scene.add(mesh);
      return { mesh, rest: (mesh.geometry.getAttribute("position").array as Float32Array).slice() };
    });
    loose.set(part.label, { part, meshes: made });
  }

  function buildLoose(): void {
    loose = new Map();
    parts.filter(isLoose).forEach(makeLoose);
    moveLoose();
  }

  function moveLoose(): void {
    for (const [label, { part, meshes: own }] of loose) {
      const { pose, bend, shape } = toys.get(label) ?? {};
      if (shape) {
        clearMeshes(own.map(({ mesh }) => mesh));
        makeLoose({ ...part, ...shape });
        continue;
      }
      for (const { mesh, rest } of own) {
        if (pose) {
          mesh.quaternion.set(...pose.turn);
          mesh.position.set(...pose.at).sub(new Vector3(...pose.about).applyQuaternion(mesh.quaternion));
        }
        if (bend) {
          const corners = mesh.geometry.getAttribute("position") as BufferAttribute;
          for (let index = 0; index < corners.count; index += 1) {
            corners.setXYZ(index, ...bentPoint(bend, rest.subarray(index * 3, index * 3 + 3) as unknown as Vec3));
          }
          corners.needsUpdate = true;
        }
      }
    }
    renderer.shadowMap.needsUpdate = true;
  }

  function placeToys(next: ReadonlyMap<string, DrawnToy>): void {
    const fresh = parts.filter(({ label, play }) => play && next.has(label) !== toys.has(label));
    toys = next;
    if (!lighting) {
      return;
    }
    if (fresh.length > 0) {
      // taken out of the meshes of its group, only these are made again
      const levels = new Set(fresh.map(keyOf));
      const apart = new Set(leaves.map(({ mesh }) => mesh));
      clearMeshes(meshes.filter((mesh) => levels.has(levelOf.get(mesh) as string) && !apart.has(mesh)));
      const before = meshes.length;
      levels.forEach(buildLevel);
      meshes.slice(before).forEach((mesh) => scene.add(mesh));
      buildLoose();
      return;
    }
    moveLoose();
  }

  function buildMeshes(): void {
    clearMeshes();
    leaves = [];
    if (!lighting) {
      return;
    }
    // every floor is a group of its own, so taking it off is only hiding
    for (const level of new Set(parts.map(keyOf))) {
      buildLevel(level);
    }
    for (const mesh of meshes) {
      scene.add(mesh);
    }
    buildLeaves();
    buildLoose();
    aimSun();
  }

  function draw(view: Camera): void {
    camera.fov = view.fovDeg;
    camera.aspect = view.aspect;
    camera.near = view.near;
    camera.far = view.far;
    camera.updateProjectionMatrix();
    camera.position.set(...view.position);
    camera.lookAt(...view.target);
    renderer.render(scene, camera);
  }

  return {
    setParts(next, nextHouse) {
      parts = next;
      shaded = null;
      house = nextHouse;
      buildMeshes();
    },
    setLook(next, nextStyle = PLAIN_STYLE) {
      style = nextStyle;
      look = styled(next, style);
      forgetDebris();
      clearMaterials();
      buildMeshes();
    },
    setLighting(next) {
      // comes with every change of the config: only what is really different is made again
      const before = lighting;
      const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
      lighting = next;
      light.castShadow = next.shadows > 0;
      if (next.shadows > 0 && light.shadow.mapSize.width !== next.shadows) {
        light.shadow.mapSize.setScalar(next.shadows);
        light.shadow.map?.dispose();
        light.shadow.map = null;
      }
      if (!same([before?.sun, before?.shadows], [next.sun, next.shadows])) {
        aimSun();
      }
      light.intensity = next.sunIntensity;
      light.color = new Color(next.sunColor);
      scene.environmentIntensity = next.ambientIntensity;
      if (!mirrored || skyIsOther(mirroredAs, next)) {
        mirroredAs = next;
        const sky = paintSky(next.sun, next.sky, Math.min(1, next.sunIntensity));
        mirrored?.dispose();
        mirrored = skies.fromEquirectangular(sky);
        scene.environment = mirrored.texture;
        sky.dispose();
      }
      if (!same(before?.glass, next.glass)) {
        materials.get("glass")?.dispose();
        materials.delete("glass");
      }
      if (!same([before?.glass, before?.ghost], [next.glass, next.ghost])) {
        buildMeshes();
      }
    },
    setLifts(next) {
      lifts = next;
      applyLifts();
    },
    setSwings(next) {
      const open = () =>
        parts
          .filter((part) => part.swing && isOpen(part))
          .map(({ label }) => label)
          .join();
      const before = open();
      swings = next;
      if (open() === before) {
        applyLifts();
      } else {
        buildLeaves();
      }
    },
    setBricks: (bricks) => placeDebris("bricks", bricks),
    setLeaves(leaves) {
      placeDebris(
        "leaves",
        leaves.filter(({ needle, color }) => !needle && !color),
      );
      placeDebris(
        "petals",
        leaves.filter(({ needle, color }) => !needle && color),
      );
      placeDebris(
        "needles",
        leaves.filter(({ needle }) => needle),
      );
    },
    setToys: placeToys,
    setSmoke: placePuffs,
    setBirds: placeBirds,
    setSize(width, height, pixelRatio) {
      renderer.setPixelRatio(pixelRatio);
      // false: size in the page is set by css, only the drawing buffer changes
      renderer.setSize(width, height, false);
    },
    render: draw,
    async capture(view, width, height) {
      const before = renderer.getSize(new Vector2());
      const ratio = renderer.getPixelRatio();
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      draw({ ...view, aspect: width / height });
      // the picture is taken at once, only the file is made later
      const file = new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      renderer.setPixelRatio(ratio);
      renderer.setSize(before.x, before.y, false);
      return file;
    },
    dispose() {
      disposed = true;
      clearMeshes();
      for (const mesh of Object.values(debris)) {
        mesh?.geometry.dispose();
        (mesh?.material as Material | undefined)?.dispose();
        mesh?.dispose();
      }
      puffs.forEach(({ material }) => material.dispose());
      [...birds.keys()].forEach(freeBird);
      lumps.forEach((geometry) => geometry.dispose());
      clearMaterials();
      for (const loading of textures.values()) {
        void loading.then((texture) => texture?.dispose());
      }
      mirrored?.dispose();
      light.dispose();
      skies.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
