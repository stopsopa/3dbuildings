/*
 * dollhouse.js: the only public file with a stable name besides manifests. Never cached for long, so an upgrade reaches
 * visitors at once: it reads manifest.json and loads the current bundles.
 *
 *   <script type="module" src="/static/dollhouse/dollhouse.js" data-load="viewer"></script>
 *   data-load="editor tuner projects"     several at once
 */
type FileMap = { files: Record<string, string> };

const own = Array.from(document.querySelectorAll<HTMLScriptElement>("script[data-load]")).filter(
  ({ src }) => src === import.meta.url,
);
const wanted = new Set(own.flatMap((script) => (script.dataset["load"] ?? "").split(/[\s,]+/).filter(Boolean)));
const response = await fetch(new URL("manifest.json", import.meta.url));
const { files } = (await response.json()) as FileMap;

for (const name of wanted) {
  const script = files[`${name}.js`];
  const styles = files[`${name}.css`];
  if (!script) {
    throw new Error(`dollhouse.js: unknown name in data-load: "${name}"`);
  }
  if (styles) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL(styles, import.meta.url).href;
    document.head.append(link);
  }
  await import(new URL(script, import.meta.url).href);
}
