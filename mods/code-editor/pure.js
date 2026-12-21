// Pure helpers for the code editor mod. No imports from "herdr" here, so the
// functions stay testable under plain Node.

// Extensions mapped onto a syntax token Herdr's bundled syntect set actually has.
// (Same base table as mods/files/main.js, extended with fallbacks tested against Herdr 0.1.21.)
const LANG = {
  ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", cjs: "js",
  jsonc: "json", json5: "json",
  toml: "yaml", vue: "html", svelte: "html", astro: "html", htm: "html",
  mdx: "markdown",
  scss: "css", sass: "css",
  psm1: "ps1", psd1: "ps1",
  zsh: "bash", ksh: "bash",
  ini: "properties", cfg: "properties", conf: "properties", env: "properties",
  editorconfig: "properties", gitconfig: "properties",
  h: "cpp", hpp: "cpp", cc: "cpp", cxx: "cpp", hh: "cpp",
  // No bundled Swift/Kotlin/Dart grammar: JS highlighting still colors strings,
  // numbers, comments and the let/var/function keywords they share.
  swift: "js", kt: "js", kts: "js", dart: "js",
};
// Extension-less files recognized by name.
const LANG_BY_NAME = {
  ".env": "properties", ".editorconfig": "properties", ".gitconfig": "properties",
  makefile: "makefile", gnumakefile: "makefile",
};

/** Editor language for a relative path: known extensions map through LANG,
 *  special names map through LANG_BY_NAME, unknown extensions pass through,
 *  no extension (or a dotfile with none) is "txt". */
export function langFor(rel) {
  const name = String(rel ?? "");
  const base = name.slice(name.lastIndexOf("/") + 1);
  const lowerBase = base.toLowerCase();
  if (LANG_BY_NAME[lowerBase]) return LANG_BY_NAME[lowerBase];
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return "txt";
  const ext = base.slice(dot + 1).toLowerCase();
  return ext ? LANG[ext] ?? ext : "txt";
}

/** Markdown files, by extension: .md, .markdown, .mdx (case-insensitive).
 *  These open with soft wrap and can switch between source and preview. */
export function isMarkdown(rel) {
  const name = String(rel ?? "");
  const base = name.slice(name.lastIndexOf("/") + 1).toLowerCase();
  return base.endsWith(".md") || base.endsWith(".markdown") || base.endsWith(".mdx");
}

const RASTER_IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp"]);

/** Lowercase image extension, or "" for a non-image path. */
export function imageExtension(rel) {
  const name = String(rel ?? "");
  const base = name.slice(name.lastIndexOf("/") + 1).toLowerCase();
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1) : "";
}

/** "svg" for vector source with a text editor, "raster" for binary images. */
export function imageKind(rel) {
  const ext = imageExtension(rel);
  if (ext === "svg") return "svg";
  return RASTER_IMAGE_EXTENSIONS.has(ext) ? "raster" : null;
}

export function isImage(rel) {
  return imageKind(rel) !== null;
}

export function isRaster(rel) {
  return imageKind(rel) === "raster";
}

export function isSvg(rel) {
  return imageKind(rel) === "svg";
}

/** Images open in preview by default; every other file keeps the source default. */
export function defaultFileMode(rel) {
  return isImage(rel) ? "preview" : "source";
}

// Herdr cancels a spawn task after roughly 500 ms without a host yield, and a
// cancelled task's promise stays pending forever. Keep each synchronous chunk
// well below that budget; callers provide AsyncContext.sleep(0) as yieldControl.
// 64K units is ~85 ms on this machine (1.5 MB image ≈ 2.6 s of decode+hash), so
// there is ~6× headroom. Smaller chunks only add sleep(0) round-trips: at 16K
// a 1.5 MB image spent seconds in yields alone.
const YIELD_EVERY = 65536;

/** Stable content key for the local image cache: length plus two independent
 *  32-bit hashes. This avoids relying on mtime, which remote files may lack. */
export async function hashBytes(bytes, yieldControl = null) {
  const data = bytes ?? [];
  const length = Number(data.length) || 0;
  let fnv = 0x811c9dc5;
  let djb = 5381;
  for (let i = 0; i < length; i++) {
    if (yieldControl && i > 0 && i % YIELD_EVERY === 0) await yieldControl();
    const value = Number(data[i]) & 0xff;
    fnv = Math.imul(fnv ^ value, 0x01000193) >>> 0;
    djb = (Math.imul(djb, 33) ^ value) >>> 0;
  }
  const hex = (value) => value.toString(16).padStart(8, "0");
  return `${length.toString(16)}-${hex(fnv)}-${hex(djb)}`;
}

/** Content-addressed cache basename; the extension helps the host image loader. */
export function imageCacheName(rel, stamp) {
  const safe = String(stamp ?? "image").replace(/[^A-Za-z0-9_-]/g, "_");
  return `${safe}.${imageExtension(rel) || "img"}`;
}

const be16 = (b, i) => ((b[i] << 8) | b[i + 1]) >>> 0;
const be32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const le16 = (b, i) => (b[i] | (b[i + 1] << 8)) >>> 0;
const le24 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)) >>> 0;
const le32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const asciiAt = (b, i, s) => {
  for (let n = 0; n < s.length; n++) if (b[i + n] !== s.charCodeAt(n)) return false;
  return true;
};

/** Pixel width/height from a raster header (png/gif/bmp/jpeg/webp), or null.
 *  Used to place the click target over the picture itself; unknown formats can
 *  simply omit it and the caller falls back to the whole preview area. */
export function imageHeaderSize(bytes, rel = "") {
  const b = bytes ?? [];
  const len = Number(b.length) || 0;
  if (len < 10) return null;
  const ext = imageExtension(rel);
  try {
    if (ext === "png" && len >= 24 && asciiAt(b, 1, "PNG")) {
      return { width: be32(b, 16), height: be32(b, 20) };
    }
    if (ext === "gif" && asciiAt(b, 0, "GIF8")) {
      return { width: le16(b, 6), height: le16(b, 8) };
    }
    if (ext === "bmp" && asciiAt(b, 0, "BM") && len >= 26) {
      return { width: Math.abs(le32(b, 18)), height: Math.abs(le32(b, 22)) };
    }
    if (ext === "webp" && asciiAt(b, 0, "RIFF") && asciiAt(b, 8, "WEBP") && len >= 30) {
      if (asciiAt(b, 12, "VP8X")) {
        return { width: le24(b, 24) + 1, height: le24(b, 27) + 1 };
      }
      if (asciiAt(b, 12, "VP8L") && len >= 25) {
        // 14-bit (width-1), 14-bit (height-1), then 1 bit alpha + 2 bit version.
        const bits = le32(b, 21);
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
      }
      if (asciiAt(b, 12, "VP8 ") && len >= 30) {
        return { width: le16(b, 26) & 0x3fff, height: le16(b, 28) & 0x3fff };
      }
      return null;
    }
    if (ext === "jpg" || ext === "jpeg") {
      if (!(b[0] === 0xff && b[1] === 0xd8)) return null;
      let i = 2;
      while (i + 9 < len) {
        if (b[i] !== 0xff) { i += 1; continue; }
        const marker = b[i + 1];
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
        const size = be16(b, i + 2);
        if (size < 2) return null;
        // SOF0-SOF15 carry the frame size, except the DHT/JPG/DAC markers.
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { width: be16(b, i + 7), height: be16(b, i + 5) };
        }
        i += 2 + size;
      }
      return null;
    }
  } catch {
    return null;
  }
  return null;
}

/** Width/height declared by an SVG's root tag (attributes first, then viewBox). */
export function svgSize(text) {
  const s = String(text ?? "");
  const root = /<svg\b[^>]*>/i.exec(s);
  if (!root) return null;
  const tag = root[0];
  const dim = (name) => {
    const m = new RegExp(`\\b${name}\\s*=\\s*["']\\s*([0-9.]+)`, "i").exec(tag);
    const n = m ? Number(m[1]) : NaN;
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const width = dim("width"), height = dim("height");
  if (width && height) return { width, height };
  const view = /\bviewBox\s*=\s*["']\s*[-0-9.]+[\s,]+[-0-9.]+[\s,]+([0-9.]+)[\s,]+([0-9.]+)/i.exec(tag);
  if (view) {
    const w = Number(view[1]), h = Number(view[2]);
    if (w > 0 && h > 0) return { width: w, height: h };
  }
  return null;
}

/** Whether a click (element-local, minus the container's padding) lands on the
 *  drawn image. Unknown rect or position means allow: a picture whose size we
 *  could not read must stay clickable rather than silently do nothing. */
export function inRect(rect, point, pad = 0) {
  if (!rect || !point) return true;
  const x = Number(point.x) - pad, y = Number(point.y) - pad;
  return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
}

/** Where an image is actually drawn inside a box: scaled to fit (either axis),
 *  centered. Null when a size is unknown, so the caller can keep the old
 *  "whole area" behaviour instead of making the picture unclickable. */
export function containRect(container, image) {
  const cw = Number(container?.width) || 0, ch = Number(container?.height) || 0;
  const iw = Number(image?.width) || 0, ih = Number(image?.height) || 0;
  if (cw <= 0 || ch <= 0 || iw <= 0 || ih <= 0) return null;
  const scale = Math.min(cw / iw, ch / ih);
  const width = iw * scale, height = ih * scale;
  return { x: (cw - width) / 2, y: (ch - height) / 2, width, height };
}

/** Resolve a clicked path against ordered candidates. The first existing file
 *  wins; if none exists, preserve the first candidate for the caller's error
 *  message. Any directory sends the click back to the caller's directory flow. */
export async function resolveLinkPath(candidates, kindOf) {
  let first = null;
  let directory = false;
  for (const abs of candidates) {
    if (!abs) continue;
    if (!first) first = abs;
    const kind = await kindOf(abs);
    if (kind === "file") return abs;
    if (kind === "directory") directory = true;
  }
  return directory ? null : first;
}

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BASE64_REVERSE = new Int16Array(128).fill(-1);
for (let i = 0; i < BASE64_ALPHABET.length; i++) BASE64_REVERSE[BASE64_ALPHABET.charCodeAt(i)] = i;

/** Decode base64 in indexed chunks, yielding to Herdr between chunks so large
 *  images do not have their task cancelled mid-promise. */
export async function decodeBase64(text, yieldControl = null) {
  const source = String(text ?? "");
  const out = new Uint8Array(Math.floor(source.length * 3 / 4) + 3);
  let buffer = 0, bits = 0, at = 0;
  for (let i = 0; i < source.length; i++) {
    if (yieldControl && i > 0 && i % YIELD_EVERY === 0) await yieldControl();
    const code = source.charCodeAt(i);
    if (code === 61) break; // '='
    if (code === 32 || code === 9 || code === 10 || code === 13) continue;
    const value = code < 128 ? BASE64_REVERSE[code] : -1;
    if (value < 0) throw new Error("Invalid image data");
    buffer = ((buffer << 6) | value) >>> 0;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[at++] = (buffer >>> bits) & 0xff;
      buffer &= (1 << bits) - 1;
    }
  }
  return out.slice(0, at);
}

/** UTF-16 offset of the start of a 1-based line. Out-of-range lines clamp to
 *  the start or end of the text. */
export function lineOffset(text, line) {
  const s = String(text ?? "");
  const n = Math.floor(Number(line));
  if (!Number.isFinite(n) || n <= 1) return 0;
  let index = 0;
  for (let current = 1; current < n; current++) {
    const next = s.indexOf("\n", index);
    if (next === -1) return s.length;
    index = next + 1;
  }
  return Math.min(index, s.length);
}

/** Case-insensitive subsequence score. Higher is better; 0 means no match.
 *  Consecutive hits, basename hits and shorter paths score higher, so callers
 *  can sort directly by this number. */
export function fuzzyScore(query, path) {
  const q = String(query ?? "").toLowerCase();
  const p = String(path ?? "").toLowerCase();
  if (!q) return p ? 1 + 1 / (p.length + 1) : 0;
  if (!p || q.length > p.length) return 0;

  const basename = p.lastIndexOf("/") + 1;
  const m = q.length, n = p.length;

  // prev[j]: best score matching the query so far with its last char at path j.
  let prev = new Array(n).fill(-Infinity);
  for (let j = 0; j < n; j++) {
    if (p[j] === q[0]) prev[j] = 1 + (j >= basename ? 1 : 0);
  }

  for (let i = 1; i < m; i++) {
    const cur = new Array(n).fill(-Infinity);
    const want = q[i];
    let bestBefore = -Infinity; // best prev[k] for k <= j - 2
    for (let j = 0; j < n; j++) {
      if (j >= 2 && prev[j - 2] > bestBefore) bestBefore = prev[j - 2];
      if (p[j] !== want) continue;
      const base = 1 + (j >= basename ? 1 : 0);
      let best = bestBefore;
      if (j >= 1 && prev[j - 1] > -Infinity) best = Math.max(best, prev[j - 1] + 2);
      if (best > -Infinity) cur[j] = best + base;
    }
    prev = cur;
  }

  let score = -Infinity;
  for (let j = 0; j < n; j++) if (prev[j] > score) score = prev[j];
  if (score === -Infinity) return 0;
  // Tie-break inside the score: a shorter path at the same integer score wins.
  return score + 1 / (p.length + 1);
}

/** Which characters of `path` a query matched, as UTF-16 offsets, for
 *  highlighting a quick-open result (VS Code bolds them). Case-insensitive,
 *  leftmost greedy: the first occurrence of each query character after the
 *  previous one. Empty query or no match returns []. */
export function fuzzyPositions(query, path) {
  const q = String(query ?? "").toLowerCase();
  const p = String(path ?? "").toLowerCase();
  if (!q) return [];
  const out = [];
  let at = 0;
  for (const ch of q) {
    const i = p.indexOf(ch, at);
    if (i < 0) return [];
    out.push(i);
    at = i + 1;
  }
  return out;
}

/** A stored side-panel value as "closed" | "open" | "full". Older versions
 *  stored booleans (true: open); anything unknown counts as "open", which
 *  shows the editor instead of leaving a blank work area. */
export function panelStateOf(value) {
  if (value === "closed" || value === "open" || value === "full") return value;
  return value === false ? "closed" : "open";
}

/** Side panel state, remembered per space: "closed" (hidden), "open", or
 *  "full" (the editor maximized, terminal area hidden). `state` holds the
 *  space and observed state last seen, plus a pending restore
 *  ({space, state, until}) while layout() catches up with a run(). `mem` maps
 *  a space id to the state it showed. Returns the layout action to take
 *  ("show" | "hide" | "full" | null), the choice to remember
 *  ({space, state} | null), and the next state. The first look at a space
 *  keeps what is shown. */
export function panelStep(state, observed, space, now) {
  const mem = state?.mem ?? {};
  let lastSpace = state?.space ?? null;
  let seen = state?.seen ?? null;
  let pending = state?.pending ?? null;
  let action = null;
  let remember = null;
  const cur = panelStateOf(observed);

  if (space) {
    // While a restore is in flight the layout still shows the old state:
    // don't read that as the person's choice.
    if (pending && (pending.space !== space || now >= pending.until)) pending = null;
    if (pending && cur !== pending.state) {
      return { action, remember, space: lastSpace, seen, pending };
    }
    if (pending) { pending = null; seen = cur; }

    if (lastSpace !== space) {
      lastSpace = space;
      seen = cur;
      if (!Object.prototype.hasOwnProperty.call(mem, space)) remember = { space, state: cur };
      else {
        const want = panelStateOf(mem[space]);
        if (want !== cur) {
          action = want === "closed" ? "hide" : want === "open" ? "show" : "full";
          pending = { space, state: want, until: now + 1000 };
        }
      }
    } else if (seen === null) {
      seen = cur;
    } else if (seen !== cur) {
      seen = cur;
      remember = { space, state: cur };
    }
  }
  return { action, remember, space: lastSpace, seen, pending };
}

/** Row index for a file-tree scroll offset in px. Rows are 28 px tall and the
 *  tree pads its content by 6 px, so row i starts at 6 + 28 * i. Clamped to
 *  [0, rows - 1]; an empty tree or a non-positive offset is row 0. */
export function rowAtOffset(top, rows, height = 28, padding = 6) {
  const n = Math.max(0, Math.floor(Number(rows) || 0));
  const y = Number(top) || 0;
  if (!n || y <= padding) return 0;
  return Math.max(0, Math.min(n - 1, Math.floor((y - padding) / height)));
}

/** Rows for the find bar's match list: each match with the line it sits on and
 *  a short snippet of that line around it. `matches` are [{start, end}]
 *  UTF-16 offsets into `text`, in ascending order. At most `limit` rows are
 *  returned, as { index, line, column, before, match, after }; the snippet
 *  keeps up to `pad` characters of context on each side inside its line, with
 *  an ellipsis where text was cut. */
export function matchRows(text, matches, limit = 8, pad = 40) {
  const s = String(text ?? "");
  const list = Array.isArray(matches) ? matches : [];
  const out = [];
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < list.length && out.length < limit; i++) {
    const m = list[i];
    if (!m || !Number.isFinite(m.start) || m.start < 0) continue;
    while (lineStart <= s.length) {
      const nl = s.indexOf("\n", lineStart);
      if (nl === -1 || nl >= m.start) break;
      line += 1;
      lineStart = nl + 1;
    }
    const end = Number.isFinite(m.end) ? Math.min(s.length, Math.max(m.start, m.end)) : m.start;
    const nl = s.indexOf("\n", lineStart);
    const lineEnd = nl === -1 ? s.length : nl;
    const a = Math.max(lineStart, m.start - pad);
    const b = Math.min(lineEnd, end + pad);
    out.push({
      index: i,
      line,
      column: m.start - lineStart + 1,
      before: (a > lineStart ? "…" : "") + s.slice(a, m.start),
      match: s.slice(m.start, end),
      after: s.slice(end, b) + (b < lineEnd ? "…" : ""),
    });
  }
  return out;
}

/** Paths inside the mod are POSIX; only native commands see backslashes. */
export function toPosix(p) {
  return String(p ?? "").replace(/\\/g, "/");
}

/** Where a dragged editor tab would land (VS Code style).
 *  `groups`: [{ id, tabs: [path, ...] }] in visual order. `bounds`:
 *  { groups: {gid -> rect}, tabBar: {gid -> rect}, tabs: {path -> rect} } in window px.
 *  Returns null (no target), { groupId, mode: "tab", index, lineX } (drop before
 *  tab `index` of that group's tab bar, insertion line at window x `lineX`), or
 *  { groupId, mode: "split", side: "left" | "right" } (drop in the left/right
 *  half of the group's editor area -> split on that side).
 *  A lone tab of a single group dropped on its own editor area is a no-op (null). */
export function dropTarget(groups, bounds, x, y, drag) {
  const gbounds = bounds?.groups ?? {};
  const barBounds = bounds?.tabBar ?? {};
  const tabBounds = bounds?.tabs ?? {};
  for (const g of groups ?? []) {
    const b = gbounds[g.id];
    if (!b) continue;
    if (x < b.x || x > b.x + b.w || y < b.y || y > b.y + b.h) continue;
    const bar = barBounds[g.id];
    const barBottom = bar ? bar.y + bar.h : b.y + 34;
    if (y <= barBottom) {
      let index = g.tabs.length;
      let lineX = null;
      for (let i = 0; i < g.tabs.length; i++) {
        const tb = tabBounds[g.tabs[i]];
        if (!tb) continue;
        if (x < tb.x + tb.w / 2) { index = i; lineX = tb.x - 2; break; }
      }
      if (lineX === null) {
        const last = g.tabs.length ? tabBounds[g.tabs[g.tabs.length - 1]] : null;
        lineX = last ? last.x + last.w + 2 : b.x + 6;
      }
      return { groupId: g.id, mode: "tab", index, lineX };
    }
    if (g.id === drag?.fromGroupId && g.tabs.length <= 1) return null;
    const side = x < b.x + b.w / 2 ? "left" : "right";
    return { groupId: g.id, mode: "split", side };
  }
  return null;
}

/** All non-overlapping occurrences of `query` in `text`, as [{start, end}]
 *  UTF-16 offsets. Plain substring search, case-insensitive unless
 *  options.caseSensitive. Empty query matches nothing. */
export function findMatches(text, query, options = {}) {
  const s = String(text ?? "");
  const q = String(query ?? "");
  if (!q) return [];
  const hay = options.caseSensitive ? s : s.toLowerCase();
  const needle = options.caseSensitive ? q : q.toLowerCase();
  const out = [];
  let from = 0;
  for (;;) {
    const i = hay.indexOf(needle, from);
    if (i < 0) break;
    out.push({ start: i, end: i + needle.length });
    from = i + needle.length;
  }
  return out;
}

/** Index of the first match starting at or after `pos`, wrapping to 0 when
 *  none is; -1 for an empty match list. */
export function findIndexFrom(matches, pos) {
  const list = matches ?? [];
  if (!list.length) return -1;
  const index = list.findIndex((m) => m.start >= pos);
  return index < 0 ? 0 : index;
}

/** Forward-slash Windows paths (drive letter or UNC) become backslash paths.
 *  POSIX paths are returned unchanged. */
export function toNative(p) {
  const s = String(p ?? "");
  if (/^[A-Za-z]:\//.test(s) || s.startsWith("//")) return s.replace(/\//g, "\\");
  return s;
}

/** The folder part of a relative POSIX path; "" for a top-level name. */
export function parentRel(rel) {
  const s = String(rel ?? "");
  const i = s.lastIndexOf("/");
  return i < 0 ? "" : s.slice(0, i);
}

/** Two directory listings are equivalent when they name the same entries with
 *  the same folder flags (in the same order: listDir sorts). A watched save
 *  that only touched contents then skips the re-render. */
export function sameEntries(a, b) {
  const x = Array.isArray(a) ? a : null;
  const y = Array.isArray(b) ? b : null;
  if (!x || !y || x.length !== y.length) return false;
  for (let i = 0; i < x.length; i++) {
    if (x[i]?.name !== y[i]?.name || Boolean(x[i]?.dir) !== Boolean(y[i]?.dir)) return false;
  }
  return true;
}

/** A path reported by watchFolder as POSIX. Windows reports `\\?\` long paths
 *  (`\\?\UNC\srv\share` for network shares); the prefix is dropped so the path
 *  compares equal to the ones the mod builds itself. */
export function watchPathPosix(path) {
  let s = String(path ?? "");
  if (/^\\\\\?\\UNC\\/i.test(s)) s = `\\\\${s.slice(8)}`;
  else if (/^\\\\\?\\/.test(s)) s = s.slice(4);
  return s.replace(/\\/g, "/");
}

/** Directories to re-list after watchFolder reported `paths`: the loaded folder
 *  each changed path sits in, or every loaded folder when a path is the root
 *  itself ("refresh everything"). Paths outside `root` and paths inside a
 *  collapsed folder contribute nothing. `loaded` holds every directory whose
 *  listing is kept ("" = the root); the returned names keep their case. */
export function dirsToRefresh(paths, root, loaded) {
  const rootAbs = watchPathPosix(root).replace(/\/+$/, "").toLowerCase();
  if (!rootAbs) return [];
  const byLower = new Map();
  byLower.set("", "");
  for (const dir of loaded ?? []) {
    const key = String(dir ?? "");
    if (key) byLower.set(key.toLowerCase(), key);
  }
  const out = new Set();
  for (const raw of paths ?? []) {
    const abs = watchPathPosix(raw).replace(/\/+$/, "").toLowerCase();
    if (!abs) continue;
    if (abs === rootAbs) {
      for (const key of byLower.values()) out.add(key);
      continue;
    }
    if (!abs.startsWith(`${rootAbs}/`)) continue;
    const rel = abs.slice(rootAbs.length + 1);
    const slash = rel.lastIndexOf("/");
    const parent = slash < 0 ? "" : rel.slice(0, slash);
    const key = byLower.get(parent.toLowerCase());
    if (key !== undefined) out.add(key);
  }
  return [...out];
}

/** A name typed into "new file", "new folder" or "rename": relative, non-empty,
 *  not absolute, no "." / ".." segment and no Windows-reserved characters.
 *  Returns the normalized relative path, or null when unusable. */
export function cleanChildPath(name) {
  const s = String(name ?? "").replace(/\\/g, "/").trim().replace(/^\.\/+/, "").replace(/\/+$/, "");
  if (!s || /^[A-Za-z]:/.test(s) || s.startsWith("/")) return null;
  const parts = s.split("/").filter(Boolean);
  if (!parts.length) return null;
  for (const part of parts) {
    if (part === "." || part === "..") return null;
    if (/[<>:"|?*\x00-\x1f]/.test(part)) return null;
  }
  return parts.join("/");
}
