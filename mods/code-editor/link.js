// 终端里的 Ctrl-点击：把文件链接变成 code-editor 的打开请求。
// 本文件在 `herdr-app check` 下也会被载入，所以顶层只定义纯函数，不产生任何副作用。
import { layout, openOverlay, run, setShared, shared } from "herdr";
import { pathKind } from "./io.js";
import { isMarkdown, resolveLinkPath } from "./pure.js";

const WRAP_PAIRS = { "(": ")", "[": "]", "{": "}", '"': '"', "'": "'" };

// 去掉成对包裹字符，例如 `"(src/a.js)"` -> `src/a.js`。
function unwrap(text) {
  let s = text.trim();
  for (;;) {
    const open = s[0];
    if (open && WRAP_PAIRS[open] && s.length >= 2 && s[s.length - 1] === WRAP_PAIRS[open]) {
      s = s.slice(1, -1).trim();
      continue;
    }
    return s;
  }
}

// 从 raw 文本里取得路径与可选的 :line[:col]；无法解析时返回 null。
function parseRaw(raw) {
  if (typeof raw !== "string") return null;
  let s = unwrap(raw);
  s = s.replace(/[:,.\s]+$/, "");
  if (!s) return null;
  // file:、http: 之类交给别的 handler，避免把 URI 当成 Windows 路径。
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) return null;

  let line;
  let column;
  const suffix = s.match(/:(\d+)(?::(\d+))?$/);
  if (suffix) {
    line = Number(suffix[1]);
    column = suffix[2] ? Number(suffix[2]) : undefined;
    s = s.slice(0, suffix.index);
    if (!s) return null;
  }
  return { path: s, line, column };
}

function isAbsolutePath(p) {
  return p.startsWith("/") || /^[A-Za-z]:\//.test(p) || /^[A-Za-z]:$/.test(p);
}

// 分隔符统一为 `/`，消掉 `.`/`..`；Windows 盘符与 UNC 前缀保留。
function normalizePath(p) {
  let s = p.replace(/\\/g, "/");
  let drive = "";
  const m = /^([A-Za-z]:)/.exec(s);
  if (m) {
    drive = m[1];
    s = s.slice(2);
  }
  const unc = !drive && s.startsWith("//");
  const absolute = Boolean(drive) || s.startsWith("/");
  const parts = [];
  for (const part of s.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (parts.length && parts[parts.length - 1] !== "..") parts.pop();
      else if (!absolute) parts.push("..");
      continue;
    }
    parts.push(part);
  }
  const joined = parts.join("/");
  if (drive) return `${drive}/${joined}`;
  if (unc) return `//${joined}`;
  if (absolute) return `/${joined}`;
  return joined;
}

function toAbsolute(cwd, rawPath) {
  const p = rawPath.replace(/\\/g, "/");
  if (isAbsolutePath(p)) return normalizePath(p);
  if (!cwd) return null;
  return normalizePath(`${cwd.replace(/\\/g, "/")}/${p}`);
}

function directoryOf(path) {
  const p = normalizePath(String(path ?? ""));
  const at = p.lastIndexOf("/");
  if (at < 0) return "";
  return at === 0 ? "/" : p.slice(0, at);
}

// 只有相同 space / 机器才允许回退到编辑器上下文，避免把另一工作区的同名文件打开。
function editorLinkContext(source) {
  try {
    const state = shared("code-editor.state");
    if (!state || typeof state !== "object") return {};
    if ((state.on ?? null) !== (source?.machine ?? null)) return {};
    if (source?.space && state.space && source.space !== state.space) return {};
    const root = typeof state.root === "string" && state.root ? state.root : null;
    const gi = Number.isInteger(state.activeGroup) ? state.activeGroup : 0;
    const group = Array.isArray(state.groups) ? state.groups[gi] : null;
    const ai = Number.isInteger(group?.active) ? group.active : 0;
    const tab = Array.isArray(group?.tabs) ? group.tabs[ai] : null;
    let documentDir = null;
    if (tab && isMarkdown(tab.path)) {
      const doc = isAbsolutePath(tab.path) ? tab.path : (root ? toAbsolute(root, tab.path) : null);
      if (doc) documentDir = directoryOf(doc);
    }
    return { root, documentDir };
  } catch {
    return {};
  }
}

// §8.7：绝对路径直接用；相对路径先拼 cwd。首选路径不存在时，再按当前
// 工作区根目录、当前 Markdown 文档目录尝试；都不存在才保留首选路径报错。
async function resolveClick(cwd, link, context = {}, on = null) {
  let rawPath;
  let line;
  let column;
  if (link.path != null) {
    rawPath = link.path;
    line = link.line;
    column = link.column;
  } else {
    const parsed = parseRaw(link.raw);
    if (!parsed) return null;
    rawPath = parsed.path;
    line = link.line ?? parsed.line;
    column = link.column ?? parsed.column;
  }
  if (!rawPath) return null;
  const bases = isAbsolutePath(rawPath)
    ? [null]
    : [...new Set([cwd, context.root, context.documentDir].filter(Boolean))];
  const candidates = bases.map((base) => toAbsolute(base, rawPath)).filter(Boolean);
  const abs = await resolveLinkPath(candidates, (candidate) => pathKind(candidate, on));
  return abs ? { abs, line: line ?? null, column: column ?? null } : null;
}

// 在布局树里找到本 mod 的 block，以及它所在的 stack 与祖先 id。
function findLayoutBlock(node, modName, stack = null) {
  if (!node || typeof node !== "object") return null;
  if (node.type === "block" && node.content?.mod === modName) {
    return { block: node.id, stack, ancestors: [] };
  }
  if (node.type === "stack") {
    for (const child of node.children || []) {
      const hit = findLayoutBlock(child, modName, node.id);
      if (hit) {
        hit.ancestors.push(node.id);
        return hit;
      }
    }
  } else {
    for (const child of node.children || []) {
      const hit = findLayoutBlock(child, modName, stack);
      if (hit) {
        hit.ancestors.push(node.id);
        return hit;
      }
    }
  }
  return null;
}

// 侧栏优先：显示 panel、选中 stack 里的 code-editor。找不到布局块才回退到浮窗。
function present() {
  let tree = null;
  try { tree = layout(); } catch {}
  const target = tree ? findLayoutBlock(tree, "code-editor") : null;
  if (!target) return false;
  for (const id of [...target.ancestors].reverse()) {
    if (id && (!tree || id !== tree.id)) {
      try { run("layout.show", { id }); } catch {}
    }
  }
  if (target.stack) {
    try { run("layout.select", { stack: target.stack, child: target.block }); } catch {}
  }
  try { run("layout.show", { id: target.block }); } catch {}
  return true;
}

export async function handleLink(click) {
  if (click?.link?.kind !== "file") return "pass";
  const source = click.source ?? {};
  const target = await resolveClick(source.cwd ?? null, click.link, editorLinkContext(source), source.machine ?? null);
  if (!target) return "pass";
  setShared("code-editor.request", {
    path: target.abs,
    line: target.line,
    column: target.column,
    at: Date.now(),
  });
  if (!present()) {
    openOverlay({
      mod: "code-editor",
      props: { overlay: true },
      kind: "window",
      key: "code-editor",
      keep: true,
      width: 0.82,
      height: 0.78,
      frame: "none",
    });
  }
  return "handled";
}
