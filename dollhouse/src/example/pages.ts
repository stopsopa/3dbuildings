/*
 * HTML of the example app and of the guided tour. Plain pages mounting the public components exactly as a host would:
 * through the loader and the settings file. The bar around them is src/example/page.ts.
 */
import { DOLLHOUSE_VERSION } from "../version.ts";
import { directoryUrl, projectUrl } from "./navigation.ts";

export const STATIC_BASE = "/static/dollhouse";
export const API_BASE = "/api/dollhouse";
export const SETTINGS_URL = "/dollhouse.settings.json";

export type Tool = "editor" | "tuner" | "viewer";

/** addresses which components need to show links. They know nothing about the pages of their host */
const LINKS: Record<Tool | "projects", string> = {
  projects: ` project-url="${projectUrl("editor")}"`,
  editor: ` project-url="${projectUrl("editor")}" tuner-url="${projectUrl("tuner")}"`,
  tuner: ` project-url="${projectUrl("tuner")}"`,
  viewer: "",
};

export type PageFiles = { script: string; styles: string };

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escape = (text: string) => text.replace(/[&<>"']/g, (char) => ESCAPES[char] as string);

function page(files: PageFiles, title: string, kind: string, load: string, body: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escape(title)}</title>
    <link rel="icon" href="data:," />
    <link rel="stylesheet" href="/example/${files.styles}" />
    <script type="module" src="${STATIC_BASE}/dollhouse.js" data-load="${load}"></script>
    <script type="module" src="/example/${files.script}"></script>
  </head>
  <body data-page="${kind}">
${body}
  </body>
</html>
`;
}

export function projectsPage(files: PageFiles): string {
  return page(
    files,
    "Projects",
    "projects",
    "projects",
    `    <header class="bar gcp-css" data-testid="bar">
      <strong>dollhouse ${DOLLHOUSE_VERSION}</strong>
      <a href="/directory" data-testid="link-directory">Open a directory</a>
      <span class="grow"></span>
      <span id="restore"></span>
      <a href="/tour/01" data-testid="link-tour">Guided tour</a>
    </header>
    <main><dollhouse-projects id="tool"${LINKS.projects} settings="${SETTINGS_URL}"></dollhouse-projects></main>`,
  );
}

/** keys of the projects before and after the one which is open, in the order of the list */
export type Neighbours = { previous?: string | undefined; next?: string | undefined };

function bar(project: string | null, { previous, next }: Neighbours): string {
  const step = (name: string, key: string | undefined) => (key ? ` data-${name}="${escape(key)}"` : "");
  return `    <header class="bar gcp-css" data-testid="bar">
      <a href="/" data-testid="link-projects">All projects</a>
      <dollhouse-projects id="switcher" mode="switcher" settings="${SETTINGS_URL}"${
        project ? ` project-key="${escape(project)}"` : ""
      }></dollhouse-projects>
      <nav id="project-steps" aria-label="Projects"${step("previous", previous)}${step("next", next)}></nav>
      <nav id="tabs" aria-label="Tools"></nav>
      <span class="grow"></span>
      <output id="save-status" data-testid="save-status"></output>
      <a href="/tour/01" data-testid="link-tour">Guided tour</a>
    </header>`;
}

/** where the component stands: the viewer with a list of its events beside it */
function toolBody(tool: Tool, component: string): string {
  return tool === "viewer"
    ? `    <main class="viewer-page">
      <div class="frame" data-testid="viewer-frame">${component}</div>
      <section>
        <h2>Events</h2>
        <ol id="log" data-testid="event-log"></ol>
      </section>
    </main>`
    : `    <main>${component}</main>`;
}

export function toolPage(files: PageFiles, tool: Tool, project: string | null, neighbours: Neighbours = {}): string {
  const key = project ? ` project-key="${escape(project)}"` : "";
  const component = `<dollhouse-${tool} id="tool"${key}${LINKS[tool]} settings="${SETTINGS_URL}"></dollhouse-${tool}>`;
  const title = `${project ?? "Choose a project"} - ${tool}`;
  return page(files, title, tool, `projects ${tool}`, `${bar(project, neighbours)}\n${toolBody(tool, component)}`);
}

/** what to open, and with which tool. current: the one which is open now */
const directoryForm = (
  path: string,
  current: Tool,
) => `<form id="directory" class="directory" action="/directory/${current}">
        <div class="input-wrapper">
          <input type="text" id="directory-path" name="path" placeholder=" " required value="${escape(path)}" data-testid="directory-path" spellcheck="false" autocomplete="off" />
          <label for="directory-path">Directory of a house</label>
        </div>
        <button type="submit" data-testid="directory-open">Open</button>
      </form>`;

/** problem: what was wrong with the path which was given */
export function directoryPage(files: PageFiles, path = "", problem: string | null = null): string {
  return page(
    files,
    "Open a directory",
    "directory",
    "",
    `    <header class="bar gcp-css" data-testid="bar">
      <a href="/" data-testid="link-projects">All projects</a>
    </header>
    <main class="open-directory gcp-css">
      <h1>Open a directory</h1>
      <p>For a house which lives somewhere else than the projects, beside a page for example. It is changed where it is: every
      save goes into the files of this directory.</p>
      ${directoryForm(path, "tuner")}
      ${problem ? `<alert-box type="caution" alert="Cannot be opened" data-testid="directory-problem">${escape(problem)}</alert-box>` : ""}
      <p>A path from the root of the repository, like <code>example/example</code>, or a full one. There has to be a
      <code>dollhouse.json</code> in it.</p>
    </main>`,
  );
}

export function directoryToolPage(
  files: PageFiles,
  tool: Tool,
  house: { path: string; key: string; name: string },
): string {
  const settings = `/directory/settings.json?path=${encodeURIComponent(house.path)}`;
  const links = tool === "editor" ? ` tuner-url="${escape(directoryUrl("tuner", house.path))}"` : "";
  const component = `<dollhouse-${tool} id="tool" project-key="${escape(house.key)}"${links} settings="${escape(settings)}"></dollhouse-${tool}>`;
  return page(
    files,
    `${house.name} - ${tool}`,
    tool,
    tool,
    `    <header class="bar gcp-css" data-testid="bar">
      <a href="/" data-testid="link-projects">All projects</a>
      ${directoryForm(house.path, tool)}
      <nav id="tabs" aria-label="Tools"></nav>
      <span class="grow"></span>
      <output id="save-status" data-testid="save-status"></output>
    </header>
${toolBody(tool, component)}`,
  );
}

/**
 * code shown to the user: read-only ace editor. The component turns the escaped closing tag back.
 * data-main-ace: it starts as soon as its code arrives and wants an address, which is never loaded (see src/ui/ace.ts)
 */
function snippet(testId: string, lang: "html" | "text", code: string): string {
  return `<ace-editor lang="${lang}" readonly data-main-ace="bundled" data-testid="${testId}"><script type="ace">
${code.replaceAll("</script", "&lt;/script")}
</script></ace-editor>`;
}

type TourPage = {
  heading: string;
  note: string;
  /** data-try of an item is ticked by src/example/page.ts */
  tips: [id: string, text: string][];
  judge: string;
  limits: string;
  /** bundles to load, and markup of the example */
  load: string;
  example: string;
  /** house of the page, one of dollhouse/defaults. Edits are saved, "Reset example" brings the default back */
  project?: string;
};

const component = (tag: Tool, project: string, id = "tool") =>
  `<dollhouse-${tag} id="${id}" project-key="${project}"${LINKS[tag]} settings="${SETTINGS_URL}"></dollhouse-${tag}>`;

const VIEWER_PROJECT = "tour-02";
const EMBED = `<script type="module" src="${STATIC_BASE}/dollhouse.js" data-load="viewer"></script>
<dollhouse-viewer project-key="${VIEWER_PROJECT}" settings="${SETTINGS_URL}"></dollhouse-viewer>`;

/** pages exist as far as the product does, more come with every stage. Numbers are the ones of the plan */
/** what the server of a host has to do */
const INSTALL = `import { dollhouseMiddleware, dollhouseStatic, FsStorage } from "dollhouse/middleware";

const storage = new FsStorage("./houses", { iconsDir: "./icons" });

app.use("/static/dollhouse", dollhouseStatic());                                   // code, styles, models
app.use("/api/dollhouse", dollhouseMiddleware({ storage, readOnly: true }));       // for visitors
app.use("/admin/api/dollhouse", requireAdmin, dollhouseMiddleware({ storage }));   // for the editor and the tuner`;
const EMBED_TWO = `<script type="module" src="${STATIC_BASE}/dollhouse.js" data-load="viewer"></script>

<dollhouse-viewer project-key="example-cottage" settings="${SETTINGS_URL}"></dollhouse-viewer>
<dollhouse-viewer project-key="example-semi-detached" settings="${SETTINGS_URL}"></dollhouse-viewer>

<!-- a mistake: there is no such house -->
<dollhouse-viewer project-key="no-such-house" settings="${SETTINGS_URL}"></dollhouse-viewer>`;

/** filled by src/example/contents.ts */
const contents = (kind: "links" | "verdict") => `<div class="contents gcp-css" data-contents="${kind}"></div>`;

export const TOUR: Record<string, TourPage> = {
  "01": {
    heading: "Welcome",
    note: "This tour shows everything the component can do, one thing on each page, always on a real house. When you have seen it all and agree, its formats are frozen and more styles and elements can be made.",
    tips: [["open", "Open any page of the list, or press Next."]],
    judge:
      "On every page: is it clear, is it pleasant, is anything missing or too much? On the last page you can write it down.",
    limits:
      "What you change is saved, each page has a house of its own. Reset example brings it back. Ticks are forgotten when you leave a page.",
    load: "viewer",
    example: contents("links"),
  },
  "02": {
    heading: "Viewer basics",
    note: "What a visitor of a public page gets: a house which can be turned and zoomed.",
    tips: [
      ["turn", "Drag the house to turn it (or focus it and use the arrow keys)."],
      ["move", "Move it: drag with the right button, or with Shift or Cmd (Ctrl) held (fingers: two at once)."],
      ["zoom", "Zoom with the wheel, by pinching, or with + and -."],
      ["home", "Get back to the beginning with the Home key."],
      ["resize", "Drag the lower right corner of the frame: the house keeps fitting."],
    ],
    judge:
      "Does turning follow your hand, is the house always completely visible at the start, is anything jumping while the frame changes size?",
    limits: "No garden around it yet (stage 5), rooms are empty (stage 6).",
    load: "viewer",
    example: `<div class="frame" data-testid="viewer-frame">${component("viewer", VIEWER_PROJECT)}</div>
        <h2>The code which put it here</h2>
        ${snippet("embed-code", "html", EMBED)}`,
  },
  "03": {
    heading: "Embedding",
    note: "How a house gets onto your page: three lines on the server, one script and one tag in the page. Several houses may be on one page. The third one below is a mistake on purpose.",
    tips: [
      ["first", "Turn the first house."],
      ["second", "Turn the second one: each lives on its own."],
      ["broken", "Click the third box: it says what is wrong, and the others do not mind."],
    ],
    judge: "Would a programmer who sees only this page manage to do it? Does the mistake say enough?",
    limits: "Protecting the admin side (requireAdmin) is up to your server.",
    load: "viewer",
    example: `<div class="three">
          <div data-ticks="first">${component("viewer", "example-cottage")}</div>
          <div data-ticks="second">${component("viewer", "example-semi-detached", "tool-2")}</div>
          <div data-ticks="broken">${component("viewer", "no-such-house", "tool-3")}</div>
        </div>
        <h2>The page</h2>
        ${snippet("embed-two", "html", EMBED_TWO)}
        <h2>The server (express)</h2>
        ${snippet("embed-server", "text", INSTALL)}`,
  },
  "04": {
    heading: "Projects",
    note: "All houses of this installation. Each one has a name, which may change, and a key, which never does.",
    tips: [
      ["create", "Create a project: give it a name and watch the key being suggested."],
      ["export", "Export a house, then import the file under another key."],
      ["delete", "Delete what you created: two questions, and the key has to be typed."],
    ],
    judge: "Is it clear what name and key are for? Are the two questions before deleting enough, or too much?",
    limits: "Opening a project leaves the tour.",
    load: "projects",
    example: `<div class="fill"><dollhouse-projects id="tool"${LINKS.projects} settings="${SETTINGS_URL}"></dollhouse-projects></div>`,
  },
  "05": {
    heading: "Rooms and walls",
    note: "Rooms are drawn on the plan, walls come out of them by themselves. Where two rooms touch there is one wall, and both own it. The outline is the middle of the walls.",
    tips: [
      [
        "draw",
        "Draw a second room right beside the one which is there, with Rectangle (Shift+R): it clicks to the first.",
      ],
      [
        "move",
        "Drag the corner they share: both rooms follow and walls keep their angles. Hold Shift to move only the corner.",
      ],
      [
        "back",
        "Drag it away and, without letting go, bring it back: near its old place it clicks in. Hold Alt (Option) to place it freely.",
      ],
      ["undo", "Undo it, the whole drag is one step."],
      ["kinds", "Click a wall and make it low, click another one and leave it out."],
      ["floor", "Add a floor, draw a room on it: in the house the floors above are taken off, the one below is pale."],
      [
        "problem",
        "Hold Alt (Option) and draw a very narrow room, about 20 cm. Read the problem below the plan, then undo.",
      ],
    ],
    judge:
      "Does drawing feel natural, does snapping help or get in the way? Are the sizes shown the ones you need? Is the problem text understandable? Is it clear which part of the house you are changing?",
    limits: "Doors and windows are on the next page, stairs on the one after it.",
    load: "editor",
    example: `<div class="fill">${component("editor", "tour-05")}</div>`,
    project: "tour-05",
  },
  "06": {
    heading: "Doors and windows",
    note: "Doors, windows and plain passages are put into walls. They belong to a wall, so they move with it. A wall between two rooms has each opening once, seen from both.",
    tips: [
      ["door", "Take Door (D), move along a wall and click. Watch the distances to both corners."],
      ["window", "Put in a window (W), then drag it along the wall: the middle attracts."],
      ["joined", "Put a second window right beside the first: they click together and share one post."],
      ["passage", "Put a passage (Shift+D) into the wall between two rooms."],
      [
        "params",
        "Select the door and choose another Kind, for example Sliding door, then another Frame. Open it in the picture of the house.",
      ],
      ["open", "In the picture of the house click the door, then a window: they open. Click again to close them."],
      ["texture", "Click an outside wall and change its look to Second: brick."],
    ],
    judge:
      "Is placing quick enough? Do doors and windows look right, from outside and inside? Does the glass come alive when you turn the house?",
    limits: "Roof windows come in one kind. A wall which is too short for a garage door makes the door narrower.",
    load: "editor",
    example: `<div class="fill">${component("editor", "tour-06")}</div>`,
    project: "tour-06",
  },
  "07": {
    heading: "Levels and stairs",
    note: "Floors stand on each other, stairs join them and cut their own hole. In the viewer a house is opened from the top, floor by floor.",
    tips: [
      ["floor", "Add a floor and draw a room over the ones below: their walls attract."],
      ["stairs", "Choose Ground floor, take Stairs (B), turn them with T and click against a wall."],
      ["shape", "Change their shape to L or U and watch the hole in the floor above."],
      ["railing", "Put a railing (Shift+B) somewhere, ended with Enter."],
      ["peel", "Below, take the roof and floors off and put them back with the arrows (or PageUp / PageDown)."],
    ],
    judge:
      "Are stairs easy to place? Is it clear that the hole belongs to them? Is opening the house floor by floor what you expected?",
    limits: "Rooms are empty (stage 6). Stairs go only one floor up, no spiral ones.",
    load: "editor viewer",
    example: `<div class="fill most">${component("editor", "tour-07")}</div>
        <h2>The same as a visitor sees it, with an example house</h2>
        <div class="frame" data-testid="viewer-frame">${component("viewer", "example-family-house", "second")}</div>`,
    project: "tour-07",
  },
  "08": {
    heading: "Roofs",
    note: "Roofs have their own plan: choose Roof above the floors. Simple roofs are put together, where two of them overlap they meet by themselves. Walls and ceilings below follow.",
    tips: [
      ["cover", "Choose Roof on the left and press Roof over rooms (A)."],
      ["type", "Click a roof and make it a Hip. Turn its ridge with T."],
      ["chimney", "Put a chimney (C) on a ridge, and drag the roof: it goes with it."],
      ["smoke", "Click the chimney and switch on its smoke."],
      ["roof-window", "Put a roof window (Shift+W) into a slope."],
      ["glass", "Click one side of a roof and make it of glass."],
      ["pipe", "Drag a downpipe (white dot on a dark line) along its gutter, or add one with Downpipe (L)."],
      ["annex", "Choose Ground floor and draw a porch (Shift+P) or a conservatory (Shift+C) along a wall."],
      ["plane", "Delete a roof and draw a slope by hand (Shift+O): the lower edge first."],
    ],
    judge:
      "Is a whole roof quick enough to make? Is it clear how to change one part of it? Do shadows help? Does the house look right from all sides?",
    limits:
      "Outlines at odd angles get a flat roof or slopes by hand. No dormers as such (a small gable on a roof makes one), no gutters, no own door in a conservatory.",
    load: "editor",
    example: `<div class="fill">${component("editor", "tour-08")}</div>`,
    project: "tour-08",
  },
  "09": {
    heading: "Garden",
    note: "What is around the house has its own plan: choose Garden below the floors. The house on the right half is the one next door.",
    tips: [
      ["ground", "Choose Garden on the left, take Ground (G) and draw a lawn around the house."],
      [
        "path",
        "Draw a path or a drive on the lawn: it cuts the lawn. Its shape and what it is made of are chosen on the left.",
      ],
      [
        "fence",
        "Draw a fence (F) from point to point, end it with Enter. Lines stick to horizontal and vertical, hold Shift for any direction.",
      ],
      [
        "street",
        "Take Street from the list of things, click along the front of the plot and press Enter: both ends fade away. Drag the corners of its driveway on the plan, with Shift only one of them.",
      ],
      ["tree", "Click Tree in the list of things and put a few down."],
      [
        "kinds",
        "Select the fence and choose another Kind, for example Hedge. Then put down a Shed and click its door in the picture of the house.",
      ],
      ["carry", "In the picture of the house take the tree with the mouse and put it somewhere else."],
      ["paint", "Put down a car, turn it with T and give it another paint."],
      [
        "lean",
        "Take a bicycle from the list and put it beside a wall: it leans against it. A basketball hoop is mounted on the wall.",
      ],
      [
        "poke",
        "Put down a swing and click its seat in the picture of the house: it swings for a while. In the viewer there is more to play with: balls, hose, bicycle, trees, doors of cars, bins (click the lid, push them from any side until they fall, or grab and toss them).",
      ],
      ["hose", "Take Garden hose, click a wall, then lead it over the lawn and press Enter."],
      [
        "bird",
        "Choose Birds below Garden and press Add a bird, then Play. Drag the dots of its path, in the picture of the house too, and let it walk along the roof before it flies away. Below Birds are Pipes: press Lead a pipe and click over the walls.",
      ],
      ["neighbour", "Choose Ground floor, click House next door and mark it as the neighbour's. Do the same upstairs."],
    ],
    judge:
      "Is it quick to make a garden? Does the neighbour stay in the background as you want it? Do the tree and the car fit to the house? What is missing to show your plot?",
    limits: "No gates in fences (leave a gap). Ground is flat.",
    load: "editor",
    example: `<div class="fill">${component("editor", "tour-09")}</div>`,
    project: "tour-09",
  },
  "10": {
    heading: "Interior",
    note: "The list on the left has furniture, people and cats. Everything clicks to walls and stays inside of its room. Colours are soft pastels, any other can be chosen.",
    tips: [
      ["sofa", "Click Sofa in the list and move it to a wall: it turns its back to it. Click to put it down."],
      [
        "finish",
        "Click the living room and give its walls another colour or a wallpaper. Click one wall to change only that one.",
      ],
      ["floors", "Click a room: its floor is the first list on the right. Choose one of the 19."],
      ["floor-each", "Click another room and give it a different floor, turned or in two colours."],
      ["picture", "Hang a picture on a wall, slide it along, upload one of yours."],
      ["kitchen", "Click the kitchen and make it longer: units are added by themselves."],
      ["fire", "Put a fireplace to a wall and press Chimney above it."],
      ["cat", "Put a second cat somewhere. Lift it onto the sofa with Above the floor."],
      ["person", "Put a person beside the door: is the house as big as you thought?"],
    ],
    judge:
      "Is it quick to furnish a room? Does everything land where you want it? Do the soft colours please you? Which pieces do you miss most?",
    limits:
      "One of each kind for now: more pieces are made after the counting gate. No curtains, lamps or plants, nothing stops two pieces from standing in each other.",
    load: "editor",
    example: `<div class="fill">${component("editor", "tour-10")}</div>`,
    project: "tour-10",
  },
  "11": {
    heading: "Icons and events",
    note: "An icon is a button on the house. It can be anywhere: on a thing, on a wall, in the air. Above is the editor, below is a page of a visitor with the same house: after every save it loads the house again.",
    tips: [
      [
        "click",
        "In the lower house click an icon: the page is told its event, it is written in the list on the right.",
      ],
      ["behind", "Turn the lower house: an icon which gets behind it disappears, and comes back."],
      ["inside", "Take the roof off with the small arrows: icons of the rooms are there."],
      [
        "icon",
        "In the editor press the Icon button (I) and click anywhere in the picture of the house or on the plan.",
      ],
      [
        "look",
        "Choose its picture, or press Add an icon: paste an SVG or choose a file, and name it. It joins the set of all projects. Then its colour.",
      ],
      ["event", "Change the event of your icon to hello.world and press Enter, then click the icon below."],
      [
        "carry",
        "Drag any icon wherever you like, on the plan or in the house. Near a wall it clicks to it, with Alt it does not.",
      ],
      [
        "camera",
        "Tick Camera: a small camera with a beam appears. Drag the beam in the house, or the dot at its end on the plan, to where it should look. With the dot it also gets longer or shorter.",
      ],
      ["list", "Click an empty place on the plan: all events are in the panel on the right, under Whole house."],
    ],
    judge:
      "Is it easy to hit an icon, also with a finger? Do they disappear when you expect it? Would you find the event you have to listen to?",
    limits: "Icons have no animation and open nothing by themselves: what happens after a click is up to the page.",
    load: "editor,viewer",
    example: `<div class="fill two visited">${component("editor", "tour-11")}<div class="beside">${component(
      "viewer",
      "tour-11",
      "visitor",
    )}<div class="said"><strong>What the page was told</strong><ol id="log" data-testid="event-log"></ol></div></div></div>`,
    project: "tour-11",
  },
  "12": {
    heading: "Saving and history",
    note: "Every change is saved by itself about a second later, nothing is kept in the browser. Below are two editors of the same house, as if two people had it open.",
    tips: [
      ["saved", "Change something on the left and watch the status: Saving, then Saved."],
      [
        "noticed",
        "Click into the right editor after a while: it notices the change and offers to reload (within 30 s).",
      ],
      ["conflict", "Without reloading, change something on the right: you are asked which version stays."],
      ["restored", "Open History, keep a version under a name, restore an older one."],
    ],
    judge: "Do you always know whether your work is saved? Is the question about two versions clear?",
    limits: "There is no working together at the same time, only no silent overwriting.",
    load: "editor",
    example: `<div class="fill two">${component("editor", "tour-12")}${component("editor", "tour-12", "second")}</div>`,
    project: "tour-12",
  },
  "13": {
    heading: "Tuner: view and limits",
    note: "The tuner decides how the house is presented. What you see in it is exactly what a visitor gets.",
    tips: [
      ["start", "Turn, move and zoom the house with the mouse: where you leave it is where a visitor starts."],
      ["takeback", "Press Take the last move back."],
      ["back", "In Limits turn it away, there nothing is remembered, and press Go to start view (Home)."],
      ["limits", "In Limits set the closest zoom, then try to come nearer."],
      [
        "inherited",
        "Press Back to the usual start view. In other tabs every changed value has a small arrow which does the same.",
      ],
    ],
    judge: "Is it clear what belongs to the house and what to its presentation? Are the numbers understandable?",
    limits: "There is no undo here: History has the earlier versions.",
    load: "tuner",
    example: `<div class="fill">${component("tuner", "tour-13")}</div>`,
    project: "tour-13",
  },
  "14": {
    heading: "Tuner: motion",
    note: "A house can turn by itself when nobody touches it. It starts from where it was left, gets slowly faster and keeps turning.",
    tips: [
      ["on", "In Motion switch on House turns by itself, then take your hand off and wait."],
      ["delay", "Change how long it waits."],
      ["way", "Let it turn the other way."],
      ["speed", "Pull the bar with the speed."],
      ["stop", "Turn the house with the mouse: it stops, waits, and goes on from there."],
    ],
    judge: "Is it calm enough for a page with text beside it? Does it start softly?",
    limits: "The camera only goes round.",
    load: "tuner",
    example: `<div class="fill">${component("tuner", "tour-14")}</div>`,
    project: "tour-14",
  },
  "15": {
    heading: "Tuner: light and glass",
    note: "There is one sun. Put it anywhere on the round map: the edge is the horizon, the middle is straight above the house.",
    tips: [
      ["sun", "In Light drag the sun on the round map. Near the edge its light gets warm."],
      [
        "relative",
        "Fix it to the picture and turn the house: light always comes from the same side. Then fix it to the house.",
      ],
      [
        "day",
        "Let the sun go round by itself: direction, waiting and speed are set as for the house. Take your hand off and watch the shadows.",
      ],
      ["bright", "Pull the bars with the brightness."],
      ["color", "Give the light a colour of its own."],
      ["glass", "Further down make windows mirror more or less, and change their colour."],
    ],
    judge: "Is it clear what the two ways of fixing the sun do? Can you make the light you want?",
    limits: "No night, no lamps, no clouds.",
    load: "tuner",
    example: `<div class="fill">${component("tuner", "tour-15")}</div>`,
    project: "tour-15",
  },
  "16": {
    heading: "Any screen",
    note: "Above the house choose a screen: the house gets exactly so many pixels, as on that device. Narrow screens can have other values.",
    tips: [
      ["phone", "Press Phone: the whole house is still there."],
      ["rotate", "Turn the screen with the button beside the sizes."],
      ["desktop", "Press Desktop: it is bigger than the room here, so it is shown smaller."],
      ["narrow", "In Screens add settings for screens up to 600 pixels."],
      [
        "other",
        "Now change something, the start direction for example. Then go back to all screens: there it is as before.",
      ],
    ],
    judge:
      "Do you always know whether you change all screens or only narrow ones? Does the house look right on a phone?",
    limits: "Only the size of a device is tried, not how fast it is. That is measured on real phones at the end.",
    load: "tuner",
    example: `<div class="fill">${component("tuner", "tour-16")}</div>`,
    project: "tour-16",
  },
  "17": {
    heading: "Styles",
    note: "A style changes everything outside: materials, shapes, light and what is behind the house. The plan and the rooms stay. There are eleven, from a plain one and an English cottage to toy blocks and a blueprint.",
    tips: [
      ["style", "In Style click Toy blocks: windows, fence, trees, corners and the roof get other shapes."],
      [
        "cottage",
        "Click English cottage: beams, leaded windows, roses at the door, flower beds which stop at paths. Then Modern minimalist.",
      ],
      [
        "drawing",
        "Under How it is drawn try facets, the white model and the line drawing. They work with every style.",
      ],
      ["behind", "In Light change what is behind the house: the page, the sky, your own colour or as the style."],
      ["sun", "Put the sun somewhere else and change the style again: what you have set stays."],
    ],
    judge:
      "Is it still the same house? Does everything outside belong to the style, and do the rooms fit to all of them? Which of the drawings would you use?",
    limits:
      "The walls around a balcony are inside walls, so they stay plain. The editor shows materials of the plain style and the usual shapes.",
    load: "tuner",
    example: `<div class="fill">${component("tuner", "tour-17")}</div>`,
    project: "tour-17",
  },
  "18": {
    heading: "Catalogue",
    note: "One house in which every element there is stands at least once: every door, window, roof, fence, vehicle, toy and piece of furniture. Everything comes in all its kinds.",
    tips: [
      ["plans", "Go through the plans on the left: floors, Roof, Garden."],
      ["change", "Click anything and change something in its form on the right."],
    ],
    judge:
      "Shape, size and colours of each element: would you put it into a real house? Are its settings the ones you need, and is none of them superfluous?",
    limits: "The house is a collection, not a home.",
    load: "editor",
    example: `<div class="fill">${component("editor", "tour-18")}</div>`,
    project: "tour-18",
  },
  "19": {
    heading: "Performance",
    note: "The viewer finds out by itself how much a device can draw. A weak one gets a less sharp picture, and of a very big house fewer small things, never a stuttering one. Here you can pretend to have a weak or a strong one.",
    tips: [
      ["weak", "Choose Weak phone and turn the house: edges and shadows are less sharp, glass is simpler."],
      ["strong", "Choose Strong computer and compare."],
      ["auto", "Go back to By itself, turn the house for a few seconds and watch what it decides."],
    ],
    judge: "Is the house still good on a weak phone?",
    limits:
      "This only pretends: how fast a real phone is will be measured on real phones at the end. Even the crowded house of page 18 fits a weak phone, so nothing is left out here.",
    load: "viewer",
    example: `<div class="measured">${component("viewer", "tour-18")}<div id="performance" class="said gcp-css"></div></div>`,
    project: "tour-18",
  },
  "20": {
    heading: "Publish",
    note: "What a visitor of your page has to load until the house is there. Everything except the house itself is kept by the browser, so the next house of your site costs much less.",
    tips: [
      ["count", "Read the numbers on the right."],
      ["another", "Press Show another house: only what is new is loaded."],
    ],
    judge: "Is that little enough for your page? The numbers are without compression, which your server adds.",
    limits:
      "Packing everything into two or three files is planned but not built. These numbers say whether it is worth it.",
    load: "viewer",
    example: `<div class="measured">${component("viewer", "example-family-house")}<div id="loaded" class="said gcp-css"></div></div>`,
  },
  "21": {
    heading: "Summary",
    note: "All pages once more. Say for each whether it is fine. When everything is, the formats are frozen: houses saved from then on can always be opened.",
    tips: [
      ["verdict", "Mark pages as fine, or write what should be different."],
      ["copy", "Press Copy my answer and send it in the chat."],
    ],
    judge: "Is there anything you expected and have not seen on any page?",
    limits: "Nothing of this is saved. Open pages from here in new tabs, so that your marks stay.",
    load: "viewer",
    example: contents("verdict"),
  },
};

/** number and name of every page, for the lists on the first and on the last one */
export const tourPages = (): { id: string; heading: string }[] =>
  Object.entries(TOUR)
    .map(([id, { heading }]) => ({ id, heading }))
    .sort((a, b) => (a.id < b.id ? -1 : 1));

export function tourPage(files: PageFiles, id: string): string | null {
  const tour = TOUR[id];
  if (!tour) {
    return null;
  }
  const order = Object.keys(TOUR).sort();
  const neighbour = (step: number) => order[order.indexOf(id) + step];
  const attribute = (name: string, value: string | undefined) => (value ? ` ${name}="${escape(value)}"` : "");
  const alert = (type: string, label: string, content: string) =>
    `<alert-box type="${type}" alert="${label}">${content}</alert-box>`;
  const tips = tour.tips.map(([name, text]) => `<li data-try="${name}" data-testid="try-${name}">${escape(text)}</li>`);
  return page(
    files,
    `Tour ${id} - ${tour.heading}`,
    "tour",
    tour.load,
    `    <header class="bar gcp-css" data-testid="bar">
      <strong data-testid="tour-id">tour-${id}</strong>
      <span>page ${Number(id)} of 21 - ${escape(tour.heading)}</span>
      <span class="grow"></span>
      <nav id="tour-nav"${attribute("data-previous", neighbour(-1))}${attribute("data-next", neighbour(1))}${attribute(
        "data-project",
        tour.project,
      )}></nav>
      <a href="/" data-testid="link-projects">All projects</a>
    </header>
    <main class="tour">
      <aside>
        ${alert("note", "What this is", escape(tour.note))}
        ${alert("tip", "Try this", `<ol>${tips.join("")}</ol>`)}
        ${alert("important", "Judge", escape(tour.judge))}
        ${alert("warning", "Not there yet", escape(tour.limits))}
      </aside>
      <section class="example">
        ${tour.example}
      </section>
    </main>
    <script type="application/json" id="tour-pages">${JSON.stringify(tourPages()).replaceAll("<", "\\u003c")}</script>`,
  );
}
