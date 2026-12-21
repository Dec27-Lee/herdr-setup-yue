// Self-check for pure.js. Run from the mod folder:
//   node tests/pure.test.mjs
import {
  containRect, decodeBase64, defaultFileMode, fuzzyScore, hashBytes, imageCacheName, imageHeaderSize,
  imageKind, inRect, isImage, isMarkdown, isRaster, isSvg, langFor, lineOffset, resolveLinkPath, svgSize,
  toNative, toPosix,
} from "../pure.js";

let count = 0;

function ok(condition, label) {
  count += 1;
  if (!condition) {
    console.error(`FAIL ${count}: ${label}`);
    process.exit(1);
  }
}

function eq(actual, expected, label) {
  count += 1;
  if (actual !== expected) {
    console.error(`FAIL ${count}: ${label}`);
    console.error(`  expected: ${JSON.stringify(expected)}`);
    console.error(`  actual:   ${JSON.stringify(actual)}`);
    process.exit(1);
  }
}

// langFor: known extensions map, unknown ones pass through, none is txt.
eq(langFor("src/a.ts"), "js", "langFor maps ts to js");
eq(langFor("src/App.tsx"), "js", "langFor maps tsx to js");
eq(langFor("a.toml"), "yaml", "langFor maps toml to yaml");
eq(langFor("a.jsonc"), "json", "langFor maps jsonc to json");
eq(langFor("App.vue"), "html", "langFor maps vue to html");
eq(langFor("a.mdx"), "markdown", "langFor maps mdx to markdown");
eq(langFor("a.scss"), "css", "langFor maps scss to css");
eq(langFor("a.psm1"), "ps1", "langFor maps psm1 to ps1");
eq(langFor("a.zsh"), "bash", "langFor maps zsh to bash");
eq(langFor("a.ini"), "properties", "langFor maps ini to properties");
eq(langFor("a.kt"), "js", "langFor falls back kt to js");
eq(langFor("Makefile"), "makefile", "langFor maps Makefile by name");
eq(langFor(".env"), "properties", "langFor maps .env to properties");
eq(langFor("README"), "txt", "langFor leaves unknown extension-less names as txt");
eq(langFor("README.md"), "md", "langFor keeps md");
eq(langFor("src/main.py"), "py", "langFor keeps py");
eq(langFor("LICENSE"), "txt", "langFor has no extension -> txt");
eq(langFor(".gitignore"), "txt", "langFor dotfile without extension -> txt");

// lineOffset: 1-based line starts, clamped at both ends.
eq(lineOffset("a\nb\nc", 1), 0, "lineOffset line 1 is offset 0");
eq(lineOffset("a\nb\nc", 2), 2, "lineOffset line 2 starts after first newline");
eq(lineOffset("a\nb\nc", 3), 4, "lineOffset line 3 starts after second newline");
eq(lineOffset("a\nb\nc", 0), 0, "lineOffset line 0 clamps to start");
eq(lineOffset("a\nb\nc", 99), 5, "lineOffset past the end clamps to end");
eq(lineOffset("", 5), 0, "lineOffset empty text stays 0");

// toPosix / toNative: separators change, drive letters stay.
eq(toPosix("C:\\Users\\test\\a.ts"), "C:/Users/test/a.ts", "toPosix turns backslashes into slashes");
eq(toPosix("src\\nested\\b.ts"), "src/nested/b.ts", "toPosix relative path");
eq(toNative("C:/Users/test/a.ts"), "C:\\Users\\test\\a.ts", "toNative restores Windows separators");
eq(toNative("//server/share/a.ts"), "\\\\server\\share\\a.ts", "toNative UNC path");
eq(toNative("/home/yue/a.ts"), "/home/yue/a.ts", "toNative leaves POSIX paths alone");

// fuzzyScore: case-insensitive subsequence, ranking and tie-break.
ok(fuzzyScore("patyml", "cords.patch.yml") > 0, "fuzzyScore patyml matches cords.patch.yml");
eq(fuzzyScore("PATYML", "cords.patch.yml"), fuzzyScore("patyml", "cords.patch.yml"),
  "fuzzyScore is case-insensitive");
eq(fuzzyScore("zzz", "cords.patch.yml"), 0, "fuzzyScore returns 0 when there is no subsequence");
ok(fuzzyScore("main", "src/main.ts") > fuzzyScore("main", "main/a.ts"),
  "fuzzyScore ranks a file-name hit above a folder-name hit");
ok(fuzzyScore("main", "src/main.ts") > fuzzyScore("main", "src/m_a_i_n.ts"),
  "fuzzyScore ranks consecutive hits above scattered ones");
ok(fuzzyScore("ab", "a/b") > fuzzyScore("ab", "aa/b"),
  "fuzzyScore breaks ties by shorter path");
ok(fuzzyScore("patyml", "cords.patch.yml") > fuzzyScore("p", "cords.patch.yml"),
  "fuzzyScore rewards matching more query characters");

// fuzzyPositions: which characters a quick-open result should highlight.
import { fuzzyPositions } from "../pure.js";

eq(JSON.stringify(fuzzyPositions("", "a/b")), "[]", "fuzzyPositions empty query -> none");
eq(JSON.stringify(fuzzyPositions("ab", "a/b")), "[0,2]", "fuzzyPositions finds a subsequence");
eq(JSON.stringify(fuzzyPositions("MAIN", "src/main.ts")), "[4,5,6,7]",
  "fuzzyPositions is case-insensitive");
eq(JSON.stringify(fuzzyPositions("zzz", "a/b")), "[]", "fuzzyPositions no match -> empty");
eq(JSON.stringify(fuzzyPositions("ab", "axxb")), "[0,3]",
  "fuzzyPositions takes the leftmost occurrence");

// isMarkdown: the extensions that wrap and can preview.
ok(isMarkdown("README.md"), "isMarkdown md");
ok(isMarkdown("docs/guide.MARKDOWN"), "isMarkdown case-insensitive .markdown");
ok(isMarkdown("src/page.mdx"), "isMarkdown mdx");
ok(!isMarkdown("src/main.ts"), "isMarkdown rejects ts");
ok(!isMarkdown("notes.md.txt"), "isMarkdown needs the extension at the end");
ok(!isMarkdown("md"), "isMarkdown needs a dot");

// Images: raster formats are binary, SVG keeps an XML source editor, and both
// default to preview. Other files keep their existing source default.
ok(isImage("assets/photo.PNG"), "isImage accepts png case-insensitively");
ok(isImage("assets/photo.jpg"), "isImage accepts jpg");
ok(isImage("assets/photo.jpeg"), "isImage accepts jpeg");
ok(isImage("assets/animation.gif"), "isImage accepts gif");
ok(isImage("assets/photo.webp"), "isImage accepts webp");
ok(isImage("assets/photo.bmp"), "isImage accepts bmp");
ok(isImage("assets/vector.svg"), "isImage accepts svg");
ok(!isImage("assets/vector.svg.txt"), "isImage needs the final extension");
ok(!isImage("README.md"), "isImage rejects markdown");
eq(imageKind("assets/vector.svg"), "svg", "imageKind identifies svg");
eq(imageKind("assets/photo.png"), "raster", "imageKind identifies raster");
ok(isRaster("assets/photo.png"), "isRaster accepts png");
ok(!isRaster("assets/vector.svg"), "isRaster rejects svg");
ok(isSvg("assets/vector.SVG"), "isSvg is case-insensitive");
ok(!isSvg("assets/photo.png"), "isSvg rejects raster");
eq(defaultFileMode("assets/photo.png"), "preview", "raster defaults to preview");
eq(defaultFileMode("assets/vector.svg"), "preview", "svg defaults to preview");
eq(defaultFileMode("README.md"), "source", "markdown keeps its source default");
eq(defaultFileMode("src/main.ts"), "source", "code keeps its source default");
eq(await hashBytes([]), await hashBytes([]), "hashBytes is deterministic for empty input");
eq(await hashBytes([1, 2, 3]), await hashBytes([1, 2, 3]), "hashBytes is deterministic");
ok(await hashBytes([1, 2, 3]) !== await hashBytes([1, 2, 4]), "hashBytes changes with content");
ok(await hashBytes([1, 2, 3]) !== await hashBytes([1, 2, 3, 4]), "hashBytes includes length");
eq(imageCacheName("a.png", "abc-123"), "abc-123.png", "imageCacheName keeps the image extension");
eq(imageCacheName("a.svg", "abc/123"), "abc_123.svg", "imageCacheName sanitizes the stamp");

// resolveLinkPath: existing files win in candidate order; missing paths keep
// the first candidate for the error message, and directories go back upstream.
const kindMap = (map) => async (path) => map[path] ?? "missing";
eq(await resolveLinkPath(["E:/a.png", "E:/b.png"], kindMap({ "E:/a.png": "file", "E:/b.png": "file" })),
  "E:/a.png", "resolveLinkPath keeps the first existing file");
eq(await resolveLinkPath(["E:/missing.png", "E:/work/a.png", "E:/docs/a.png"],
  kindMap({ "E:/docs/a.png": "file" })), "E:/docs/a.png", "resolveLinkPath reaches the document fallback");
eq(await resolveLinkPath(["E:/missing.png", "E:/other.png"], kindMap({})),
  "E:/missing.png", "resolveLinkPath preserves the first missing path");
eq(await resolveLinkPath(["E:/missing.png", "E:/docs"], kindMap({ "E:/docs": "directory" })),
  null, "resolveLinkPath sends directories upstream");
eq(await resolveLinkPath([null, "E:/work/a.png"], kindMap({ "E:/work/a.png": "file" })),
  "E:/work/a.png", "resolveLinkPath skips empty candidates");
eq(await resolveLinkPath([], kindMap({})), null, "resolveLinkPath handles no candidates");

// decodeBase64: correctness, whitespace/padding, invalid input, and a MiB-sized
// image payload with explicit yields (Herdr cancels unyielded long tasks).
eq(JSON.stringify(Array.from(await decodeBase64(""))), "[]", "decodeBase64 empty input");
eq(JSON.stringify(Array.from(await decodeBase64("AQID"))), "[1,2,3]", "decodeBase64 basic bytes");
eq(JSON.stringify(Array.from(await decodeBase64("AQI="))), "[1,2]", "decodeBase64 padding");
eq(JSON.stringify(Array.from(await decodeBase64(" /+8= "))), "[255,239]", "decodeBase64 high bytes and whitespace");
eq(JSON.stringify(Array.from(await decodeBase64("AQ ID\n"))), "[1,2,3]", "decodeBase64 embedded whitespace");
let invalidBase64 = false;
try { await decodeBase64("!!!!"); } catch { invalidBase64 = true; }
ok(invalidBase64, "decodeBase64 rejects invalid characters");
const megabyte = new Uint8Array(1024 * 1024);
for (let i = 0; i < megabyte.length; i++) megabyte[i] = (i * 31 + 7) & 0xff;
let yields = 0;
const yieldControl = async () => { yields += 1; };
const decodedMegabyte = await decodeBase64(Buffer.from(megabyte).toString("base64"), yieldControl);
eq(decodedMegabyte.length, megabyte.length, "decodeBase64 handles a 1 MiB payload");
ok(yields >= 16, "decodeBase64 yields throughout a 1 MiB payload");
eq(await hashBytes(decodedMegabyte, yieldControl), await hashBytes(megabyte), "decodeBase64 preserves every byte in a 1 MiB payload");
ok(yields >= 32, "hashBytes also yields throughout a 1 MiB payload");

// imageHeaderSize: every supported raster format yields the real pixel size,
// so the preview click target can be limited to the picture itself.
const png = new Uint8Array(24);
png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
png.set([0, 0, 0, 13], 8);
png.set([0x49, 0x48, 0x44, 0x52], 12);
png.set([0, 0, 0x03, 0x20], 16);
png.set([0, 0, 0x02, 0x58], 20);
eq(JSON.stringify(await imageHeaderSize(png, "a.png")), '{"width":800,"height":600}', "imageHeaderSize reads PNG");

const gif = new Uint8Array(10);
gif.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0);
gif.set([0x20, 0x03, 0x58, 0x02], 6);
eq(JSON.stringify(await imageHeaderSize(gif, "a.gif")), '{"width":800,"height":600}', "imageHeaderSize reads GIF");

const bmp = new Uint8Array(26);
bmp.set([0x42, 0x4d], 0);
bmp.set([0x20, 0x03, 0, 0], 18);
bmp.set([0x58, 0x02, 0, 0], 22);
eq(JSON.stringify(await imageHeaderSize(bmp, "a.bmp")), '{"width":800,"height":600}', "imageHeaderSize reads BMP");

const jpeg = new Uint8Array(16);
jpeg.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x02, 0x58, 0x03, 0x20], 0);
eq(JSON.stringify(await imageHeaderSize(jpeg, "a.jpg")), '{"width":800,"height":600}', "imageHeaderSize reads JPEG SOF0");

const webp = new Uint8Array(30);
webp.set([0x52, 0x49, 0x46, 0x46], 0);
webp.set([0x57, 0x45, 0x42, 0x50], 8);
webp.set([0x56, 0x50, 0x38, 0x58], 12);
webp.set([0x1f, 0x03, 0x00], 24);
webp.set([0x57, 0x02, 0x00], 27);
eq(JSON.stringify(await imageHeaderSize(webp, "a.webp")), '{"width":800,"height":600}', "imageHeaderSize reads WebP VP8X");
eq(await imageHeaderSize(new Uint8Array(3), "a.png"), null, "imageHeaderSize rejects a short header");
eq(await imageHeaderSize(png, "a.svg"), null, "imageHeaderSize ignores non-raster extensions");

// svgSize: declared width/height win, viewBox is the fallback, missing is null.
eq(JSON.stringify(svgSize('<svg xmlns="x" width="800" height="600"><rect/></svg>')), '{"width":800,"height":600}', "svgSize reads width and height");
eq(JSON.stringify(svgSize("<svg width='800px' height='600'>")), '{"width":800,"height":600}', "svgSize accepts px units");
eq(JSON.stringify(svgSize('<svg viewBox="0 0 100 50">')), '{"width":100,"height":50}', "svgSize falls back to viewBox");
eq(svgSize('<svg viewBox="0 0 0 50">'), null, "svgSize rejects an empty viewBox");
eq(svgSize("not an svg"), null, "svgSize ignores non-SVG text");

// containRect: centered fit for wide and tall images, null for unknown sizes.
eq(JSON.stringify(containRect({ width: 800, height: 600 }, { width: 400, height: 300 })),
  '{"x":0,"y":0,"width":800,"height":600}', "containRect fills when aspect matches");
eq(JSON.stringify(containRect({ width: 800, height: 600 }, { width: 800, height: 1600 })),
  '{"x":250,"y":0,"width":300,"height":600}', "containRect letterboxes a tall image");
eq(containRect({ width: 800, height: 600 }, null), null, "containRect needs an image size");
eq(containRect({ width: 0, height: 600 }, { width: 10, height: 10 }), null, "containRect needs a container size");

// inRect: the click target follows the drawn image; unknown inputs stay clickable.
const tallRect = { x: 250, y: 0, width: 300, height: 600 };
eq(inRect(tallRect, { x: 400, y: 300 }), true, "inRect accepts a point on the image");
eq(inRect(tallRect, { x: 100, y: 300 }), false, "inRect rejects a point in the left letterbox");
eq(inRect(tallRect, { x: 400, y: 700 }), false, "inRect rejects a point below the image");
eq(inRect({ x: 0, y: 0, width: 10, height: 10 }, { x: 16, y: 16 }, 16), true, "inRect subtracts the container padding");
eq(inRect(null, { x: 1, y: 1 }), true, "inRect allows clicks when the size is unknown");
eq(inRect(tallRect, null), true, "inRect allows clicks when the position is unknown");

// mdpreview: preview text fallback and mode normalization.
import { normalizeMode, previewTextOf } from "../mdpreview.js";

eq(previewTextOf(undefined), "", "previewTextOf undefined -> empty");
eq(previewTextOf(null), "", "previewTextOf null -> empty");
eq(previewTextOf(42), "", "previewTextOf non-string -> empty");
eq(previewTextOf(""), "", "previewTextOf keeps an empty string");
eq(previewTextOf("# Hi\n\nbody"), "# Hi\n\nbody", "previewTextOf keeps markdown text");
eq(normalizeMode("preview", true), "preview", "normalizeMode preview for markdown");
eq(normalizeMode("preview", false), "source", "normalizeMode preview needs markdown");
eq(normalizeMode("source", true), "source", "normalizeMode source stays source");
eq(normalizeMode(undefined, true), "source", "normalizeMode unknown mode -> source");
eq(normalizeMode("PREVIEW", true), "source", "normalizeMode is exact");

// panelStep: the side panel's state (closed / open / full) is remembered per space.
import { panelStateOf, panelStep } from "../pure.js";

const panelState = (over = {}) => ({ space: null, seen: null, pending: null, mem: {}, ...over });
const rememberOf = (r) => (r.remember ? `${r.remember.space}:${r.remember.state}` : null);

// Stored values: states pass through, older booleans migrate.
eq(panelStateOf("open"), "open", "panelStateOf keeps open");
eq(panelStateOf("closed"), "closed", "panelStateOf keeps closed");
eq(panelStateOf("full"), "full", "panelStateOf keeps full");
eq(panelStateOf(true), "open", "panelStateOf migrates true to open");
eq(panelStateOf(false), "closed", "panelStateOf migrates false to closed");

// First look at a space keeps what is shown and records it.
let pr = panelStep(panelState(), "open", "sp-a", 0);
eq(pr.action, null, "panelStep first look never runs a command");
eq(rememberOf(pr), "sp-a:open", "panelStep first look records an open panel");
pr = panelStep(panelState(), "closed", "sp-a", 0);
eq(rememberOf(pr), "sp-a:closed", "panelStep first look records a hidden panel");
pr = panelStep(panelState(), "full", "sp-a", 0);
eq(rememberOf(pr), "sp-a:full", "panelStep first look records a maximized editor");

// Switching to a space whose choice differs restores it.
pr = panelStep(panelState({ space: "sp-b", seen: "closed", mem: { "sp-a": "open" } }), "closed", "sp-a", 100);
eq(pr.action, "show", "panelStep shows the panel a space remembers open");
eq(JSON.stringify(pr.pending), JSON.stringify({ space: "sp-a", state: "open", until: 1100 }),
  "panelStep waits for the layout to catch up");
pr = panelStep(panelState({ space: "sp-b", seen: "open", mem: { "sp-a": "closed" } }), "open", "sp-a", 100);
eq(pr.action, "hide", "panelStep hides the panel a space remembers closed");
pr = panelStep(panelState({ space: "sp-b", seen: "open", mem: { "sp-a": "full" } }), "open", "sp-a", 100);
eq(pr.action, "full", "panelStep maximizes the editor a space remembers full");
pr = panelStep(panelState({ space: "sp-b", seen: "full", mem: { "sp-a": "open" } }), "full", "sp-a", 100);
eq(pr.action, "show", "panelStep restores a maximized editor to open");
pr = panelStep(panelState({ space: "sp-b", seen: "full", mem: { "sp-a": "closed" } }), "full", "sp-a", 100);
eq(pr.action, "hide", "panelStep collapses a maximized editor the space remembers closed");

// A space that already matches is left alone.
pr = panelStep(panelState({ space: "sp-b", seen: "open", mem: { "sp-a": "full" } }), "full", "sp-a", 100);
eq(pr.action, null, "panelStep leaves a matching state alone");
eq(pr.pending, null, "panelStep arms nothing when the state matches");

// While the restore is in flight the old state is not a choice.
const again = (r, mem, observed, space, now) =>
  panelStep({ space: r.space, seen: r.seen, pending: r.pending, mem }, observed, space, now);
let flight = panelStep(panelState({ space: "sp-b", seen: "open", mem: { "sp-a": "closed" } }), "open", "sp-a", 100);
let waiting = again(flight, { "sp-a": "closed" }, "open", "sp-a", 200);
eq(waiting.action, null, "panelStep does not repeat an in-flight restore");
eq(waiting.remember, null, "panelStep does not record the stale state");

// The restore landing clears the pending state.
let landed = again(flight, { "sp-a": "closed" }, "closed", "sp-a", 200);
eq(landed.action, null, "panelStep takes no action once the restore lands");
eq(landed.remember, null, "panelStep records nothing when the restore lands");
eq(landed.pending, null, "panelStep clears pending when the restore lands");

// A manual change in one space records that space only.
pr = panelStep(panelState({ space: "sp-a", seen: "open", mem: { "sp-a": "open" } }), "closed", "sp-a", 300);
eq(rememberOf(pr), "sp-a:closed", "panelStep records a manual hide in the shown space");
eq(pr.action, null, "panelStep does not fight a manual toggle");
pr = panelStep(panelState({ space: "sp-a", seen: "open", mem: { "sp-a": "open" } }), "full", "sp-a", 300);
eq(rememberOf(pr), "sp-a:full", "panelStep records fullscreen as its own state");
pr = panelStep(panelState({ space: "sp-a", seen: "full", mem: { "sp-a": "full" } }), "open", "sp-a", 300);
eq(rememberOf(pr), "sp-a:open", "panelStep records leaving fullscreen");

// A restore that never lands gives up instead of looping.
pr = panelStep(panelState({ space: "sp-a", seen: "open", pending: { space: "sp-a", state: "closed", until: 100 } }), "open", "sp-a", 500);
eq(pr.action, null, "panelStep gives up after the pending window");
eq(pr.pending, null, "panelStep drops an expired pending state");

// No space shown (or checking) leaves the state untouched.
pr = panelStep(panelState({ space: "sp-a", seen: "open", mem: { "sp-a": "open" } }), "open", null, 0);
eq(pr.action, null, "panelStep needs a shown space");
eq(pr.space, "sp-a", "panelStep keeps the last space without a shown one");

// rowAtOffset: a saved tree scroll offset (px) maps back to a row index.
import { rowAtOffset } from "../pure.js";

eq(rowAtOffset(0, 10), 0, "rowAtOffset top is row 0");
eq(rowAtOffset(6, 10), 0, "rowAtOffset padding alone stays row 0");
eq(rowAtOffset(33, 10), 0, "rowAtOffset inside row 0 stays row 0");
eq(rowAtOffset(34, 10), 1, "rowAtOffset past the first row is row 1");
eq(rowAtOffset(62, 10), 2, "rowAtOffset two rows down is row 2");
eq(rowAtOffset(9999, 5), 4, "rowAtOffset clamps to the last row");
eq(rowAtOffset(100, 0), 0, "rowAtOffset empty tree is row 0");
eq(rowAtOffset(-5, 5), 0, "rowAtOffset negative offset is row 0");

// matchRows: the find bar's match list rows (line, column, snippet around each match).
import { matchRows } from "../pure.js";

const findText = "alpha\nbeta side\ngamma 侧栏 delta\n侧栏 again\n";
const findMatchesOf = (t, q) => {
  const out = [];
  let i = t.indexOf(q);
  while (i >= 0) { out.push({ start: i, end: i + q.length }); i = t.indexOf(q, i + q.length); }
  return out;
};
let rows = matchRows(findText, findMatchesOf(findText, "侧栏"), 8);
eq(rows.length, 2, "matchRows returns one row per match");
eq(rows[0].line, 3, "matchRows reports the 1-based line");
eq(rows[0].column, 7, "matchRows reports the 1-based column");
eq(rows[0].match, "侧栏", "matchRows keeps the matched text");
eq(rows[1].line, 4, "matchRows advances to later lines");
rows = matchRows(findText, findMatchesOf(findText, "侧栏"), 1);
eq(rows.length, 1, "matchRows honors the limit");
rows = matchRows(findText, findMatchesOf(findText, "delta"), 8, 1);
ok(rows[0].before.startsWith("…"), "matchRows marks a cut before the snippet");
eq(matchRows("", [], 8).length, 0, "matchRows empty text has no rows");
eq(matchRows("abc", [{ start: 0, end: 1 }], 8)[0].after, "bc",
  "matchRows keeps the rest of the line after the match");

// dropTarget: VS Code style tab drag landing (tab bar insert vs editor-area split).
import { dropTarget } from "../pure.js";

const groups2 = [
  { id: 1, tabs: ["a.md", "b.md"] },
  { id: 2, tabs: ["c.md"] },
];
// Two groups side by side: group 1 [x 100..500], group 2 [x 500..900]; both start at y 50.
// Tab bar occupies the top 34px.
const bounds2 = {
  groups: { 1: { x: 100, y: 50, w: 400, h: 600 }, 2: { x: 500, y: 50, w: 400, h: 600 } },
  tabBar: { 1: { x: 100, y: 50, w: 400, h: 34 }, 2: { x: 500, y: 50, w: 400, h: 34 } },
  tabs: {
    "a.md": { x: 106, y: 53, w: 100, h: 28 },
    "b.md": { x: 208, y: 53, w: 100, h: 28 },
    "c.md": { x: 506, y: 53, w: 100, h: 28 },
  },
};
const drag = { fromGroupId: 1 };

// Pointer outside any group: no target.
eq(dropTarget(groups2, bounds2, 50, 50, drag), null, "dropTarget outside groups -> null");

// Editor area: left half splits left, right half splits right.
eq(dropTarget(groups2, bounds2, 200, 300, drag).mode, "split", "dropTarget editor area -> split");
eq(dropTarget(groups2, bounds2, 200, 300, drag).side, "left", "dropTarget left half -> split left");
eq(dropTarget(groups2, bounds2, 450, 300, drag).side, "right", "dropTarget right half -> split right");
eq(dropTarget(groups2, bounds2, 850, 300, drag).groupId, 2, "dropTarget split targets the hovered group");

// Tab bar: insert before the tab whose right half the pointer is on, line drawn before it.
let hit = dropTarget(groups2, bounds2, 110, 60, drag);
eq(hit.mode, "tab", "dropTarget tab bar -> tab mode");
eq(hit.index, 0, "dropTarget before first tab center -> insert at 0");
eq(hit.lineX, 104, "dropTarget insertion line sits before the tab");
hit = dropTarget(groups2, bounds2, 200, 60, drag);
eq(hit.index, 1, "dropTarget past a.md center -> insert at 1");
eq(hit.lineX, 206, "dropTarget insertion line before b.md");
hit = dropTarget(groups2, bounds2, 290, 60, drag);
eq(hit.index, 2, "dropTarget past last tab center -> append");
eq(hit.lineX, 310, "dropTarget append line after last tab");
hit = dropTarget(groups2, bounds2, 520, 60, drag);
eq(hit.groupId, 2, "dropTarget tab bar of the other group");
eq(hit.index, 0, "dropTarget other group insert at 0");

// Other group's editor area: always splits on the hovered half.
eq(dropTarget(groups2, bounds2, 600, 300, { fromGroupId: 1 }).groupId, 2, "dropTarget other group split");
eq(dropTarget(groups2, bounds2, 600, 300, { fromGroupId: 1 }).side, "left", "dropTarget other group left half");

// A lone tab of a single group dropped on its own editor area is a no-op...
const oneGroup = [{ id: 1, tabs: ["a.md"] }];
const bounds1 = { groups: { 1: bounds2.groups[1] }, tabBar: { 1: bounds2.tabBar[1] }, tabs: { "a.md": bounds2.tabs["a.md"] } };
eq(dropTarget(oneGroup, bounds1, 200, 300, { fromGroupId: 1 }), null,
  "dropTarget lone tab on own editor area -> null");
// ...but its own tab bar still works (a no-op reorder, line shown).
eq(dropTarget(oneGroup, bounds1, 150, 60, { fromGroupId: 1 }).mode, "tab",
  "dropTarget lone tab on own tab bar still shows an insert line");
// Without recorded tab-bar bounds the top 34px is assumed to be the tab bar.
const boundsNoBar = { groups: bounds2.groups, tabs: bounds2.tabs };
eq(dropTarget(groups2, boundsNoBar, 110, 60, drag).mode, "tab", "dropTarget falls back to a 34px tab bar");
eq(dropTarget(groups2, boundsNoBar, 110, 200, drag).mode, "split", "dropTarget below the fallback bar splits");

// findMatches / findIndexFrom: in-file find state machine.
import { findIndexFrom, findMatches } from "../pure.js";
import { cleanChildPath, dirsToRefresh, parentRel, sameEntries, watchPathPosix } from "../pure.js";
const fm = (text, query, caseSensitive) => findMatches(text, query, { caseSensitive }).map((m) => `${m.start}-${m.end}`).join(",");
eq(fm("abc ABC abc", "abc"), "0-3,4-7,8-11", "findMatches is case-insensitive by default");
eq(fm("abc ABC abc", "abc", true), "0-3,8-11", "findMatches caseSensitive skips different case");
eq(fm("aaaa", "aa"), "0-2,2-4", "findMatches is non-overlapping");
eq(fm("hello world", ""), "", "findMatches empty query returns nothing");
eq(fm("hello", "zzz"), "", "findMatches no hit returns nothing");
eq(fm("a\nb\nab", "ab"), "4-6", "findMatches spans the whole text including newlines");
eq(findIndexFrom([{ start: 0, end: 3 }, { start: 8, end: 11 }], 5), 1, "findIndexFrom picks the first match at/after pos");
eq(findIndexFrom([{ start: 0, end: 3 }, { start: 8, end: 11 }], 8), 1, "findIndexFrom includes a match starting exactly at pos");
eq(findIndexFrom([{ start: 0, end: 3 }, { start: 8, end: 11 }], 99), 0, "findIndexFrom wraps to the first match");
eq(findIndexFrom([], 0), -1, "findIndexFrom empty list is -1");

// parentRel / cleanChildPath: names typed into the file tree's right-click menu.
eq(parentRel("src/a/b.ts"), "src/a", "parentRel takes the folder part");
eq(parentRel("a.ts"), "", "parentRel top-level name is the root");
eq(cleanChildPath("a.txt"), "a.txt", "cleanChildPath keeps a plain name");
eq(cleanChildPath(" src/a.txt "), "src/a.txt", "cleanChildPath trims and keeps subpaths");
eq(cleanChildPath("./a.txt"), "a.txt", "cleanChildPath drops a leading ./");
eq(cleanChildPath("a/../b.txt"), null, "cleanChildPath rejects .. segments");
eq(cleanChildPath("C:/x"), null, "cleanChildPath rejects drive-absolute paths");
eq(cleanChildPath("/etc/passwd"), null, "cleanChildPath rejects rooted paths");
eq(cleanChildPath("   "), null, "cleanChildPath rejects blank names");
eq(cleanChildPath("a:b.txt"), null, "cleanChildPath rejects Windows-reserved characters");

// sameEntries: a watched save that only changed contents must not re-render the tree.
eq(sameEntries([{ name: "a", dir: false }], [{ name: "a", dir: false }]), true, "sameEntries equal listings");
eq(sameEntries([{ name: "a", dir: false }], [{ name: "a", dir: true }]), false, "sameEntries notices a type change");
eq(sameEntries([{ name: "a", dir: false }], [{ name: "a", dir: false }, { name: "b", dir: false }]), false, "sameEntries notices an added entry");
eq(sameEntries(undefined, []), false, "sameEntries missing listing is not equal");

// dirsToRefresh: watchFolder paths -> loaded folders to re-list.
const loadedDirs = ["", "src", "src/deep"];
eq(dirsToRefresh(["E:/p/src/a.ts"], "E:/p", loadedDirs).join(","), "src", "dirsToRefresh maps a file to its folder");
eq(dirsToRefresh(["E:/p/a.ts"], "E:/p", loadedDirs).join(","), "", "dirsToRefresh maps a root-level file to the root");
eq(dirsToRefresh(["E:/p/src/deep/y.ts"], "E:/p", loadedDirs).join(","), "src/deep", "dirsToRefresh maps a deep file to its loaded folder");
eq(dirsToRefresh(["E:/p/src/deep/x/y.ts"], "E:/p", loadedDirs).length, 0, "dirsToRefresh ignores a change inside an unexpanded subfolder");
eq(dirsToRefresh(["E:/p/other/x.ts"], "E:/p", loadedDirs).length, 0, "dirsToRefresh ignores collapsed folders");
eq(dirsToRefresh(["E:/p"], "E:/p", loadedDirs).sort().join(","), ",src,src/deep", "dirsToRefresh refreshes every loaded folder for the root");
eq(dirsToRefresh(["E:/other/x.ts"], "E:/p", loadedDirs).length, 0, "dirsToRefresh ignores paths outside the root");
eq(dirsToRefresh(["E:\\p\\SRC\\a.ts"], "E:/p", loadedDirs).join(","), "src", "dirsToRefresh is case-insensitive and takes native paths");
eq(dirsToRefresh(["E:/p/src/a.ts"], "E:/p/", loadedDirs).join(","), "src", "dirsToRefresh tolerates a trailing slash on the root");

// watchPathPosix: Windows reports \\?\ long paths and \\?\UNC\ share paths.
eq(watchPathPosix("\\\\?\\E:\\Develop_E\\repo\\a.ts"), "E:/Develop_E/repo/a.ts", "watchPathPosix strips the long-path prefix");
eq(watchPathPosix("\\\\?\\UNC\\srv\\share\\a.ts"), "//srv/share/a.ts", "watchPathPosix rewrites UNC long paths");
eq(watchPathPosix("E:\\repo\\a.ts"), "E:/repo/a.ts", "watchPathPosix keeps plain native paths");
eq(watchPathPosix("/home/u/a.ts"), "/home/u/a.ts", "watchPathPosix keeps POSIX paths");
eq(dirsToRefresh(["\\\\?\\E:\\p\\src\\a.ts"], "E:/p", loadedDirs).join(","), "src", "dirsToRefresh accepts Windows long watch paths");

console.log(`ALL PASS ${count}`);
