/*
 * Builtin elements by id, runtime half. The lists themselves are generated from the directories.
 *
 * A theme may give elements other shapes. Building is one synchronous step, so for its time the shapes of the theme are
 * put in place of the usual ones (withSkin), and everything which looks for an element finds the right one. Sizes, params
 * and behaviour always stay those of the element.
 */
import type { FrameProfile, Params, PropRuntime, Runtime } from "../plugin-api/index.ts";
import type { SlotName } from "../theme-api/slots.ts";
import type { Theme } from "../theme-api/theme.ts";
import { RUNTIMES } from "./runtimes.generated.ts";

const BY_ID = new Map(RUNTIMES.map((runtime) => [runtime.id, runtime]));
export type Skin = Pick<Theme, "id" | "elements">;

/** file of a model which belongs to a theme: "theme:blocks/tree.glb" */
export const THEME_MODEL = "theme:";

let skin: Skin | null = null;
const dressed = new WeakMap<Skin, Map<string, Runtime>>();

/** an element with the shape a theme gives it */
export function dress(runtime: Runtime, { id, elements }: Skin): Runtime {
  const variant = elements[runtime.id];
  if (variant === undefined || variant === "usual") {
    return runtime;
  }
  if (runtime.kind === "prop") {
    const { build: _usual, model: _file, ...rest } = runtime;
    const sheds = "sheds" in variant && variant.sheds ? { sheds: variant.sheds } : {};
    if ("model" in variant) {
      return { ...rest, ...sheds, model: `${THEME_MODEL}${id}/${variant.model}`, stretched: true };
    }
    const { build } = variant as { build: (...all: unknown[]) => ReturnType<NonNullable<PropRuntime["build"]>> };
    return {
      ...rest,
      ...sheds,
      build: (params: Params, random: () => number) => build(params, random, runtime.size(params)),
    };
  }
  return { ...runtime, ...variant } as Runtime;
}

export const findRuntime = (id: string): Runtime | undefined => {
  const usual = BY_ID.get(id);
  if (!usual || !skin) {
    return usual;
  }
  const known = dressed.get(skin) ?? new Map<string, Runtime>();
  dressed.set(skin, known);
  const made = known.get(id) ?? dress(usual, skin);
  known.set(id, made);
  return made;
};

/** for keys of what is kept: the same element looks different in another theme */
export const skinName = (): string => skin?.id ?? "";

export function withSkin<T>(next: Skin | null, build: () => T): T {
  const before = skin;
  skin = next;
  try {
    return build();
  } finally {
    skin = before;
  }
}

/** elements a theme has to answer: all outside of the house. Rooms have one style, people and cats keep theirs */
export const THEMED_ELEMENTS: readonly Runtime[] = RUNTIMES.filter(
  ({ kind }) => kind !== "furniture" && kind !== "living",
);

const PLAIN_FRAME: FrameProfile = { width: 0.06, depth: 0.07 };

/** its surface. Every kind of frame has one of its own, so a style can give each another look */
export function frameSlot(id: string): SlotName {
  const runtime = BY_ID.get(id);
  return (runtime?.kind === "frame" ? runtime.slot : undefined) ?? "frame.primary";
}

export function frameProfile(id: string): FrameProfile {
  const runtime = BY_ID.get(id);
  return runtime?.kind === "frame" ? runtime.profile : PLAIN_FRAME;
}
