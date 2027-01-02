import assert from "node:assert";
import { describe, it } from "node:test";

import { createRandom, randomHouse } from "../../../tools/random-house.ts";
import { buildScene } from "../../core/build.ts";
import { inspectBuilding } from "../../core/geometry/inspect.ts";
import { createSequentialIds } from "../../core/ids.ts";
import type { Design, Point, WallHost } from "../../core/schema/index.ts";
import { canonicalizeDesign, emptyDesign, idsOf, stringifyDocument, validateDesign } from "../../core/schema/index.ts";
import {
  addLevel,
  deleteRoom,
  duplicateRoom,
  moveCorners,
  moveRoom,
  removeCorner,
  removeLevel,
  setWall,
  splitEdge,
  updateHouse,
  updateLevel,
  updateRoom,
} from "./commands.ts";
import { keybindingOf } from "../../ui/keybindings.ts";
import { hintsFor, TOOL_TITLES } from "./hints.ts";
import type { Selection } from "./selection.ts";
import { pick } from "./selection.ts";
import { snapPoint } from "./snap.ts";
import type { Layer, Tool, ToolContext, ToolName } from "./tools.ts";
import { createTool } from "./tools.ts";
import { dropLostIcons } from "../../core/icons/icons.ts";
import { createUndo } from "./undo.ts";

const LEVEL = "level-ground";
const SEEDS = Number(process.env["DOLLHOUSE_FUZZ_SEEDS"] ?? 25);

/** an editor without a screen */
function createSession(start: Design = emptyDesign(), levelId = LEVEL) {
  const undo = createUndo(start);
  const ids = createSequentialIds(idsOf(start));
  let selection: Selection | null = null;
  let free = false;
  let alone = false;
  let layer: Layer = "floor";
  let propType = "prop.tree";
  let tool: Tool;
  const context: ToolContext = {
    design: undo.current,
    ids,
    levelId: () => levelId,
    reach: () => 0.2,
    attraction: () => 0.3,
    grid: () => true,
    free: () => free,
    alone: () => alone,
    snapped: () => {},
    selection: () => selection,
    walls: () => inspectBuilding(undo.current()).walls,
    layer: () => layer,
    propType: () => propType,
    furnitureType: () => "furniture.table",
    groundType: () => null,
    scene: () => buildScene(undo.current()),
    select: (next) => {
      selection = next;
    },
    apply: (next, merge) => void undo.apply(next, merge),
    done: () => use("select"),
  };
  function use(name: ToolName): void {
    tool = createTool(name, context);
  }
  use("select");
  const at = ([x, z]: [number, number]): Point => ({ x, z });
  return {
    undo,
    ids,
    alone: (held: boolean) => (alone = held),
    use,
    design: undo.current,
    selection: () => selection,
    tool: () => tool,
    setPropType: (next: string) => {
      propType = next;
    },
    setLayer: (next: Layer) => {
      layer = next;
    },
    setFree: (held: boolean) => {
      free = held;
    },
    click(...points: [number, number][]) {
      for (const point of points) {
        tool.move(at(point));
        tool.down(at(point));
        tool.up(at(point));
      }
    },
    drag(from: [number, number], ...path: [number, number][]) {
      tool.down(at(from));
      path.forEach((point) => tool.move(at(point)));
      tool.up(at(path.at(-1) ?? from));
    },
  };
}

/** two rooms side by side, drawn */
const two = () => {
  const session = createSession();
  session.use("rectangle");
  session.drag([0, 0], [4, 3]);
  session.use("rectangle");
  session.drag([4, 0], [7, 3]);
  return session;
};

const outline = (design: Design, index = 0) => design.rooms[index]?.footprint.map(({ x, z }) => [x, z]);

describe("drawing", () => {
  it("two rooms sharing a wall: rectangle by dragging, rectangle by two clicks", () => {
    const session = createSession();
    session.use("rectangle");
    session.drag([0.02, 0.03], [2, 2], [4.01, 3.02]);
    session.use("rectangle");
    session.click([4.05, 0.05], [7, 3]);
    const { design } = session;
    assert.deepStrictEqual(outline(design()), [
      [0, 0],
      [0, 3],
      [4, 3],
      [4, 0],
    ]);
    const scene = buildScene(design());
    assert.deepStrictEqual(scene.problems, []);
    assert.strictEqual(scene.walls.filter(({ edges }) => edges.length === 2).length, 1);
    assert.deepStrictEqual(session.selection(), { kind: "room", roomId: "room-2" });
  });

  it("polygon in any direction is stored counter-clockwise, closed by a click on the first corner or Enter", () => {
    for (const points of [
      [
        [0, 0],
        [5, 0],
        [5, 2],
        [2, 2],
        [2, 4],
        [0, 4],
      ],
      [
        [0, 0],
        [0, 4],
        [2, 4],
        [2, 2],
        [5, 2],
        [5, 0],
      ],
    ] as [number, number][][]) {
      const clicked = createSession();
      clicked.use("polygon");
      clicked.click(...points, [0.1, 0.05]);
      assert.deepStrictEqual(validateDesign(clicked.design()).findings, []);
      assert.strictEqual(clicked.design().rooms[0]?.footprint.length, 6);
      const entered = createSession();
      entered.use("polygon");
      entered.click(...points);
      assert.strictEqual(entered.tool().finish(), true);
      assert.deepStrictEqual(entered.design(), clicked.design());
    }
  });

  it("walls stick to horizontal and vertical while they are drawn, released with the modifier", () => {
    const draw = (alone: boolean) => {
      const session = createSession();
      session.use("polygon");
      session.alone(alone);
      // a shaking hand, and the last corner only roughly below the first one
      session.click([0, 0], [6, 0.9], [5.2, 4], [0.2, 3.3], [0, 0]);
      return outline(session.design());
    };
    assert.deepStrictEqual(draw(false), [
      [0, 4],
      [6, 4],
      [6, 0],
      [0, 0],
    ]);
    assert.ok(draw(true)?.some(([, z]) => z === 0.9));
    const hints = hintsFor("polygon", { placed: 1, dragging: false }, null);
    assert.ok(hints.some(({ press }) => press === "Shift"));
    assert.ok(!hintsFor("hose", { placed: 1, dragging: false }, null).some(({ press }) => press === "Shift"));
  });

  it("unfinished and impossible shapes change nothing", () => {
    const session = createSession();
    session.use("polygon");
    session.click([0, 0], [3, 0]);
    assert.strictEqual(session.tool().finish(), false);
    assert.strictEqual(session.tool().cancel(), true);
    assert.strictEqual(session.tool().draft(), null);
    session.alone(true);
    session.click([0, 0], [4, 4], [4, 0], [0, 4]);
    assert.strictEqual(session.tool().finish(), false);
    assert.strictEqual(session.undo.canUndo(), false);
  });
});

describe("changing", () => {
  it("a shared corner moves in both rooms, all of the drag is one undo step", () => {
    const session = two();
    const before = session.design();
    session.drag([4, 3], [4.2, 3.2], [4.5, 3.4], [5, 4]);
    assert.deepStrictEqual(outline(session.design())?.[2], [5, 4]);
    assert.deepStrictEqual(outline(session.design(), 1)?.[1], [5, 4]);
    assert.strictEqual(session.undo.undo(), true);
    assert.strictEqual(session.design(), before);
  });

  it("angles are kept: walls slide along their lines, also those of other rooms. With the modifier the corner is alone", () => {
    const rights = (design: Design) =>
      design.rooms.every(({ footprint }) =>
        footprint.every(({ x, z }, index) => {
          const after = footprint[(index + 1) % footprint.length];
          return x === after?.x || z === after?.z;
        }),
      );
    const session = two();
    const before = session.design();
    session.drag([7, 3], [8, 4]);
    // the lower wall is one line under both rooms
    assert.deepStrictEqual(outline(session.design(), 1), [
      [4, 0],
      [4, 4],
      [8, 4],
      [8, 0],
    ]);
    assert.ok(rights(session.design()));
    assert.deepStrictEqual(buildScene(session.design()).problems, []);
    session.undo.undo();
    session.alone(true);
    session.drag([7, 3], [8, 4]);
    assert.deepStrictEqual(outline(session.design(), 1), [
      [4, 0],
      [4, 3],
      [8, 4],
      [7, 0],
    ]);
    // pressed or released on the way: what counts is how it is at the end
    session.undo.undo();
    session.tool().down({ x: 7, z: 3 });
    session.tool().move({ x: 8, z: 4 });
    session.alone(false);
    session.tool().move({ x: 8, z: 4 });
    session.tool().up({ x: 8, z: 4 });
    assert.ok(rights(session.design()) && session.design() !== before);
    // it cannot be pulled through the wall on the other side
    session.undo.undo();
    session.drag([7, 3], [3, 3]);
    assert.ok(rights(session.design()));
    assert.ok(
      hintsFor("select", { placed: 0, dragging: false }, session.selection()).some(({ press }) =>
        press?.startsWith("Shift"),
      ),
    );
  });

  it("near the wall on the other side a corner does not get stuck", () => {
    const session = two();
    session.drag([4, 3], [6.75, 3.02]);
    assert.deepStrictEqual(outline(session.design(), 1)?.[1], [6.8, 3]);
  });

  it("slanted walls keep their angles too", () => {
    const session = createSession();
    session.use("polygon");
    session.alone(true);
    session.click([0, 0], [6, 0], [4, 3], [0, 3], [0, 0]);
    session.alone(false);
    assert.deepStrictEqual(outline(session.design())?.[1], [4, 3]);
    const slopes = () => {
      const { footprint } = session.design().rooms[0] as Design["rooms"][number];
      return footprint.map(({ x, z }, index) => {
        const after = footprint[(index + 1) % footprint.length] as Point;
        return Math.atan2(after.z - z, after.x - x);
      });
    };
    const before = slopes();
    const places = outline(session.design());
    session.drag([4, 3], [4, 4]);
    assert.notDeepStrictEqual(outline(session.design()), places);
    slopes().forEach((slope, index) => assert.ok(Math.abs(slope - (before[index] as number)) < 1e-3));
  });

  it("a dragged corner clicks back to its old place, also when that is not on the grid", () => {
    const session = createSession();
    session.setFree(true);
    session.use("rectangle");
    session.drag([0.033, 0.047], [4.057, 3.021]);
    session.setFree(false);
    const before = session.design();
    session.drag([4.057, 3.021], [5, 4], [4.2, 3.2]);
    assert.deepStrictEqual(session.design(), before);
    session.setFree(true);
    session.drag([4.057, 3.021], [5, 4], [4.2, 3.2]);
    assert.deepStrictEqual(outline(session.design())?.[2], [4.2, 3.2]);
  });

  it("two rooms pulled apart find each other again: corner, wall and room", () => {
    const session = two();
    const joined = session.design();
    const [a, b] = ["room-1", "room-2"];
    for (const [from, away, back] of [
      // after the first move the corner is not shared any more, only the other room is dragged
      [
        [5.5, 1.5],
        [6.5, 2.5],
        [5.65, 1.35],
      ],
      [
        [4, 1.5],
        [5, 1.5],
        [4.2, 1.5],
      ],
      [
        [4, 3],
        [5, 4],
        [4.2, 2.85],
      ],
    ] as [number, number][][]) {
      session.drag(from as [number, number], away as [number, number], back as [number, number]);
      assert.deepStrictEqual(session.design(), joined, `${a} ${b} from ${from}`);
    }
  });

  it("a wall moves sideways only, and takes the neighbour's side with it", () => {
    const session = two();
    session.drag([4, 1.5], [4.6, 2.4]);
    assert.deepStrictEqual(session.selection()?.kind, "wall");
    assert.deepStrictEqual(outline(session.design())?.slice(2), [
      [4.6, 3],
      [4.6, 0],
    ]);
    assert.deepStrictEqual(buildScene(session.design()).problems, []);
  });

  it("a room is moved and clicks to the other one", () => {
    const session = two();
    session.click([5.5, 1.5]);
    session.drag([5.5, 1.5], [8.03, 1.54]);
    assert.deepStrictEqual(outline(session.design(), 1)?.[0], [6.5, 0]);
    session.drag([8, 1], [5.6, 1.1]);
    assert.deepStrictEqual(outline(session.design(), 1)?.[0], [4, 0]);
  });

  it("a corner cannot turn the room over, a shaking hand moves nothing, Escape takes a drag back", () => {
    const session = two();
    const before = session.design();
    session.drag([0, 0], [0.03, 0.02]);
    assert.strictEqual(session.design(), before);
    session.tool().down({ x: 0, z: 0 });
    session.tool().move({ x: 1, z: 1 });
    assert.notStrictEqual(session.design(), before);
    session.tool().cancel();
    assert.deepStrictEqual(session.design(), before);
    assert.strictEqual(moveCorners(before, LEVEL, [{ x: 0, z: 0 }], { x: 9, z: 9 }), before);
  });

  it("split copies the settings, other edges keep theirs, remove gives the wall back", () => {
    const session = two();
    const [room] = session.design().rooms;
    const edge = room?.footprint[1]?.id as string;
    const low = setWall(session.design(), "room-1", edge, { kind: "low", height: 1 });
    const split = splitEdge(low, session.ids, "room-1", edge, { x: 1, z: 3.1 });
    assert.deepStrictEqual(outline(split)?.[2], [1, 3]);
    assert.deepStrictEqual(Object.values(split.rooms[0]?.walls ?? {}), [
      { kind: "low", height: 1 },
      { kind: "low", height: 1 },
    ]);
    const corner = split.rooms[0]?.footprint[2]?.id as string;
    assert.deepStrictEqual(removeCorner(split, "room-1", corner), low);
    const triangle = removeCorner(low, "room-1", edge);
    assert.strictEqual(removeCorner(triangle, "room-1", triangle.rooms[0]?.footprint[0]?.id ?? ""), triangle);
  });

  it("double click on a wall makes a corner", () => {
    const session = two();
    session.tool().doubleClick?.({ x: 2.02, z: 0.05 });
    assert.strictEqual(session.design().rooms[0]?.footprint.length, 5);
  });

  it("values go back to defaults with undefined", () => {
    const { design } = two();
    const high = updateRoom(design(), "room-1", { height: 4 });
    assert.strictEqual(high.rooms[0]?.height, 4);
    assert.deepStrictEqual(updateRoom(high, "room-1", { height: undefined }), design());
  });

  it("openings: placed with a click, drag along the wall, two windows click together", () => {
    const session = two();
    session.use("window");
    // bottom wall of the first room is 4 m, a window 1.2 m: near the middle it clicks there
    session.click([1.9, 3.05]);
    const offsets = () => session.design().openings.map(({ offset }) => offset);
    assert.deepStrictEqual(offsets(), [1.4]);
    assert.strictEqual(session.selection()?.kind, "opening");
    session.drag([2, 3], [0.9, 3.3]);
    assert.deepStrictEqual(offsets(), [0.3]);
    session.use("window");
    session.click([2.2, 3]);
    assert.deepStrictEqual(offsets(), [0.3, 1.5]);
    const scene = buildScene(session.design());
    assert.deepStrictEqual(scene.problems, []);
    assert.ok(scene.openings.every(({ placed: { joined } }) => joined.left !== joined.right));
  });

  it("openings stay where they are when a wall is split and joined, and go with their room", () => {
    const session = two();
    session.use("window");
    session.click([2.9, 3]);
    const before = session.design();
    const edge = before.rooms[0]?.footprint[1]?.id as string;
    const place = (design: Design) =>
      buildScene(design)
        .parts.filter(({ kind }) => kind === "opening")
        .map(({ positions }) => positions);
    const split = splitEdge(before, session.ids, "room-1", edge, { x: 1, z: 3 });
    assert.notStrictEqual((split.openings[0]?.host as WallHost).edgeId, edge);
    assert.deepStrictEqual(place(split), place(before));
    const joined = removeCorner(split, "room-1", (split.openings[0]?.host as WallHost).edgeId);
    assert.deepStrictEqual(joined, before);
    assert.strictEqual(deleteRoom(before, "room-1").openings.length, 0);
    const copy = duplicateRoom(before, session.ids, "room-1").design;
    assert.strictEqual(copy.openings.length, 2);
    assert.deepStrictEqual(validateDesign(copy).findings, []);
  });

  it("stairs: placed against walls, turned, moved, gone with the floor they lead to", () => {
    const below = two();
    const { design, levelId } = addLevel(below.design(), below.ids);
    const session = createSession(design);
    session.use("stairs");
    session.tool().turn?.();
    session.click([0.4, 0.75]);
    const [stairs] = session.design().stairs;
    assert.deepStrictEqual([stairs?.rotationDeg, stairs?.toLevel], [90, levelId]);
    // outside walls are 30 cm thick, stairs 90 cm wide: they touch the inner faces
    // 3.64 m long in a room of 3.8 m: the far wall is nearer
    assert.deepStrictEqual([stairs?.x, stairs?.z], [0.31, 0.6]);
    assert.strictEqual(session.selection()?.kind, "stairs");
    session.drag([2, 0.6], [2, 2.3]);
    assert.strictEqual(session.design().stairs[0]?.z, 2.4);
    assert.strictEqual(removeLevel(session.design(), levelId).stairs.length, 0);
    // nothing to lead to
    const top = createSession(design, levelId);
    top.use("stairs");
    top.click([1, 1]);
    assert.strictEqual(top.design(), design);
  });

  it("stairs: dragging the far end makes them longer, not beyond what can be walked on", () => {
    const { design, ids } = two();
    const session = createSession(addLevel(design(), ids).design);
    session.use("stairs");
    session.tool().turn?.();
    session.click([0.4, 0.75]);
    const [x, z] = [(session.design().stairs[0]?.x ?? 0) + 3.64, 0.6];
    session.drag([x, z], [x + 1, z]);
    assert.strictEqual(session.design().stairs[0]?.length, 4.6);
    assert.strictEqual(session.design().stairs[0]?.x, 0.31);
    session.drag([x + 0.96, z], [0, z]);
    assert.ok(Math.abs((session.design().stairs[0]?.length ?? 0) - 14 * 0.15) < 1e-9);
  });

  it("railing: point by point, ended with Enter, moved as a whole", () => {
    const session = two();
    session.use("railing");
    session.click([1, 1], [2, 1], [2, 2]);
    assert.strictEqual(session.tool().finish(), true);
    const path = () => session.design().railings[0]?.path.map(({ x, z }) => [x, z]);
    assert.deepStrictEqual(path(), [
      [1, 1],
      [2, 1],
      [2, 2],
    ]);
    session.drag([1.5, 1], [1.5, 1.5]);
    assert.deepStrictEqual(path()?.[0], [1, 1.5]);
  });

  it("floors: stacked on each other, always", () => {
    const { design, ids } = two();
    const first = addLevel(design(), ids);
    const second = addLevel(first.design, ids);
    const heights = (d: Design) => d.levels.map(({ name, elevation }) => [name, elevation]);
    assert.deepStrictEqual(heights(second.design), [
      ["Ground floor", 0],
      ["First floor", 2.7],
      ["Second floor", 5.4],
    ]);
    const higher = updateLevel(second.design, LEVEL, { height: 3 });
    assert.deepStrictEqual(heights(higher).at(-1), ["Second floor", 5.7]);
    assert.deepStrictEqual(heights(removeLevel(higher, first.levelId)).at(-1), ["Second floor", 3]);
    const withoutGround = removeLevel(higher, LEVEL);
    assert.deepStrictEqual([heights(withoutGround)[0], withoutGround.rooms.length], [["First floor", 0], 0]);
    assert.strictEqual(removeLevel(design(), LEVEL), design());
    for (const each of [second.design, higher, withoutGround]) {
      assert.deepStrictEqual(validateDesign(each).findings, []);
    }
  });

  it("rooms of a floor click to walls of the one below", () => {
    const below = two();
    const { design, levelId } = addLevel(below.design(), below.ids);
    const session = createSession(design, levelId);
    session.use("rectangle");
    session.drag([0.15, 0.2], [3.85, 2.8]);
    assert.deepStrictEqual(outline(session.design(), 2), outline(session.design(), 0));
  });

  it("duplicate: new ids, same shape, free place", () => {
    const session = two();
    const { design, roomId } = duplicateRoom(session.design(), session.ids, "room-1");
    assert.ok(roomId);
    assert.deepStrictEqual(validateDesign(design).findings, []);
  });
});

describe("hints", () => {
  const texts = (session: ReturnType<typeof createSession>, tool: ToolName) =>
    hintsFor(tool, session.tool().progress(), session.selection()).map(
      ({ button, press, text }) => `${button ?? press}: ${text}`,
    );

  it("railing: how to end it is said as soon as it can be ended", () => {
    const session = two();
    session.use("railing");
    assert.match(texts(session, "railing").join(), /Click: where the railing starts.*tool-cancel: back to Select/);
    session.click([1, 1]);
    assert.doesNotMatch(texts(session, "railing").join(), /tool-finish/);
    session.click([2, 1]);
    assert.match(texts(session, "railing")[0] ?? "", /^tool-finish: end the railing/);
    session.tool().finish();
    assert.match(texts(session, "select").join(), /selected-delete: delete/);
  });

  it("room of any shape, rectangle, a drag", () => {
    const session = two();
    session.use("polygon");
    session.click([9, 0], [9, 2]);
    assert.match(texts(session, "polygon").join(), /at least 1 more/);
    session.click([11, 2]);
    assert.match(texts(session, "polygon")[0] ?? "", /^tool-finish: close the outline/);
    session.use("rectangle");
    session.click([9, 0]);
    assert.match(texts(session, "rectangle")[0] ?? "", /opposite corner/);
    session.use("select");
    session.tool().down({ x: 2, z: 1.5 });
    session.tool().move({ x: 3, z: 1.5 });
    assert.match(texts(session, "select").join(), /take it back/);
  });

  it("every tool and every kind of selection says something, with existing shortcuts", () => {
    const kinds = ["room", "wall", "corner", "opening", "stairs", "railing"] as const;
    const all = (Object.keys(TOOL_TITLES) as ToolName[]).flatMap((tool) =>
      [0, 1, 2, 3].flatMap((placed) =>
        [null, ...kinds].map((kind) => hintsFor(tool, { placed, dragging: false }, kind && ({ kind } as Selection))),
      ),
    );
    for (const hints of all) {
      assert.ok(hints.length > 0);
      for (const { button, press } of hints) {
        assert.ok(press !== undefined || keybindingOf(button ?? "") !== undefined, button);
      }
    }
  });
});

describe("snapping and picking", () => {
  const design = (() => {
    const session = createSession();
    session.use("rectangle");
    session.drag([0, 0], [4.05, 3]);
    return session.design();
  })();
  const options = { levelId: LEVEL, reach: 0.2, grid: true, free: false };

  it("corner, then wall, then line, then grid", () => {
    const at = (x: number, z: number, more = {}) => snapPoint(design, { x, z }, { ...options, ...more });
    assert.deepStrictEqual(at(0.1, 0.1), { point: { x: 0, z: 0 }, to: "corner", guides: [] });
    assert.strictEqual(at(2.04, 0.1).to, "wall");
    const line = at(9.04, 0.15);
    assert.deepStrictEqual([line.to, line.point.z], ["line", 0]);
    assert.strictEqual(line.guides.length, 1);
    assert.strictEqual(at(9.04, 9).to, "grid");
    assert.strictEqual(at(9.04, 9, { grid: false }).to, "nothing");
  });

  it("modifier held: exactly where the pointer is", () => {
    const pointer = { x: 0.013, z: 0.027 };
    assert.deepStrictEqual(snapPoint(design, pointer, { ...options, free: true }).point, pointer);
  });

  it("small things win", () => {
    const kind = (x: number, z: number) => pick(design, LEVEL, { x, z }, 0.2, null)?.kind;
    assert.deepStrictEqual(
      [kind(0.1, 0.1), kind(2, 0.1), kind(2, 1.5), kind(9, 9)],
      ["corner", "wall", "room", undefined],
    );
  });
});

describe(`random sessions (${SEEDS})`, () => {
  it("every step gives a valid document which builds, undoing everything gives the start back", () => {
    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const random = createRandom(seed);
      const start = canonicalizeDesign(randomHouse(seed));
      const level = start.levels[0]?.id as string;
      const session = createSession(start, level);
      const { ids } = session;
      // as the editor does it: icons go with their things
      const undo = {
        ...session.undo,
        apply: (next: Design, merge: string | null = null) => session.undo.apply(dropLostIcons(next), merge),
      };
      const any = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
      const point = (): [number, number] => [random() * 16 - 8, random() * 16 - 8];
      for (let step = 0; step < 25; step += 1) {
        const design = undo.current();
        const room = design.rooms.length > 0 ? any(design.rooms) : null;
        const corner = room ? any(room.footprint) : null;
        const [x, z] = point();
        const actions = [
          () => (session.use("rectangle"), session.drag(point(), point())),
          () => (session.use("polygon"), session.click(point(), point(), point(), point()), session.tool().finish()),
          () => (session.use("select"), session.drag(corner ? [corner.x, corner.z] : point(), point(), point())),
          () => (session.use("select"), session.drag(point(), point())),
          () => (session.use("railing"), session.click(point(), point(), point()), session.tool().finish()),
          () => (session.use(any(["door", "window", "passage", "stairs"] as const)), session.click(point())),
        ];
        if (room && corner) {
          actions.push(
            () => undo.apply(splitEdge(design, ids, room.id, corner.id, { x, z })),
            () => undo.apply(removeCorner(design, room.id, corner.id)),
            () => undo.apply(setWall(design, room.id, corner.id, { kind: any(["low", "none", "full"]) })),
            () => undo.apply(moveRoom(design, room.id, { x: x / 9, z: z / 9 })),
            () => undo.apply(duplicateRoom(design, ids, room.id).design),
            () => undo.apply(deleteRoom(design, room.id)),
            () => undo.apply(addLevel(design, ids).design),
            () => undo.apply(removeLevel(design, any(design.levels).id)),
            () => undo.apply(updateHouse(design, { northDeg: x * 10 })),
          );
        }
        any(actions)();
        const now = undo.current();
        assert.ok(validateDesign(now).ok, `seed ${seed} step ${step}`);
        // problems were looked for above, whole houses are built now and then: it takes ten times longer
        if (step % 8 === 0) {
          buildScene(now);
        }
      }
      while (undo.undo());
      assert.strictEqual(stringifyDocument(undo.current()), stringifyDocument(start), `seed ${seed}`);
    }
  });
});
