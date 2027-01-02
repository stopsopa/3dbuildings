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

  & > .dh-icons {
    position: absolute;
    inset: 0;
    overflow: hidden;
    /* between icons the house is turned */
    pointer-events: none;
  }

  .dh-icon {
    position: absolute;
    left: calc(var(--dh-icon-size) / -2);
    top: calc(var(--dh-icon-size) / -2);
    width: var(--dh-icon-size);
    height: var(--dh-icon-size);
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    cursor: pointer;
    pointer-events: auto;
    transition: opacity 150ms, visibility 150ms;
    z-index: 1;

    &[data-state="dim"] { opacity: 0.35; z-index: 0; }
    &[data-state="crowded"] { opacity: 0.55; z-index: 0; }
    &[data-state="hidden"], &[data-state="grouped"] { opacity: 0; visibility: hidden; }
    &[data-state="crowded"] .dh-icon-badge { transform: scale(0.6); }
    &[data-state="marked"] { z-index: 2; }
    &[data-state="marked"] .dh-icon-badge { outline: 3px solid #1a73e8; outline-offset: 2px; }
    &:hover, &:focus-visible { opacity: 1; z-index: 3; outline: none; }
    &:hover .dh-icon-label, &:focus-visible .dh-icon-label { display: block; }
    &:focus-visible .dh-icon-badge { outline: 3px solid #fff; box-shadow: 0 0 0 6px var(--dollhouse-accent, #1a73e8); }
  }

  .dh-icon-badge {
    display: grid;
    place-items: center;
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    border: 2px solid #fff;
    border-radius: 50%;
    background: var(--dh-icon-color, var(--dollhouse-accent, #1a73e8));
    box-shadow: 0 1px 5px rgb(0 0 0 / 0.4);
    color: #fff;
    font-weight: 600;
    transition: transform 150ms;

    &.dh-own { border-color: var(--dh-icon-color, var(--dollhouse-accent, #1a73e8)); background: #fff; overflow: hidden; }
    .dh-icon-shape { width: 62%; height: 62%; background: #fff; mask: center / contain no-repeat; }
    img { display: block; width: 62%; height: 62%; object-fit: contain; }
  }

  .dh-icon-label {
    display: none;
    position: absolute;
    left: 50%;
    top: calc(100% + 6px);
    width: max-content;
    max-width: 220px;
    padding: 3px 8px;
    transform: translateX(-50%);
    border-radius: 4px;
    background: #3c4043;
    color: #fff;
    font-size: 12px;
    pointer-events: none;
  }

  & > .dh-icon-menu {
    position-area: bottom;
    position-try-fallbacks: flip-block;
    margin: 6px;
    padding: 4px;
    border: 1px solid #dadce0;
    border-radius: 8px;
    background: #fff;
    box-shadow: 0 2px 8px rgb(0 0 0 / 0.25);

    &:popover-open { display: grid; }

    button {
      padding: 8px 12px;
      border: 0;
      border-radius: 4px;
      background: none;
      color: #202124;
      font: inherit;
      text-align: left;
      cursor: pointer;

      &:hover, &:focus-visible { background: #e8f0fe; outline: none; }
    }
  }

  /* the editor takes them by itself, with the tools it has */
  &.dh-worked-on .dh-icon { pointer-events: none; }

  @media (prefers-reduced-motion: reduce) {
    .dh-icon, .dh-icon-badge { transition: none; }
  }

  & > .dh-peel {
    position: absolute;
    right: 12px;
    bottom: 12px;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 4px;
    padding: 6px;
    max-width: 180px;
    border-radius: 8px;
    background: rgb(255 255 255 / 0.85);
    box-shadow: 0 1px 4px rgb(0 0 0 / 0.2);

    &[hidden] { display: none; }

    /* all names in one place, the longest one makes the width */
    .dh-peel-names {
      display: grid;
      min-width: 40px;
      padding: 0 6px;
      text-align: center;

      & > * { grid-area: 1 / 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      & > span { visibility: hidden; }
    }

    button {
      height: 32px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: #3c4043;
      font: inherit;
      cursor: pointer;

      &:hover:enabled { background: #e8f0fe; }
      &:disabled { opacity: 0.3; cursor: default; }
      &:focus-visible { outline: 2px solid var(--dollhouse-accent, #1a73e8); }
    }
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
