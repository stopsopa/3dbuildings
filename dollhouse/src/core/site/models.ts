/*
 * Models from files: reading of GLB (the binary form of glTF) without three.js, and putting them where the build left a
 * box of their size. The same code runs in the viewer and in node, so models are in reports, budgets and pictures too.
 *
 * Only shapes are read. Names of materials are names of surfaces, how these look is decided by the theme, so a model needs
 * no textures of its own.
 */
import type { SlotName } from "../../theme-api/slots.ts";
import { isSlot } from "../../theme-api/slots.ts";
import type { Part, Shape, Vec3 } from "../parts.ts";
import { assemble, copied, emptyShape, placing } from "../parts.ts";

/** door of a car: turned around its hinge, the same as what elements return from hanging() */
export type ModelLeaf = { shape: Shape; at: Vec3; axis: Vec3; degrees: number };
export type Model = Shape & { leaves: ModelLeaf[] };
export type Models = ReadonlyMap<string, Model>;

const MAGIC = 0x46546c67;
const HEADER = 12;
const CHUNK_HEADER = 8;
/** surface of materials with names nobody knows */
const PLAIN: SlotName = "plastic";

type Accessor = { bufferView: number; byteOffset?: number; componentType: number; count: number; type: string };
type View = { byteOffset?: number; byteLength: number; byteStride?: number };
type Node = {
  mesh?: number;
  children?: number[];
  matrix?: number[];
  translation?: Vec3;
  rotation?: [number, number, number, number];
  scale?: Vec3;
  /** own addition: this node opens when it is clicked */
  extras?: { leaf?: Omit<ModelLeaf, "shape"> };
};
type Gltf = {
  accessors?: Accessor[];
  bufferViews?: View[];
  materials?: { name?: string }[];
  meshes?: {
    primitives: { attributes: Record<string, number>; indices?: number; material?: number; mode?: number }[];
  }[];
  nodes?: Node[];
  scenes?: { nodes?: number[] }[];
  scene?: number;
};

const SIZES: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const TRIANGLES = 4;

function readChunks(data: DataView): { json: Gltf; binary: DataView } {
  if (data.byteLength < HEADER || data.getUint32(0, true) !== MAGIC) {
    throw new Error("not a GLB file");
  }
  const jsonLength = data.getUint32(HEADER, true);
  const start = HEADER + CHUNK_HEADER;
  const text = new Uint8Array(data.buffer, data.byteOffset + start, jsonLength);
  const next = start + jsonLength;
  return {
    json: JSON.parse(new TextDecoder().decode(text)) as Gltf,
    binary: new DataView(data.buffer, data.byteOffset + next + CHUNK_HEADER, data.getUint32(next, true)),
  };
}

function readNumbers({ accessors, bufferViews }: Gltf, binary: DataView, index: number): number[] {
  const accessor = accessors?.[index];
  const view = bufferViews?.[accessor?.bufferView ?? -1];
  if (!accessor || !view) {
    throw new Error("model uses compressed or missing data");
  }
  const readers: Record<number, [size: number, read: (at: number) => number]> = {
    5121: [1, (at) => binary.getUint8(at)],
    5123: [2, (at) => binary.getUint16(at, true)],
    5125: [4, (at) => binary.getUint32(at, true)],
    5126: [4, (at) => binary.getFloat32(at, true)],
  };
  const reader = readers[accessor.componentType];
  const width = SIZES[accessor.type];
  if (!reader || !width) {
    throw new Error(`model has numbers of an unknown kind (${accessor.componentType} ${accessor.type})`);
  }
  const [size, read] = reader;
  const stride = view.byteStride ?? size * width;
  const first = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  return Array.from({ length: accessor.count * width }, (_, item) =>
    read(first + Math.floor(item / width) * stride + (item % width) * size),
  );
}

type Move = { point: (local: Vec3) => Vec3; direction: (local: Vec3) => Vec3 };

function moveOf({ matrix, translation = [0, 0, 0], rotation = [0, 0, 0, 1], scale = [1, 1, 1] }: Node): Move {
  const [x, y, z, w] = rotation;
  // columns: where the three axes go
  const axes: Vec3[] = matrix
    ? [0, 4, 8].map((at) => matrix.slice(at, at + 3) as Vec3)
    : [
        [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)],
        [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)],
        [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)],
      ].map((axis, index) => axis.map((value) => value * (scale[index] as number)) as Vec3);
  const offset = matrix ? (matrix.slice(12, 15) as Vec3) : translation;
  const sum = (local: Vec3, by: (axis: Vec3) => number): Vec3 =>
    [0, 1, 2].map((row) =>
      axes.reduce((total, axis, at) => total + ((axis[row] as number) * (local[at] as number)) / by(axis), 0),
    ) as Vec3;
  return {
    point: (local) => sum(local, () => 1).map((value, at) => value + (offset[at] as number)) as Vec3,
    direction(local) {
      const turned = sum(local, ([a, b, c]) => a * a + b * b + c * c);
      const length = Math.hypot(...turned) || 1;
      return turned.map((value) => value / length) as Vec3;
    },
  };
}

/** throws an Error with a readable message when it is not a model which can be used */
export function readModel(file: ArrayBuffer | Uint8Array): Model {
  const data =
    file instanceof Uint8Array ? new DataView(file.buffer, file.byteOffset, file.byteLength) : new DataView(file);
  const { json, binary } = readChunks(data);
  const whole: Model = { ...emptyShape(), leaves: [] };
  const triples = (list: number[], move: (local: Vec3) => Vec3) =>
    Array.from({ length: list.length / 3 }, (_, at) => move(list.slice(at * 3, at * 3 + 3) as Vec3)).flat();

  const add = (index: number, outer: readonly Move[], into: Shape): void => {
    const node = json.nodes?.[index];
    if (!node) {
      return;
    }
    const leaf = node.extras?.leaf;
    const shape = leaf ? emptyShape() : into;
    if (leaf) {
      whole.leaves.push({ ...leaf, shape });
    }
    // the innermost one first
    const moves = [moveOf(node), ...outer];
    for (const { attributes, indices, material, mode = TRIANGLES } of json.meshes?.[node.mesh ?? -1]?.primitives ??
      []) {
      const { POSITION, NORMAL, TEXCOORD_0 } = attributes;
      if (mode !== TRIANGLES || POSITION === undefined || NORMAL === undefined) {
        throw new Error("model has to be made of triangles with normals");
      }
      const first = shape.positions.length / 3;
      const points = readNumbers(json, binary, POSITION);
      const name = json.materials?.[material ?? -1]?.name ?? "";
      const corners =
        indices === undefined
          ? points.slice(0, points.length / 3).map((_, at) => at)
          : readNumbers(json, binary, indices);
      const through = (part: keyof Move) => (local: Vec3) => moves.reduce((value, move) => move[part](value), local);
      shape.positions.push(...triples(points, through("point")));
      shape.normals.push(...triples(readNumbers(json, binary, NORMAL), through("direction")));
      shape.uvs.push(
        ...(TEXCOORD_0 === undefined
          ? points.slice(0, (points.length / 3) * 2).fill(0)
          : readNumbers(json, binary, TEXCOORD_0)),
      );
      shape.groups.push({ slot: isSlot(name) ? name : PLAIN, start: shape.indices.length, count: corners.length });
      shape.indices.push(...corners.map((corner) => first + corner));
    }
    node.children?.forEach((child) => add(child, moves, shape));
  };
  json.scenes?.[json.scene ?? 0]?.nodes?.forEach((index) => add(index, [], whole));
  if (whole.indices.length === 0) {
    throw new Error("model has nothing to show");
  }
  return whole;
}

/** parts whose model is there get their real shape, the others stay boxes */
export function withModels(parts: readonly Part[], models: Models): Part[] {
  return parts.flatMap((part): Part[] => {
    const found = part.model && models.get(part.model.file);
    if (!part.model || !found) {
      return [part];
    }
    const { entityId, kind, level, label, model } = part;
    const { leaves, ...still } = found;
    const painted = (shape: Shape): Shape => ({
      ...shape,
      groups: shape.groups.map((group) => {
        const color = model.colors[group.slot];
        return color === undefined ? group : { ...group, color };
      }),
    });
    const place = placing(model.place);
    return [
      {
        ...copied({ entityId, kind, level, label }, [
          { key: model.file, shape: painted(still), places: [model.place] },
        ]),
        model,
        // it stays what it is: a tree can be bent, whatever its shape
        ...(part.play ? { play: part.play } : {}),
      },
      ...leaves.map(({ shape, at, axis, degrees }, index): Part => {
        const key = `${label}/door-${index + 1}`;
        return {
          ...assemble({ entityId, kind, level, label: key }, [painted(shape)], place),
          swing: { key, kind: "opens", at: place.point(at), axis: place.direction(axis), degrees },
        };
      }),
    ];
  });
}

export const modelsOf = (parts: readonly Part[]): string[] => [
  ...new Set(parts.flatMap(({ model }) => model?.file ?? [])),
];
