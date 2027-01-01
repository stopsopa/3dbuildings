/*
 * Numbers changed by dragging (data-gcp-number of gcp-css). The vendored module binds to the document when it is
 * imported, and every bundle carries its own copy of it: two of them would move the value twice. So it is imported once
 * per document, by whichever component comes first.
 */
const LOADED = Symbol.for("dollhouse.numbers");

export function enableNumberDragging(): void {
  const owner = document as Document & { [LOADED]?: true };
  if (owner[LOADED]) {
    return;
  }
  owner[LOADED] = true;
  void import("../../vendor/gcp-css/gcp-css-number.js");
}
