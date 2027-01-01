/*
 * Editor half of the plugin contract: how an element is called, which sizes make sense, and its form.
 * The form is made from a valibot schema, so what is checked and what is offered is the same thing.
 */
import * as v from "valibot";

import type { Params, Runtime } from "./index.ts";

export type Range = { min: number; max: number; start: number };
export type ElementEditor = {
  id: string;
  label: string;
  /** one sentence for the tooltip of the button which places it */
  about: string;
  params: v.GenericSchema<unknown, Params>;
  /** tooltip of every param */
  help: Record<string, { label: string; what: string; how: string }>;
  /** sizes an opening is offered with. Missing for frames */
  size?: { width: Range; height: Range; sill: Range };
};

export function defineEditor(runtime: Runtime, editor: Omit<ElementEditor, "id">): ElementEditor {
  return { id: runtime.id, ...editor };
}

/** step of a number field */
export const step = (size: number) => v.metadata<number, { step: number }>({ step: size });
/** presets: usual colours offered beside the free choice, by name */
export const color = (presets: Record<string, string> = {}) =>
  v.pipe(
    v.string(),
    v.regex(/^#[0-9a-f]{6}$/i),
    v.metadata<string, { color: true; presets: Record<string, string> }>({ color: true, presets }),
  );

/** key of a picture uploaded into the project, empty = none */
export const image = () =>
  v.pipe(v.string(), v.regex(/^[a-zA-Z0-9._-]{0,200}$/), v.metadata<string, { image: true }>({ image: true }));

export type FormField =
  | { name: string; type: "image" }
  | { name: string; type: "number"; min: number; max: number; step: number }
  | { name: string; type: "choice"; options: string[] }
  | { name: string; type: "switch" }
  | { name: string; type: "color"; presets: Record<string, string> };

type Inspectable = {
  type: string;
  entries?: Record<string, Inspectable>;
  options?: string[];
  pipe?: {
    type: string;
    requirement?: number;
    metadata?: { step?: number; image?: boolean; color?: boolean; presets?: Record<string, string> };
  }[];
};

/** schema -> description of its form, in the order of the schema */
export function formOf(schema: ElementEditor["params"]): FormField[] {
  return Object.entries((schema as unknown as Inspectable).entries ?? {}).map(([name, field]) => {
    const pipe = field.pipe ?? [];
    const limit = (type: string) => pipe.find((item) => item.type === type)?.requirement;
    const metadata = Object.assign({}, ...pipe.map((item) => item.metadata ?? {})) as {
      step?: number;
      image?: boolean;
      color?: boolean;
      presets?: Record<string, string>;
    };
    if (field.type === "number") {
      const [min, max] = [limit("min_value"), limit("max_value")];
      if (min === undefined || max === undefined) {
        throw new Error(`param "${name}" needs minValue and maxValue`);
      }
      return { name, type: "number", min, max, step: metadata.step ?? 1 };
    }
    if (field.type === "picklist") {
      return { name, type: "choice", options: field.options ?? [] };
    }
    if (field.type === "boolean") {
      return { name, type: "switch" };
    }
    if (metadata.image) {
      return { name, type: "image" };
    }
    if (metadata.color) {
      return { name, type: "color", presets: metadata.presets ?? {} };
    }
    throw new Error(`param "${name}" has a type without a form field: ${field.type}`);
  });
}
