/*
 * CSS of the viewer, kept in the script so a public page needs no extra request. Added to <head> once per document.
 * Rules are nested under .dh-viewer: the class is set by createDollhouseViewer() on <dollhouse-viewer> and plain divs alike.
 */
const CSS = `
.dh-viewer {
  display: block;
  position: relative;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  overflow: hidden;
  font: 14px/1.4 system-ui, sans-serif;
  color: #202124;

  & > .dh-canvas {
    display: block;
    width: 100%;
    height: 100%;
    /* vertical swipe scrolls the page, everything else belongs to the viewer */
    touch-action: pan-y;
    cursor: grab;

    &:active { cursor: grabbing; }
    &:focus-visible { outline: 3px solid var(--dollhouse-accent, #1a73e8); outline-offset: -3px; }
  }

  & > .dh-poster {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    pointer-events: none;
  }

  & > .dh-error {
    position: absolute;
    inset: auto 0 0 0;
    margin: 0;
    padding: 12px 16px;
    white-space: pre-wrap;
    background: #fce8e6;
    color: #a50e0e;
    font: 13px/1.5 ui-monospace, monospace;
  }
}
`;

export function injectViewerStyles(): void {
  if (document.head.querySelector("style[data-dollhouse-viewer]")) {
    return;
  }
  const style = document.createElement("style");
  style.setAttribute("data-dollhouse-viewer", "");
  style.textContent = CSS;
  document.head.append(style);
}
