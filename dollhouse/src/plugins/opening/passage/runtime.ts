/* A plain hole with finished edges: the wall itself closes around it, so there is nothing to add. */
import { defineOpening } from "../../../plugin-api/index.ts";

export default defineOpening({ id: "opening.passage", kind: "opening", version: 1, defaults: {}, build: () => [] });
