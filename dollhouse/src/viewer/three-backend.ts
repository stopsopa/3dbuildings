/*
 * Drawing with three.js: the only file of the viewer which imports it.
 * All parts sharing a slot become one mesh, so a house is a few draw calls.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from "three";

import type { Part } from "../core/parts.ts";
import type { SlotName } from "../theme-api/slots.ts";
import { SLOTS } from "../theme-api/slots.ts";
import type { RenderBackend } from "./render-backend.ts";
import { UnsupportedBrowserError } from "./render-backend.ts";

function createRenderer(canvas: HTMLCanvasElement): WebGLRenderer {
  try {
    return new WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch {
    throw new UnsupportedBrowserError();
  }
}

/** triangles of all parts which show the same surface */
function mergeSlot(parts: readonly Part[], slot: SlotName): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  for (const part of parts) {
    // only used vertices are taken, a part usually shows several surfaces
    const placed = new Map<number, number>();
    for (const group of part.groups.filter((candidate) => candidate.slot === slot)) {
      for (const index of part.indices.slice(group.start, group.start + group.count)) {
        let vertex = placed.get(index);
        if (vertex === undefined) {
          vertex = positions.length / 3;
          placed.set(index, vertex);
          positions.push(...part.positions.slice(index * 3, index * 3 + 3));
          normals.push(...part.normals.slice(index * 3, index * 3 + 3));
        }
        indices.push(vertex);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  geometry.setIndex(indices);
  return geometry;
}

export function createThreeBackend(canvas: HTMLCanvasElement): RenderBackend {
  const renderer = createRenderer(canvas);
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const sun = new DirectionalLight(0xffffff, 2.2);
  sun.position.set(-4, 8, 6);
  scene.add(new HemisphereLight(0xffffff, 0x8a8f98, 1.6), sun);
  let meshes: Mesh<BufferGeometry, MeshStandardMaterial>[] = [];

  function clear(): void {
    for (const mesh of meshes) {
      scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    meshes = [];
  }

  return {
    setParts(parts) {
      clear();
      const slots = new Set(parts.flatMap(({ groups }) => groups.map(({ slot }) => slot)));
      meshes = Array.from(slots, (slot: SlotName) => {
        return new Mesh(mergeSlot(parts, slot), new MeshStandardMaterial({ color: SLOTS[slot], roughness: 0.9 }));
      });
      for (const mesh of meshes) {
        scene.add(mesh);
      }
    },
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
      clear();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
