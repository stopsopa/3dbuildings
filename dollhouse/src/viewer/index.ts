/*
 * Entry of the viewer bundle: importing it registers <dollhouse-viewer>.
 */
import { defineDollhouseViewer } from "./viewer.ts";

export { defaultSettings } from "../settings/settings.ts";
export { createDollhouseViewer, DOLLHOUSE_VERSION } from "./viewer.ts";
export type { DollhouseViewer, ViewerOptions } from "./viewer.ts";

defineDollhouseViewer();
