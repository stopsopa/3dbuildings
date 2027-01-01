/*
 * Loads ace and registers <ace-editor>: for the raw design in the editor and for every code snippet shown on a page.
 * Everything is bundled from vendor/ as chunks of their own, nothing comes from a CDN. The background worker is off.
 * A new language = its mode file in vendor/ace and a line here.
 */
type WindowWithAce = Window & {
  ace: {
    config: { setDefaultValue(path: string, name: string, value: unknown): void };
    require(module: "ace/lib/dom"): { useStrictCSP(strict: boolean): void };
  };
};

export async function loadAce(): Promise<void> {
  // ace first: modes and theme register themselves in it
  await import("../../vendor/ace/ace.js");
  await Promise.all([
    import("../../vendor/ace/mode-json.js"),
    import("../../vendor/ace/mode-html.js"),
    import("../../vendor/ace/theme-idle_fingers.js"),
    import("../../vendor/ace/ext-searchbox.js"),
  ]);
  const { ace } = window as unknown as WindowWithAce;
  ace.config.setDefaultValue("session", "useWorker", false);
  // ace keeps its styles back until the first editor is made, the component copies them into its shadow root before that
  ace.require("ace/lib/dom").useStrictCSP(false);
  const { setDataMainAce } = await import("../../vendor/ace/ace-web-component.js");
  // required by the component but never loaded: ace is on the page already
  setDataMainAce("bundled");
}
