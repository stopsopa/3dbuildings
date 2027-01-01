/*
 * Drawing with three.js: the only file of the viewer which imports it.
 *
 * - all parts sharing a surface become one mesh, so a house is a few draw calls. Glass is cut further, see dress/glass.ts
 * - many equal things are one thing drawn many times, see dress/copies.ts. The neighbour is one faded mesh, dress/ghost.ts
 * - a surface has its plain colour until its textures arrive, a missing texture leaves it so
 * - glass and metal reflect a small sky calculated from the sun, nothing is downloaded for it
 */
import type { Material, Texture } from "three";
import {
  ACESFilmicToneMapping,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DirectionalLight,
  EdgesGeometry,
  EquirectangularReflectionMapping,
  FloatType,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Quaternion,
  RepeatWrapping,
  Scene,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
  WebGLRenderer,
} from "three";

import type { Bounds, Part, Place } from "../core/parts.ts";
import { boundsOf } from "../core/parts.ts";
import type { SlotName } from "../theme-api/slots.ts";
import { SLOTS } from "../theme-api/slots.ts";
import { splitCopies } from "./dress/copies.ts";
import { GHOST_ORDER, ghostMesh } from "./dress/ghost.ts";
import { GLASS_ORDER, groupGlass, withShine } from "./dress/glass.ts";
import type { SurfaceLook } from "./dress/look.ts";
import { plainLook } from "./dress/look.ts";
import { peelKey } from "./peel.ts";
import type { BackendEvents, Lighting, RenderBackend } from "./render-backend.ts";
import { UnsupportedBrowserError } from "./render-backend.ts";
import type { Brick } from "./slam.ts";
import { BRICK, MOST_BRICKS } from "./slam.ts";

const ANISOTROPY = 4;
/** veil over what is selected: seen, but what is under it too */
const VEIL = 0.16;
/** edges of bigger things (trees, fences) would be a tangle of lines */
const FEW_TRIANGLES = 300;
const MARK_ORDER = 3;

type Drawn = Mesh | LineSegments;

function createRenderer(canvas: HTMLCanvasElement): WebGLRenderer {
  try {
    return new WebGLRenderer({ canvas, antialias: true, alpha: true });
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
function mergeSurface(parts: readonly Part[], slot: SlotName, color: string | undefined): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (const part of parts) {
    // only used vertices are taken, a part usually shows several surfaces
    const placed = new Map<number, number>();
    for (const group of part.groups.filter((candidate) => candidate.slot === slot && candidate.color === color)) {
      for (const index of part.indices.slice(group.start, group.start + group.count)) {
        let vertex = placed.get(index);
        if (vertex === undefined) {
          vertex = positions.length / 3;
          placed.set(index, vertex);
          positions.push(...part.positions.slice(index * 3, index * 3 + 3));
          normals.push(...part.normals.slice(index * 3, index * 3 + 3));
          uvs.push(...part.uvs.slice(index * 2, index * 2 + 2));
        }
        indices.push(vertex);
      }
    }
  }
  return geometryOf(positions, normals, uvs, indices);
}

/** blue above, pale at the horizon, grey ground, bright spot where the sun is */
function paintSky([sunX, sunY, sunZ]: Lighting["sun"]): DataTexture {
  const [WIDTH, HEIGHT] = [64, 32];
  const data = new Float32Array(WIDTH * HEIGHT * 4);
  for (let row = 0; row < HEIGHT; row += 1) {
    for (let column = 0; column < WIDTH; column += 1) {
      const up = Math.sin(((row + 0.5) / HEIGHT - 0.5) * Math.PI);
      const around = ((column + 0.5) / WIDTH - 0.5) * 2 * Math.PI;
      const flat = Math.sqrt(1 - up * up);
      const facing = Math.cos(around) * flat * sunX + up * sunY + Math.sin(around) * flat * sunZ;
      const glow = Math.max(0, facing) ** 60 * 12;
      const sky = up > 0 ? [0.85 - 0.55 * up, 0.92 - 0.35 * up, 1] : [0.42, 0.41, 0.39];
      data.set([...sky.map((value) => value + glow), 1], (row * WIDTH + column) * 4);
    }
  }
  const texture = new DataTexture(data, WIDTH, HEIGHT, undefined, FloatType);
  texture.mapping = EquirectangularReflectionMapping;
  texture.needsUpdate = true;
  return texture;
}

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
  const loader = new TextureLoader();

  let parts: readonly Part[] = [];
  let house: Bounds | null = null;
  let look = plainLook();
  let lighting: Lighting | null = null;
  let meshes: Drawn[] = [];
  const levelOf = new WeakMap<Drawn, string>();
  let lifts: ReadonlyMap<string, number | null> = new Map();
  let swings: ReadonlyMap<string, number> = new Map();
  /** leaves of doors and windows: closed ones are merged, each open one is a mesh which turns */
  let leaves: { mesh: Drawn; part: Part | null }[] = [];
  /** made when the first floor falls */
  let rubble: InstancedMesh | null = null;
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

  function materialOf(slot: SlotName, color: string | undefined): MeshStandardMaterial {
    const key = `${slot} ${color ?? ""}`;
    const known = materials.get(key);
    if (known) {
      return known;
    }
    const surface = look[slot];
    const final = color ?? surface.color;
    // colour of a textured surface means nothing before its texture is there
    const first = surface.texture && !color ? SLOTS[slot] : final;
    const material = new MeshStandardMaterial({
      color: first,
      roughness: surface.roughness,
      metalness: surface.metalness,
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
    const { mode, reflectivity, tint, opacity } = (lighting as Lighting).glass;
    const solid = mode === "opaque";
    const material = new MeshStandardMaterial({
      color: tint,
      roughness: look.glass.roughness,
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

  function addRepeated(level: string, { shape, places }: ReturnType<typeof splitCopies>["repeated"][number]): void {
    const part = { ...shape, entityId: "", kind: "", level, label: "" };
    shape.groups.forEach((group, index) => {
      const painted = places.some(({ colors }) => colors[index] !== undefined);
      // paint of each copy is multiplied with the colour of the material
      const mesh = new InstancedMesh(
        mergeSurface([{ ...part, groups: [group] }], group.slot, group.color),
        materialOf(group.slot, painted ? "#ffffff" : undefined),
        places.length,
      );
      places.forEach(({ place, colors }, at) => {
        mesh.setMatrixAt(at, matrixOf(place));
        if (painted) {
          mesh.setColorAt(at, new Color(colors[index] ?? look[group.slot].color));
        }
      });
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      addMesh(level, mesh);
    });
  }

  function makeRubble(): InstancedMesh {
    const mesh = new InstancedMesh(
      new BoxGeometry(...BRICK),
      new MeshStandardMaterial({ color: "#ffffff", roughness: 0.95 }),
      MOST_BRICKS,
    );
    // not all bricks were fired the same
    for (let index = 0; index < MOST_BRICKS; index += 1) {
      mesh.setColorAt(index, new Color(SLOTS.chimney).multiplyScalar(0.75 + ((index * 7) % 10) / 20));
    }
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // they are somewhere else in every frame
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  }

  function placeBricks(bricks: readonly Brick[]): void {
    if (!rubble && bricks.length === 0) {
      return;
    }
    rubble ??= makeRubble();
    rubble.count = bricks.length;
    rubble.visible = bricks.length > 0;
    bricks.forEach(({ at, axis, tumble, turn, size }, index) => {
      const turned = new Quaternion()
        .setFromAxisAngle(new Vector3(...axis), tumble)
        .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn));
      const place = new Matrix4().compose(new Vector3(...at), turned, new Vector3().setScalar(size));
      rubble?.setMatrixAt(index, place);
    });
    rubble.instanceMatrix.needsUpdate = true;
    renderer.shadowMap.needsUpdate = true;
  }

  function kept<T extends Material>(name: string, make: () => T): T {
    const made = (materials.get(name) as unknown as T | undefined) ?? make();
    materials.set(name, made as unknown as MeshStandardMaterial);
    return made;
  }

  function addMarks(level: string, own: readonly Part[]): void {
    for (const { positions, normals, indices } of own.filter(({ marked }) => marked)) {
      const geometry = geometryOf(positions, normals, undefined, indices);
      const veil = new Mesh(
        geometry,
        kept(
          "veil",
          () =>
            new MeshBasicMaterial({
              color: SLOTS.selection,
              transparent: true,
              opacity: VEIL,
              depthWrite: false,
              // lies on the same surface: without it the two would flicker
              polygonOffset: true,
              polygonOffsetFactor: -2,
              polygonOffsetUnits: -2,
            }),
        ),
      );
      veil.renderOrder = MARK_ORDER;
      addMesh(level, veil);
      if (indices.length / 3 < FEW_TRIANGLES) {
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
    const bounds = boundsOf(parts);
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
      mesh.position.y = lift ?? 0;
    }
    for (const { mesh, part } of leaves) {
      if (part?.swing) {
        const { key, at, axis, degrees } = part.swing;
        const turn = ((swings.get(key) ?? 0) * degrees * Math.PI) / 180;
        mesh.quaternion.setFromAxisAngle(new Vector3(...axis), turn);
        // turned around its hinges, not around the middle of the house
        const hinge = new Vector3(...at);
        const lift = mesh.position.y;
        mesh.position.copy(hinge).sub(hinge.clone().applyQuaternion(mesh.quaternion));
        mesh.position.y += lift;
      }
    }
  }

  const keyOf = ({ level, roof }: Part) => peelKey(level, roof === true);
  const isOpen = ({ swing }: Part) => swing !== undefined && swings.has(swing.key);

  /** everything of the parts by surface, glass by the side it looks to */
  function addSurfaces(level: string, own: readonly Part[]): void {
    const surfaces = new Map(
      own.flatMap(({ groups }) =>
        groups.map(({ slot, color }) => [`${slot} ${color ?? ""}`, { slot, color }] as const),
      ),
    );
    for (const { slot, color } of surfaces.values()) {
      if (slot !== "glass") {
        const mesh = new Mesh(mergeSurface(own, slot, color), materialOf(slot, color));
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        addMesh(level, mesh);
      }
    }
    for (const { positions, normals } of groupGlass(own)) {
      const pane = new Mesh(geometryOf(positions, normals), glassMaterial());
      pane.renderOrder = GLASS_ORDER;
      addMesh(level, pane);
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

  const isFaded = ({ ghost }: Part) => ghost === true && lighting?.ghost.mode !== "solid";

  function buildMeshes(): void {
    clearMeshes();
    leaves = [];
    if (!lighting) {
      return;
    }
    // every floor is a group of its own, so taking it off is only hiding
    for (const level of new Set(parts.map(keyOf))) {
      const all = parts.filter((part) => keyOf(part) === level);
      const faded = all.filter(isFaded);
      if (faded.length > 0) {
        addGhost(level, faded, lighting.ghost);
      }
      const { single: own, repeated } = splitCopies(all.filter((part) => !isFaded(part) && !part.swing));
      repeated.forEach((copies) => addRepeated(level, copies));
      addSurfaces(level, own);
      addMarks(
        level,
        all.filter(({ swing }) => !swing),
      );
    }
    for (const mesh of meshes) {
      scene.add(mesh);
    }
    buildLeaves();
    aimSun();
  }

  return {
    setParts(next, nextHouse) {
      parts = next;
      house = nextHouse;
      buildMeshes();
    },
    setLook(next) {
      look = next;
      clearMaterials();
      buildMeshes();
    },
    setLighting(next) {
      // comes with every change of the config: only what is really different is made again
      const before = lighting;
      const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
      lighting = next;
      if (light.shadow.mapSize.width !== next.shadows) {
        light.shadow.mapSize.setScalar(next.shadows);
        light.shadow.map?.dispose();
        light.shadow.map = null;
      }
      aimSun();
      light.intensity = next.sunIntensity;
      light.color = new Color("#fff4e2");
      scene.environmentIntensity = next.ambientIntensity;
      if (!same(before?.sun, next.sun)) {
        const sky = paintSky(next.sun);
        scene.environment?.dispose();
        scene.environment = skies.fromEquirectangular(sky).texture;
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
    setBricks: placeBricks,
    setSize(width, height, pixelRatio) {
      renderer.setPixelRatio(pixelRatio);
      // false: size in the page is set by css, only the drawing buffer changes
      renderer.setSize(width, height, false);
    },
    render(view) {
      camera.fov = view.fovDeg;
      camera.aspect = view.aspect;
      camera.near = view.near;
      camera.far = view.far;
      camera.updateProjectionMatrix();
      camera.position.set(...view.position);
      camera.lookAt(...view.target);
      renderer.render(scene, camera);
    },
    dispose() {
      disposed = true;
      clearMeshes();
      rubble?.geometry.dispose();
      (rubble?.material as Material | undefined)?.dispose();
      rubble?.dispose();
      clearMaterials();
      for (const loading of textures.values()) {
        void loading.then((texture) => texture?.dispose());
      }
      scene.environment?.dispose();
      light.dispose();
      skies.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
