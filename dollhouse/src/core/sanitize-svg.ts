/*
 * Cleaning of uploaded SVG files: an SVG can carry scripts, and may come from anybody.
 * Allow-list only: the file is read token by token and written again from known drawing elements and attributes, so what
 * is not understood is never copied. Same function in browser and server, therefore no DOM.
 *
 * Returns null when the file is not a well-formed SVG.
 */
const ELEMENTS = new Set(
  (
    "svg g path rect circle ellipse line polyline polygon text tspan title desc defs use symbol clipPath mask " +
    "linearGradient radialGradient stop pattern"
  ).split(" "),
);
const ATTRIBUTES = new Set(
  (
    "id class xmlns viewBox width height x y x1 y1 x2 y2 cx cy r rx ry fx fy d points transform fill stroke color opacity " +
    "fill-opacity fill-rule stroke-opacity stroke-width stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray " +
    "stroke-dashoffset clip-path clip-rule mask offset stop-color stop-opacity gradientUnits gradientTransform spreadMethod " +
    "patternUnits patternContentUnits patternTransform clipPathUnits maskUnits maskContentUnits preserveAspectRatio " +
    "font-size font-family font-weight font-style text-anchor dominant-baseline letter-spacing dx dy rotate display visibility " +
    "vector-effect role aria-label aria-hidden href"
  ).split(" "),
);
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const TOKEN =
  /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<![^>[]*>|<\/?[^<>"']*(?:(?:"[^"]*"|'[^']*')[^<>"']*)*>|[^<]+/y;
const TAG = /^<(\/?)([A-Za-z][\w.-]*(?::[A-Za-z][\w.-]*)?)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>$/;
const ATTRIBUTE = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
/** only the five entities of XML and numbers: others could be defined inside of the file */
const ENTITY = /&(?!(?:amp|lt|gt|quot|apos|#\d{1,7}|#x[0-9a-fA-F]{1,6});)/;
const PLAIN_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (_all, name: string) => {
    if (name.startsWith("#")) {
      const code = name[1] === "x" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
      return code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    return PLAIN_ENTITIES[name] ?? "";
  });
}

const encode = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** links and url() may point only into the same file */
function isSafeValue(name: string, value: string): boolean {
  if (name === "href") {
    return /^#[\w.-]+$/.test(value);
  }
  if (name === "xmlns") {
    return value === SVG_NAMESPACE;
  }
  const withoutLocal = value.replace(/url\(\s*#[\w.-]+\s*\)/g, "");
  return !/url\s*\(|script:|data:|expression|@import|\\/i.test(withoutLocal);
}

function cleanAttributes(source: string): string {
  let out = "";
  const seen = new Set<string>();
  for (const [, rawName = "", double, single] of source.matchAll(ATTRIBUTE)) {
    const name = rawName === "xlink:href" ? "href" : rawName;
    const value = decode(double ?? single ?? "");
    if (ATTRIBUTES.has(name) && !seen.has(name) && isSafeValue(name, value)) {
      seen.add(name);
      out += ` ${name}="${encode(value)}"`;
    }
  }
  return out;
}

export function sanitizeSvg(source: string): string | null {
  const text = source.replace(/^\uFEFF/, "").trim();
  if (ENTITY.test(text.replace(/<!--[\s\S]*?-->/g, "")) || text.includes("\0")) {
    return null;
  }
  const open: string[] = [];
  /** how deep inside of a forbidden element: its whole content goes with it */
  let skipped = 0;
  let started = false;
  let out = "";
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const token = TOKEN.exec(text)?.[0];
    if (token === undefined) {
      return null;
    }
    if (/^<[!?]/.test(token)) {
      continue;
    }
    if (!token.startsWith("<")) {
      if (open.length === 0 && token.trim() !== "") {
        return null;
      }
      out += skipped > 0 || open.length === 0 ? "" : encode(decode(token));
      continue;
    }
    const [, closing, name = "", attributes = "", selfClosing] = TAG.exec(token) ?? [];
    if (name === "") {
      return null;
    }
    if (closing) {
      if (open.pop() !== name) {
        return null;
      }
      if (skipped > 0) {
        skipped -= 1;
      } else {
        out += `</${name}>`;
      }
      continue;
    }
    if (open.length === 0) {
      if (name !== "svg" || started) {
        return null;
      }
      started = true;
    }
    const allowed = skipped === 0 && ELEMENTS.has(name);
    if (allowed) {
      const namespace = open.length === 0 && !/\sxmlns\s*=/.test(attributes) ? ` xmlns="${SVG_NAMESPACE}"` : "";
      out += `<${name}${namespace}${cleanAttributes(attributes)}${selfClosing ? "/" : ""}>`;
    }
    if (!selfClosing) {
      open.push(name);
      skipped += allowed ? 0 : 1;
    }
  }
  return started && open.length === 0 ? out : null;
}
