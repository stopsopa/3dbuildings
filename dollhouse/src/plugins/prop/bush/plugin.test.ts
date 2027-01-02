import { runPluginConformance } from "../../../plugin-api/conformance.ts";
import editor from "./editor.ts";
import runtime from "./runtime.ts";

runPluginConformance(import.meta.url, runtime, editor);
