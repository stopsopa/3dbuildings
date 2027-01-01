/* only what is used here, whole API: skill vanilla-tabs */
export const vanillaTabs: {
  /** clicks and keyboard, one listener for the whole document. Returns what stops it */
  bind(): () => void;
  active(options?: { root?: ParentNode }): string[];
};
