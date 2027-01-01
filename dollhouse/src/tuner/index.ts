/*
 * Entry of the tuner bundle: importing it registers <dollhouse-tuner>.
 */
import "./tuner.css";
import "../projects/projects.css";
import { defineDollhouseTuner } from "./tuner.ts";

export { createDollhouseTuner } from "./tuner.ts";
export type { DollhouseTuner, TunerOptions } from "./tuner.ts";

defineDollhouseTuner();
