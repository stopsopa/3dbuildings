import { runThemeConformance } from "../../theme-api/conformance.ts";
import theme from "./theme.ts";

runThemeConformance(import.meta.url, theme);
