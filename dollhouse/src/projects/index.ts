/*
 * Entry of the project list bundle: importing it registers <dollhouse-projects>.
 */
import "./projects.css";
import { defineDollhouseProjects } from "./projects.ts";

export { createDollhouseProjects } from "./projects.ts";
export type { DollhouseProjects, ProjectsOptions } from "./projects.ts";

defineDollhouseProjects();
