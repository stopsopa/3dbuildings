/*
 * Parts of tour pages which are neither text nor a component: the list of all pages, with a verdict for each on the last
 * one, what the viewer decided about the device, and what a visitor had to load.
 */
import type { Ui } from "../ui/controls.ts";
import { h } from "../ui/dom.ts";

type Page = { id: string; heading: string };
type Tick = (name: string) => void;
type Quality = {
  tier: "low" | "medium" | "high";
  reason: string;
  frameMs: number | null;
  detail: { hidden: number; simplified: number };
};
type Viewer = HTMLElement & {
  ready: Promise<void>;
  getQuality(): Quality;
  setConfig(config: object): void;
};

const pagesOf = (): Page[] => JSON.parse(document.querySelector("#tour-pages")?.textContent ?? "[]") as Page[];

export function listPages(root: HTMLElement, tick: Tick): void {
  root.append(
    h(
      "ol",
      { class: "pages" },
      ...pagesOf().map(({ id, heading }) =>
        h("li", { value: Number(id) }, h("a", { href: `/tour/${id}`, "data-testid": `page:${id}` }, heading)),
      ),
    ),
  );
  root.addEventListener("click", () => tick("open"));
}

/** text for the chat: what is fine in one line, everything else with what was written */
export function answerOf(verdicts: readonly (Page & { fine: boolean | null; note: string })[]): string {
  const named = (wanted: true | null) => verdicts.filter(({ fine, note }) => fine === wanted && (fine || !note));
  const ids = (list: readonly Page[]) => list.map(({ id }) => `tour-${id}`).join(", ") || "none";
  const wrong = verdicts.filter(({ fine, note }) => fine === false || (fine === null && note));
  return [
    `Fine: ${ids(named(true))}`,
    "To change:",
    ...(wrong.length > 0
      ? wrong.map(({ id, heading, note }) => `- tour-${id} (${heading}): ${note || "not described"}`)
      : ["- nothing"]),
    // a remark on a page which is fine is still a remark
    ...verdicts.flatMap(({ id, fine, note }) => (fine && note ? [`- tour-${id}, a remark: ${note}`] : [])),
    `Not looked at: ${ids(named(null))}`,
  ].join("\n");
}

export function askVerdicts(root: HTMLElement, ui: Ui, tick: Tick): void {
  const own = pagesOf().filter(({ id }) => id !== "01" && id !== "21");
  const rows = own.map((page) => {
    let fine: boolean | null = null;
    const note = h("input", {
      type: "text",
      placeholder: "What should be different?",
      "aria-label": `Note about ${page.heading}`,
      "data-testid": `verdict-note:${page.id}`,
    });
    const choice = (value: boolean, label: string) => {
      const input = h("input", {
        type: "radio",
        name: `verdict-${page.id}`,
        "data-testid": `verdict-${value ? "fine" : "change"}:${page.id}`,
      });
      input.addEventListener("change", () => {
        fine = value;
        tick("verdict");
      });
      return h("label", {}, input, ` ${label}`);
    };
    note.addEventListener("input", () => tick("verdict"));
    const element = h(
      "tr",
      {},
      h("td", {}, page.id),
      h("td", {}, h("a", { href: `/tour/${page.id}`, target: "_blank" }, page.heading)),
      h("td", {}, choice(true, "Fine")),
      h("td", {}, choice(false, "Change")),
      h("td", {}, note),
    );
    return { element, read: () => ({ ...page, fine, note: note.value.trim() }) };
  });
  const text = h("textarea", { rows: 6, readonly: true, "data-testid": "verdict-text", "aria-label": "My answer" });
  text.hidden = true;
  const copy = ui.button({
    testId: "verdict-copy",
    label: "Copy my answer",
    onClick: async () => {
      text.value = answerOf(rows.map(({ read }) => read()));
      text.hidden = false;
      tick("copy");
      try {
        await navigator.clipboard.writeText(text.value);
        ui.toast("Copied", "success");
      } catch {
        // not allowed by the browser: it is selected, the keyboard does the rest
        text.select();
      }
    },
  });
  root.append(h("table", { class: "verdicts" }, ...rows.map(({ element }) => element)), copy, text);
}

const TIERS = { low: "less sharp, simpler shadows and glass", medium: "sharp", high: "everything" } as const;

export function showQuality(root: HTMLElement, ui: Ui, viewer: Viewer, tick: Tick): void {
  const facts = h("dl", { "data-testid": "quality-facts" });
  const show = () => {
    const { tier, reason, frameMs, detail } = viewer.getQuality();
    const rows = [
      ["Picture", TIERS[tier]],
      ["Why", reason],
      ["One picture takes", frameMs === null ? "not measured yet" : `${Math.round(frameMs)} ms`],
      ["Things left out", String(detail.hidden)],
      ["Things made simpler", String(detail.simplified)],
    ];
    facts.replaceChildren(...rows.flatMap(([name, value]) => [h("dt", {}, name), h("dd", {}, value)]));
  };
  const NAMES = { auto: "auto", low: "weak", high: "strong" } as const;
  const devices = ui.radios(
    "quality-device",
    "Pretend this is a",
    [
      { value: "auto", label: "By itself" },
      { value: "low", label: "Weak phone" },
      { value: "high", label: "Strong computer" },
    ],
    (tier) => {
      viewer.setConfig({ quality: { tier } });
      tick(NAMES[tier as keyof typeof NAMES]);
      show();
    },
  );
  devices.set("auto");
  root.append(devices.element, facts);
  viewer.addEventListener("dollhouse:quality", show);
  viewer.addEventListener("pointerup", show);
  void viewer.ready.then(show);
}

/** files a visitor got, by what they are for */
const KINDS: [name: string, is: RegExp][] = [
  ["Code of the viewer", /\/static\/.*\.(?:js|css)$/],
  ["Materials of the style", /\/static\/.*\/themes\/.*\.webp$/],
  ["Models", /\.glb$/],
  ["Lists of files", /\/static\/.*\.json$/],
  ["The house itself", /\/api\//],
];

export function showLoaded(root: HTMLElement, ui: Ui, viewer: Viewer, others: readonly string[], tick: Tick): void {
  const list = h("div", { "data-testid": "loaded" });
  /** whatever was loaded for a house before is kept by the browser. Also right when the tour has loaded it on an earlier page */
  const known = new Set<string>();
  let turn = 0;
  const count = (title: string) => {
    const all = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
    const fresh = [...new Map(all.map((entry) => [entry.name, entry])).values()].filter(({ name }) => !known.has(name));
    fresh.forEach(({ name }) => known.add(name));
    const rows = KINDS.map(([name, is]) => {
      const own = fresh.filter(({ name: url }) => is.test(new URL(url).pathname));
      return { name, files: own.length, kb: own.reduce((sum, { encodedBodySize }) => sum + encodedBodySize, 0) / 1024 };
    });
    const line = (name: string, files: number, kb: number, tag: "td" | "th" = "td") =>
      h(
        "tr",
        {},
        h(tag, {}, name),
        h(tag, {}, `${files} ${files === 1 ? "file" : "files"}`),
        h(tag, {}, `${Math.round(kb)} kB`),
      );
    const sum = (key: "files" | "kb") => rows.reduce((total, row) => total + row[key], 0);
    list.prepend(
      h("h2", {}, title),
      h(
        "table",
        {},
        ...rows.filter(({ files }) => files > 0).map(({ name, files, kb }) => line(name, files, kb)),
        line("Together", sum("files"), sum("kb"), "th"),
      ),
    );
    tick(turn === 0 ? "count" : "another");
  };
  /** materials and models arrive after the house is seen */
  const whenQuiet = (title: string) => {
    let before = -1;
    const look = () => {
      const now = performance.getEntriesByType("resource").length;
      if (now === before) {
        count(title);
      } else {
        before = now;
        setTimeout(look, 1200);
      }
    };
    look();
  };
  performance.setResourceTimingBufferSize(2000);
  const another = ui.button({
    testId: "loaded-another",
    label: "Show another house",
    onClick: () => {
      const key = others[turn % others.length] as string;
      turn += 1;
      viewer.setAttribute("project-key", key);
      void viewer.ready.then(() => whenQuiet(`Then: ${key}`));
    },
  });
  root.append(another, list);
  void viewer.ready.then(() => whenQuiet("First house"));
}
