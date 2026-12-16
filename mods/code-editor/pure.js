// Pure helpers for the code editor mod. No imports from "herdr" here, so the
// functions stay testable under plain Node.

// Same table as mods/files/main.js:58, so ts/tsx and friends get highlighting.
const LANG = {
  ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", cjs: "js",
  jsonc: "json", toml: "yaml", svelte: "html", vue: "html",
};

/** Editor language for a relative path: known extensions map through LANG,
 *  unknown extensions pass through, no extension (or a dotfile with none) is "txt". */
export function langFor(rel) {
  const name = String(rel ?? "");
  const base = name.slice(name.lastIndexOf("/") + 1);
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

/** Side panel visibility, remembered per space. `state` holds the space and
 *  panel visibility last seen, plus a pending restore ({space, open, until})
 *  while layout() catches up with a run(). `mem` maps a space id to whether
 *  the panel was open there. Returns the layout action to take ("show" |
 *  "hide" | null), the choice to remember ({space, open} | null), and the
 *  next state. The first look at a space keeps its current visibility. */
export function panelStep(state, visible, space, now) {
  const mem = state?.mem ?? {};
  let lastSpace = state?.space ?? null;
  let seen = state?.seen ?? null;
  let pending = state?.pending ?? null;
  let action = null;
  let remember = null;

  if (space) {
    // While a restore is in flight the panel still shows the old visibility:
    // don't read that as the person's choice.
    if (pending && (pending.space !== space || now >= pending.until)) pending = null;
    if (pending && visible !== pending.open) {
      return { action, remember, space: lastSpace, seen, pending };
    }
    if (pending) { pending = null; seen = visible; }

    if (lastSpace !== space) {
      lastSpace = space;
      seen = visible;
      if (!Object.prototype.hasOwnProperty.call(mem, space)) remember = { space, open: visible };
      else if (mem[space] !== visible) {
        action = mem[space] ? "show" : "hide";
        pending = { space, open: mem[space], until: now + 1000 };
      }
    } else if (seen === null) {
      seen = visible;
    } else if (seen !== visible) {
      seen = visible;
      remember = { space, open: visible };
    }
  }
  return { action, remember, space: lastSpace, seen, pending };
}

/** Paths inside the mod are POSIX; only native commands see backslashes. */
export function toPosix(p) {
  return String(p ?? "").replace(/\\/g, "/");
}

/** Forward-slash Windows paths (drive letter or UNC) become backslash paths.
 *  POSIX paths are returned unchanged. */
export function toNative(p) {
  const s = String(p ?? "");
  if (/^[A-Za-z]:\//.test(s) || s.startsWith("//")) return s.replace(/\//g, "\\");
  return s;
}
