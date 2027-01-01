/*
 * Approved results: scene reports (text) and pictures of every fixture. Tests only compare with them,
 * scripts/golden.ts is the only thing which writes them.
 */
import { buildScene } from "../../src/core/build.ts";
import { complete } from "../../tools/models.ts";
import { describeScene } from "../../tools/describe-scene.ts";
import { encodePng } from "../../tools/png.ts";
import { RENDER_VIEWS, renderScene } from "../../tools/render.ts";
import { allHouses } from "./fixtures.ts";

export const REPORTS = new URL("../fixtures/reports/", import.meta.url);
export const APPROVED_PICTURES = new URL("../fixtures/renders/", import.meta.url);

export function reportFile(key: string): URL {
  return new URL(`${key}.report.txt`, REPORTS);
}

export function makeReports(): { key: string; text: string }[] {
  return allHouses().map(({ key, design }) => ({ key, text: describeScene(complete(buildScene(design))) }));
}

export function makePictures(): { file: string; png: Buffer }[] {
  return allHouses().flatMap(({ key, design }) => {
    const scene = complete(buildScene(design));
    return Object.entries(RENDER_VIEWS).map(([name, view]) => ({
      file: `${key}.${name}.png`,
      png: encodePng(renderScene(scene, view)),
    }));
  });
}
