/*
 * Basketball hoop: a board with a rim and a net on a pole. Front is -z. The pole stands so far behind the board that close
 * to a wall it is inside of the wall, and only the board on its two arms is seen: mounted on the wall.
 */
import type { Shape, Vec3 } from "../../../plugin-api/index.ts";
import { box, defineProp, tube, turnedBody } from "../../../plugin-api/index.ts";

const POLE = { z: 0.475, radius: 0.05 };
/** surface of the wall: the pole is well behind it */
const WALL = POLE.z - 0.11;
const BOARD = { width: 1.12, height: 0.76, back: POLE.z - 0.36, front: POLE.z - 0.39, under: 0.1 };
const RIM = { radius: 0.225, away: 0.15, thick: 0.011 };
const NET = { long: 0.4, strings: 12, narrow: 0.6 };
const LINE = { half: 0.295, height: 0.45, wide: 0.045 };

export default defineProp({
  id: "prop.basketball-hoop",
  kind: "prop",
  version: 1,
  defaults: { height: 2.6, board: "#f4f4f0", rim: "#e0592a" },
  colors: ["board", "rim"],
  mounts: { wall: WALL, pole: POLE.z },
  size: ({ height }) => ({ width: BOARD.width, depth: 1.06, height: height - BOARD.under + BOARD.height }),
  build({ height, board, rim }): Shape[] {
    const low = height - BOARD.under;
    const high = low + BOARD.height;
    const middle = BOARD.front - RIM.away - RIM.radius;
    const around = (radius: number, y: number, turn: number): Vec3 => [
      Math.cos(turn) * radius,
      y,
      middle + Math.sin(turn) * radius,
    ];
    const line = (from: number, to: number, bottom: number, top: number) =>
      box("plastic", [from, bottom, BOARD.front - 0.003], [to, top, BOARD.front], rim);
    const arm = (y: number, x: number) =>
      tube(
        "metal",
        [
          [0, y - 0.05, POLE.z],
          [x, y, BOARD.back],
        ],
        0.018,
        { corners: 6 },
      );
    const strings = Array.from({ length: NET.strings }, (_, index) => index).flatMap((index) =>
      [1, -1].map((way) =>
        tube(
          "plastic",
          [0, 1, 2, 3, 4].map((step) => {
            const share = step / 4;
            const turn = ((index + (way * step) / 2) / NET.strings) * Math.PI * 2;
            return around(RIM.radius * (1 - (1 - NET.narrow) * share ** 0.7), height - NET.long * share, turn);
          }),
          0.005,
          { corners: 3, color: "#f2f1ec" },
        ),
      ),
    );
    return [
      turnedBody(
        "metal",
        [
          { at: [0, 0, POLE.z], radius: POLE.radius },
          { at: [0, high - 0.12, POLE.z], radius: POLE.radius },
        ],
        12,
      ),
      arm(low + 0.16, 0.2),
      arm(low + 0.16, -0.2),
      arm(high - 0.2, 0.2),
      arm(high - 0.2, -0.2),
      box("plastic", [-BOARD.width / 2, low, BOARD.front], [BOARD.width / 2, high, BOARD.back], board),
      // the square one aims at
      line(-LINE.half, -LINE.half + LINE.wide, height + 0.05, height + 0.05 + LINE.height),
      line(LINE.half - LINE.wide, LINE.half, height + 0.05, height + 0.05 + LINE.height),
      line(
        -LINE.half + LINE.wide,
        LINE.half - LINE.wide,
        height + 0.05 + LINE.height - LINE.wide,
        height + 0.05 + LINE.height,
      ),
      line(-LINE.half + LINE.wide, LINE.half - LINE.wide, height + 0.05, height + 0.05 + LINE.wide),
      box("metal", [-0.07, height - 0.08, BOARD.front - RIM.away], [0.07, height + 0.01, BOARD.front - 0.003], rim),
      tube(
        "metal",
        Array.from({ length: 28 }, (_, index) => around(RIM.radius, height, (index / 28) * Math.PI * 2)),
        RIM.thick,
        { closed: true, corners: 6, color: rim },
      ),
      ...strings,
    ];
  },
});
