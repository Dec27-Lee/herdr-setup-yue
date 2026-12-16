// code-editor 的 View：状态机、布局装配、保存/冲突/外部变更。
// 数据在 shared("code-editor.state")，localStorage 只是重启镜像；EditorState 只在事件/回调里创建。
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { writeFile } from "fs/promises";
import {
  appHome, checking, closeOverlay, focused, home, layout, notify, openOverlay, panes, props, run,
  setShared, shared, spaces, theme, watchFolder, window,
} from "herdr";
import * as io from "./io.js";
import { fuzzyScore, isMarkdown, lineOffset, panelStep, toPosix } from "./pure.js";
import { renderTree, rowIndex } from "./tree.js";
import { renderTabs } from "./tabs.js";
import { createEditor, renderEditor } from "./editorpane.js";
import { handleLink } from "./link.js";

const STATE_KEY = "code-editor.state";
const REQUEST_KEY = "code-editor.request";
const STORE_KEY = "code-editor.state.v1";
// 侧栏显隐按 space 记忆；与页签状态分开存，避免持久化节奏互相影响。
const PANEL_KEY = "code-editor.panels";
const PANEL_STORE = "code-editor.panels.v1";
const MAX_DRAFT = 400000;
const DEFAULT_TREE_WIDTH = 240;

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const isAbsolutePath = (p) => /^[A-Za-z]:[\\/]/.test(p) || /^[A-Za-z]:$/.test(p) || String(p).startsWith("/");

function baseName(path) {
  const parts = String(path ?? "").split("/");
  return parts[parts.length - 1] || String(path ?? "");
}

function joinAbs(root, rel) {
  const r = String(root ?? "").replace(/\/+$/, "");
  const x = String(rel ?? "").replace(/^\/+/, "");
  if (!r) return String(root ?? "").startsWith("/") ? `/${x}` : x;
  return `${r}/${x}`;
}

// 1-based line/column for a UTF-16 offset. Large files skip the scan.
function lineColumn(text, offset) {
  const s = String(text ?? "");
  if (s.length > 200000) return null;
  const off = clamp(Number(offset) || 0, 0, s.length);
  let line = 1;
  let column = 1;
  for (let i = 0; i < off; i++) {
    if (s.charCodeAt(i) === 10) {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
  }
  return { line, column };
}

function location() {
  const space = spaces().find((s) => s.active);
  const f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  // 切换 space 后 focused() 可能还指向旧 space 的 pane；此时直接从新 space 自己的
  // tabs/panes 结构里取 cwd，避免先按旧目录重置一次、再按新目录重置一次。
  let stableCwd = null;
  if (space) {
    const tabs = space.tabs ?? [];
    const tab = tabs.find((t) => t.active) ?? tabs[0];
    for (const term of tab?.terminals ?? []) {
      const p = term?.pane ? panes().find((x) => x.pane === term.pane) : null;
      if (p?.cwd) { stableCwd = p.cwd; break; }
    }
  }
  // 焦点在 mod/浮层上时 focused() 没有 pane/cwd；不能用 space.folder 冒充 cwd，
  // 否则点一下侧栏就会把根目录切回 space 的默认文件夹、清空页签。
  return { cwd: pane?.cwd || f?.cwd || null, stableCwd, folder: space?.folder ?? null, on, space: space?.id };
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

function findLayoutNode(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children || []) {
    const hit = findLayoutNode(child, id);
    if (hit) return hit;
  }
  return null;
}

export default class CodeEditor extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    // 文件树的滚动位置：定位到某行时用它滚动过去。
    this.treeScroll = ScrollHandle.new();
    const saved = this.loadState();
    this.space = saved.space;
    this.root = saved.root;
    this.on = saved.on;
    this.tabs = saved.tabs;
    this.active = saved.tabs.length ? clamp(saved.active, 0, saved.tabs.length - 1) : -1;
    this.treeWidth = saved.treeWidth;
    this.drafts = { ...saved.drafts };
    this.dirty = new Set(Object.keys(this.drafts));
    this.lastRequest = saved.lastRequest;
    this.requestSeen = saved.lastRequest;
    try { this.selftestSeen = Number(shared("code-editor.selftest.run")?.at) || 0; } catch { this.selftestSeen = 0; }
    try { this.linkTestSeen = Number(shared("code-editor.linktest.run")?.at) || 0; } catch { this.linkTestSeen = 0; }
    this.expected = new Map();
    this.diskTexts = new Map();
    this.cursors = new Map();
    this.conflicts = new Set();
    this.truncated = new Set();
    this.entries = new Map();
    this.folders = new Set();
    this.marks = {};
    this.loading = false;
    this.loadStartedAt = 0;
    this.loadTries = 0;
    this.expand = null;
    this.rootLoaded = false;
    this.workspaceCache = new Map();
    this.treeEpoch = 0;
    this.limited = false;
    this.error = null;
    this.editor = null;
    this.editorRel = null;
    this.status = { kind: "clean" };
    this.quickInput = null;
    this.quickOpen = false;
    this.quickQuery = "";
    this.quickResults = [];
    this.quickIndex = 0;
    this.quickFiles = null;
    this.quickLoading = false;
    this.closeConfirm = null;
    this.othersConfirm = null;
    this.drag = null;
    this.watch = null;
    this.watchRoot = null;
    this.persistTimer = false;
    this.windowActive = window()?.active !== false;
    // 右键菜单经 shared 桥接：菜单 mod 写 {action, index, mode, at}，
    // 本 mod 在定时器里取出执行（render 期间不能有副作用）。
    try { this.menuSeen = Number(shared("code-editor.menu")?.at) || 0; } catch { this.menuSeen = 0; }
    this.menuConfirm = null;
    this.reveal = null;
    // 侧栏显隐按 space 记忆：panelMem 存每个 space 的选择，panel 是上次看到的布局状态。
    this.panelMem = this.loadPanelMem();
    this.panel = { space: null, seen: null, pending: null };

    if (checking()) {
      // check 也会渲染；这里不启动异步任务，避免 check 退出时留下 stranded task。
      return;
    }

    // 把上次退出时的页签/草稿登记为该 workspace 的初始缓存，重启后切走再切回也能还原。
    if (this.root && this.tabs.length) {
      const key = this.workspaceKey();
      if (key) this.workspaceCache.set(key, this.snapshot());
    }
    this.refreshIfDue(cx);
    if (this.tabs.length && this.active >= 0) this.restoreActive(cx);
    if (this.root && this.on == null && this.entries.size === 0 && !this.loading) this.loadRoot(cx);
    cx.timer.every(400, (cx) => {
      this.refreshIfDue(cx);
      this.syncPanel();
      this.pollRequest(cx); this.pollSelfTest(cx); this.pollLinkTest(cx); this.pollLoadWatchdog(cx);
      this.pollReveal(cx);
    });
    // 页签右键菜单的动作要立刻生效，用更短的轮询间隔。
    cx.timer.every(120, (cx) => this.pollMenu(cx));
    cx.timer.every(10000, (cx) => { this.pollOpenFiles(cx); });
    cx.timer.after(150, () => {
      if (this.editor) this.editor.focus();
      else this.handle.focus();
    });
    if (props()?.selftest === true || props()?.selftest === "true") {
      try { setShared("code-editor.selftest.debug", { props: props(), at: Date.now() }); } catch {}
      cx.spawn(async () => { await this.selfTest(); });
    }
  }

  loadState() {
    const empty = {
      v: 1, space: null, root: null, on: null, tabs: [], active: -1,
      drafts: {}, treeWidth: DEFAULT_TREE_WIDTH, lastRequest: 0,
    };
    let s = null;
    try { s = shared(STATE_KEY); } catch {}
    if (!s || typeof s !== "object") {
      try {
        const raw = localStorage.getItem(STORE_KEY);
        if (raw) s = JSON.parse(raw);
      } catch {}
    }
    if (!s || typeof s !== "object" || s.v !== 1) return empty;
    const tabs = Array.isArray(s.tabs)
      ? s.tabs.filter((t) => t && typeof t.path === "string")
        .map((t) => ({
          path: toPosix(t.path),
          line: t.line ?? null,
          column: t.column ?? null,
          mode: t.mode === "preview" ? "preview" : "source",
        }))
      : [];
    const drafts = {};
    if (s.drafts && typeof s.drafts === "object") {
      for (const [key, value] of Object.entries(s.drafts)) {
        if (typeof value === "string") drafts[toPosix(key)] = value.slice(0, MAX_DRAFT);
      }
    }
    return {
      v: 1,
      space: s.space ?? null,
      root: s.root ? toPosix(s.root) : null,
      on: s.on ?? null,
      tabs,
      active: tabs.length ? clamp(Number.isInteger(s.active) ? s.active : 0, 0, tabs.length - 1) : -1,
      drafts,
      treeWidth: clamp(Number(s.treeWidth) || DEFAULT_TREE_WIDTH, 160, 520),
      lastRequest: Number(s.lastRequest) || 0,
    };
  }

  persistState() {
    const drafts = {};
    for (const rel of this.dirty) {
      const text = this.drafts[rel];
      if (typeof text === "string") drafts[rel] = text.slice(0, MAX_DRAFT);
    }
    const state = {
      v: 1,
      space: this.space ?? null,
      root: this.root ? toPosix(this.root) : null,
      on: this.on ?? null,
      tabs: this.tabs.map((t) => ({
        path: toPosix(t.path),
        line: t.line ?? null,
        column: t.column ?? null,
        mode: t.mode === "preview" ? "preview" : "source",
      })),
      active: this.active,
      drafts,
      treeWidth: Math.round(this.treeWidth),
      lastRequest: this.lastRequest,
    };
    this.state = state;
    try { setShared(STATE_KEY, state); } catch {}
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch {}
  }

  loadPanelMem() {
    let s = null;
    try { s = shared(PANEL_KEY); } catch {}
    if (!s || typeof s !== "object" || Array.isArray(s)) {
      try { s = JSON.parse(localStorage.getItem(PANEL_STORE) ?? "null"); } catch {}
    }
    const out = {};
    if (s && typeof s === "object" && !Array.isArray(s)) {
      for (const [space, open] of Object.entries(s)) {
        if (typeof open === "boolean") out[space] = open;
      }
    }
    return out;
  }

  persistPanels() {
    try { setShared(PANEL_KEY, this.panelMem); } catch {}
    try { localStorage.setItem(PANEL_STORE, JSON.stringify(this.panelMem)); } catch {}
  }

  schedulePersist(cx) {
    if (this.persistTimer) return;
    this.persistTimer = true;
    cx.timer.after(500, () => {
      this.persistTimer = false;
      this.persistState();
    });
  }

  refreshIfDue(cx) {
    const loc = location();
    // 启动初期 core 还没给出 space/focused，不能把 null 当成“换了目录”。
    if (!loc.space && !loc.cwd) return;
    const on = loc.on ?? null;
    const space = loc.space ?? null;
    // 切换 space 时 focused() 可能滞后；优先用新 space 自己的 pane cwd。
    const rawCwd = space !== this.space && loc.stableCwd ? loc.stableCwd : loc.cwd;
    const cwd = rawCwd ? toPosix(rawCwd) : null;
    // 焦点在 mod 上（cwd 为 null）且 space 没变：保持现有 root，避免反复重置。
    if (!cwd && space === this.space) return;
    // 切到新 space 但焦点还没落到终端时，用该 space 的默认文件夹起步。
    const nextRoot = cwd ?? (loc.folder ? toPosix(loc.folder) : null);
    if (space === this.space && nextRoot === this.root && on === this.on) return;
    // 更新字段前先保存旧 workspace 的快照（key 还是旧 space/root）。
    this.releaseEditor();
    this.saveWorkspace();
    this.space = space;
    this.root = nextRoot;
    this.on = on;
    this.resetWorkspace(cx);
  }

  // 侧栏显隐按 space 记忆：切到某 space 时恢复它的选择，手动开关后记录。
  // panel 隐藏时这个 View 不渲染，但定时器仍在跑，所以 timer 和 render 都调用这里。
  syncPanel() {
    // overlay 里打开的副本不拥有布局里的侧栏。
    if (props()?.overlay) return;
    const tree = layout();
    const target = tree ? findLayoutBlock(tree, "code-editor") : null;
    if (!target || !target.ancestors.includes("panel")) return;
    const node = findLayoutNode(tree, "panel");
    if (!node) return;
    const space = spaces().find((s) => s.active)?.id ?? null;
    const visible = node.hidden !== true;
    const step = panelStep({ ...this.panel, mem: this.panelMem }, visible, space, Date.now());
    if (step.remember) {
      this.panelMem[step.remember.space] = step.remember.open;
      this.persistPanels();
    }
    if (step.action === "show") run("layout.show", { id: "panel" });
    else if (step.action === "hide") run("layout.hide", { id: "panel" });
    this.panel = { space: step.space, seen: step.seen, pending: step.pending };
  }

  workspaceKey(space = this.space, on = this.on, root = this.root) {
    if (!root) return null;
    return `${space ?? ""}|${on ?? ""}|${toPosix(root).toLowerCase()}`;
  }

  snapshot() {
    return {
      entries: new Map(this.entries),
      folders: new Set(this.folders),
      marks: this.marks,
      limited: this.limited,
      error: this.error,
      tabs: this.tabs.map((tab) => ({ ...tab })),
      active: this.active,
      drafts: { ...this.drafts },
      diskTexts: new Map(this.diskTexts),
      cursors: new Map(this.cursors),
      loaded: this.rootLoaded,
      savedAt: Date.now(),
    };
  }

  // 切走时把整棵工作区状态存进内存缓存，切回时立即还原（树、展开项、页签、草稿、已读文本）。
  saveWorkspace() {
    if (this.on) return;
    const key = this.workspaceKey();
    if (!key || (!this.rootLoaded && this.entries.size === 0)) return;
    this.workspaceCache.set(key, this.snapshot());
    if (this.workspaceCache.size > 8) {
      const oldest = [...this.workspaceCache.entries()].sort((a, b) => a[1].savedAt - b[1].savedAt)[0];
      if (oldest) this.workspaceCache.delete(oldest[0]);
    }
  }

  restoreWorkspace(cx) {
    if (this.on) return false;
    const key = this.workspaceKey();
    const snap = key ? this.workspaceCache.get(key) : null;
    if (!snap) return false;
    this.tabs = snap.tabs.map((tab) => ({ ...tab }));
    this.active = this.tabs.length ? clamp(snap.active, 0, this.tabs.length - 1) : -1;
    this.drafts = { ...snap.drafts };
    this.dirty = new Set(Object.keys(this.drafts));
    this.diskTexts = new Map(snap.diskTexts);
    this.cursors = new Map(snap.cursors);
    const rel = this.activeRel();
    const disk = rel ? this.diskTexts.get(rel) : undefined;
    if (rel && disk !== undefined) {
      // 已读过的文件直接用缓存文本立即显示，不必等磁盘读取。
      this.createEditorFor(rel, disk);
      if (!this.expected.has(rel)) this.expected.set(rel, disk);
      this.status = this.dirty.has(rel) ? { kind: "dirty" } : { kind: "clean" };
    } else if (rel) {
      this.restoreActive(cx);
    }
    // 整行集合在同一帧内从 A 换成 B 时，GPUI 会按位置配对旧/新行并拒绝重渲染
    // （“on_mouse_up handlers changed”）。行容器的 id 带 epoch（见 tree.js），
    // resetWorkspace 时 epoch 递增，整棵子树被当作删除+新建，不做位置配对。
    this.entries = new Map(snap.entries);
    this.folders = new Set(snap.folders);
    this.marks = snap.marks;
    this.limited = snap.limited;
    if (snap.error && !this.error) this.error = snap.error;
    this.rootLoaded = snap.loaded || this.entries.size > 0;
    return true;
  }

  resetWorkspace(cx) {
    this.releaseEditor();
    this.tabs = [];
    this.active = -1;
    this.drafts = {};
    this.dirty.clear();
    this.expected.clear();
    this.diskTexts.clear();
    this.cursors.clear();
    this.conflicts.clear();
    this.truncated.clear();
    this.entries = new Map();
    this.folders = new Set();
    this.marks = {};
    this.loading = false;
    this.loadStartedAt = 0;
    this.loadTries = 0;
    this.rootLoaded = false;
    this.limited = false;
    this.error = null;
    this.status = { kind: "clean" };
    this.closeConfirm = null;
    this.othersConfirm = null;
    this.quickOpen = false;
    this.quickFiles = null;
    this.watch?.pending?.cancel();
    this.watch = null;
    this.watchRoot = null;
    // 行容器 id 带 epoch：每次换 workspace 递增，让 GPUI 整棵重建树而不是按位置配对。
    this.treeEpoch = (this.treeEpoch ?? 0) + 1;
    // 缓存命中时立即还原上一切走时的树/页签，随后 loadRoot 静默刷新。
    this.restoreWorkspace(cx);
    this.persistState();
    if (!this.on && this.root) this.loadRoot(cx);
    // 树滚动位置属于实例而非工作区：不重置的话，从大目录切到小目录会停在
    // 旧偏移处，看到一片空白（内容比偏移短）。换工作区时回到顶部。
    cx.timer.after(60, (tcx) => {
      try { this.treeScroll.scroll_to_item(0); } catch {}
      tcx.notify();
    });
    cx.notify();
  }

  loadRoot(cx) {
    if (!this.root || this.on) return;
    const root = this.root;
    // 代际计数：切 space 时 refreshIfDue 可能连续触发两次（先 space.folder、后聚焦 pane 的 cwd），
    // 只有最新一代真正发起目录列举，旧的作废，避免堆叠请求把加载拖到十几秒。
    const gen = (this.loadGen = (this.loadGen || 0) + 1);
    this.loading = true;
    this.loadStartedAt = Date.now();
    this.error = null;
    cx.notify();
    // 每个回调只用自己参数里的 cx：拿外部 cx 延迟使用会失效并让 spawn 永久挂起。
    cx.timer.after(120, (tcx) => {
      if (this.loadGen !== gen || this.root !== root) return;
      tcx.spawn(async (scx) => {
        let listed;
        try {
          listed = await io.listDir(root, "");
        } catch (error) {
          listed = { entries: [], truncated: false, error: String(error?.message ?? error) };
        }
        if (this.loadGen !== gen || this.root !== root) return;
        this.entries.set("", listed.entries);
        this.limited = listed.truncated;
        this.error = listed.error;
        this.loading = false;
        this.loadStartedAt = 0;
        this.loadTries = 0;
        this.rootLoaded = true;
        scx.notify();
        const git = await io.gitMarks(root);
        if (this.loadGen !== gen || this.root !== root) return;
        this.marks = git.marks || {};
        scx.notify();
        this.startWatch(scx);
      });
    });
  }

  toggleFolder(rel, cx) {
    if (!this.root || this.on) return;
    if (this.folders.has(rel)) {
      for (const folder of [...this.folders]) {
        if (folder === rel || folder.startsWith(`${rel}/`)) {
          this.folders.delete(folder);
          this.entries.delete(folder);
        }
      }
      cx.notify();
      return;
    }
    this.folders.add(rel);
    if (this.entries.has(rel)) {
      cx.notify();
      return;
    }
    const root = this.root;
    this.loading = true;
    this.expand = { rel, at: Date.now() };
    cx.notify();
    // 先用 timer 跳出点击回调的同步栈，再 spawn 执行子进程；
    // timer 回调用自己的 tcx，spawn 的 cx 来自参数——外部 cx 延迟使用会失效。
    cx.timer.after(0, (tcx) => {
      tcx.spawn(async (scx) => {
        const listed = await io.listDir(root, rel);
        if (this.expand?.rel === rel) this.expand = null;
        if (this.root !== root || !this.folders.has(rel)) return;
        this.entries.set(rel, listed.entries);
        if (listed.truncated) this.limited = true;
        if (listed.error) this.error = listed.error;
        this.loading = false;
        scx.notify();
      });
    });
  }

  rootFor(rel) {
    return isAbsolutePath(rel) ? "" : (this.root ?? "");
  }

  absOf(rel) {
    return isAbsolutePath(rel) ? toPosix(rel) : joinAbs(this.root ?? "", rel);
  }

  relFor(abs) {
    const a = toPosix(abs);
    const root = this.root ? toPosix(this.root).replace(/\/+$/, "") : null;
    if (root) {
      const lowerRoot = root.toLowerCase();
      const lowerA = a.toLowerCase();
      if (lowerA === lowerRoot) return "";
      if (lowerA.startsWith(`${lowerRoot}/`)) return a.slice(root.length + 1);
    }
    return a;
  }

  activeRel() {
    return this.tabs[this.active]?.path ?? null;
  }

  releaseEditor() {
    if (this.editor) {
      const rel = this.editorRel;
      try {
        if (rel) this.cursors.set(rel, this.editor.selected_range().start);
        if (rel && (this.dirty.has(rel) || this.drafts[rel] !== undefined)) {
          const value = this.editor.value();
          this.drafts[rel] = value.length > MAX_DRAFT ? value.slice(0, MAX_DRAFT) : value;
        }
      } catch {}
      try { this.editor.release(); } catch {}
    }
    this.editor = null;
    this.editorRel = null;
  }

  createEditorFor(rel, diskText) {
    this.releaseEditor();
    let text = this.drafts[rel] ?? diskText ?? "";
    if (text.length > MAX_DRAFT) {
      text = text.slice(0, MAX_DRAFT);
      this.truncated.add(rel);
      this.status = { kind: "error", message: "文件过大，已截断，无法保存" };
    } else {
      this.truncated.delete(rel);
    }
    this.editor = createEditor(text, rel);
    this.editorRel = rel;
    const cursor = this.cursors.get(rel);
    if (cursor != null) {
      try {
        const offset = clamp(cursor, 0, this.editor.value().length);
        this.editor.set_selected_range({ start: offset, end: offset });
      } catch {}
    }
    this.editor.on("change", (_event, cx) => this.onEditorChange(rel, cx));
  }

  onEditorChange(rel, cx) {
    const wasDirty = this.dirty.has(rel);
    this.dirty.add(rel);
    try {
      const value = this.editor.value();
      this.drafts[rel] = value.length > MAX_DRAFT ? value.slice(0, MAX_DRAFT) : value;
    } catch {}
    if (!wasDirty) this.status = { kind: "dirty" };
    this.schedulePersist(cx);
    cx.notify();
  }

  async restoreActive(cx) {
    const rel = this.activeRel();
    if (!rel || this.on) return;
    const root = this.rootFor(rel);
    const read = await io.readText(root, rel);
    if (this.activeRel() !== rel) return;
    if (read.error) {
      this.status = { kind: "error", message: read.error };
      cx.notify();
      return;
    }
    this.diskTexts.set(rel, read.text);
    if (!this.expected.has(rel)) this.expected.set(rel, read.text);
    this.createEditorFor(rel, read.text);
    this.status = this.conflicts.has(rel)
      ? { kind: "conflict", message: "外部已修改，未保存；请选择重新加载或覆盖保存" }
      : { kind: this.dirty.has(rel) ? "dirty" : "clean" };
    cx.notify();
  }

  activate(index, cx) {
    if (index < 0 || index >= this.tabs.length) return;
    if (index === this.active && this.editor) return;
    this.releaseEditor();
    this.active = index;
    const rel = this.tabs[index].path;
    const disk = this.diskTexts.get(rel);
    if (disk !== undefined) {
      this.createEditorFor(rel, disk);
      this.status = this.conflicts.has(rel)
        ? { kind: "conflict", message: "外部已修改，未保存；请选择重新加载或覆盖保存" }
        : { kind: this.dirty.has(rel) ? "dirty" : "clean" };
      this.persistState();
      if (this.editor) this.editor.focus();
      cx.notify();
      return;
    }
    const root = this.rootFor(rel);
    cx.spawn(async (cx) => {
      const read = await io.readText(root, rel);
      if (this.activeRel() !== rel) return;
      if (read.error) {
        this.status = { kind: "error", message: read.error };
        cx.notify();
        return;
      }
      this.diskTexts.set(rel, read.text);
      if (!this.expected.has(rel)) this.expected.set(rel, read.text);
      this.createEditorFor(rel, read.text);
      this.status = this.conflicts.has(rel)
        ? { kind: "conflict", message: "外部已修改，未保存；请选择重新加载或覆盖保存" }
        : { kind: this.dirty.has(rel) ? "dirty" : "clean" };
      this.persistState();
      if (this.editor) this.editor.focus();
      cx.notify();
    });
  }

  async openFile(rel, line, column, cx) {
    const path = toPosix(rel ?? "");
    if (!path) return;
    if (this.on != null) {
      this.status = { kind: "error", message: "远端空间暂不支持编辑" };
      cx.notify();
      return;
    }
    const existing = this.tabs.findIndex((t) => t.path === path);
    if (existing >= 0) {
      // 跳到某一行时预览模式下看不到编辑器，先切回源码。
      if (line != null && this.tabs[existing].mode === "preview") this.tabs[existing].mode = "source";
      this.activate(existing, cx);
      if (line != null) this.locate(line, column);
      return;
    }
    const root = this.rootFor(path);
    const read = await io.readText(root, path);
    if (read.error) {
      this.status = { kind: "error", message: read.error };
      notify({ title: "无法打开文件", body: `${path}: ${read.error}`, level: "error" });
      cx.notify();
      return;
    }
    const duplicate = this.tabs.findIndex((t) => t.path === path);
    if (duplicate >= 0) {
      this.activate(duplicate, cx);
      if (line != null) this.locate(line, column);
      return;
    }
    this.expected.set(path, read.text);
    this.diskTexts.set(path, read.text);
    this.tabs.push({ path, line: line ?? null, column: column ?? null, mode: "source" });
    this.active = this.tabs.length - 1;
    this.createEditorFor(path, read.text);
    this.persistState();
    if (line != null) this.locate(line, column);
    else if (this.editor) this.editor.focus();
    cx.notify();
  }

  locate(line, column) {
    if (!this.editor || line == null) return;
    const text = this.editor.value();
    let start = lineOffset(text, line);
    if (column != null && column > 0) {
      let end = text.indexOf("\n", start);
      if (end < 0) end = text.length;
      start += Math.min(column - 1, Math.max(0, end - start));
    }
    this.editor.set_selected_range({ start, end: start });
    this.editor.focus();
    const tab = this.tabs[this.active];
    if (tab) {
      tab.line = line;
      tab.column = column ?? null;
    }
  }

  async saveCurrent(cx) {
    const rel = this.activeRel();
    const editor = this.editor;
    if (!rel || !editor) return;
    if (this.on != null) {
      this.status = { kind: "error", message: "远端空间暂不支持编辑" };
      cx.notify();
      return;
    }
    if (this.truncated.has(rel)) {
      this.status = { kind: "error", message: "文件过大，已截断，无法保存" };
      cx.notify();
      return;
    }
    try { editor.blur(); } catch {}
    const text = editor.value();
    const expected = this.expected.get(rel) ?? null;
    this.status = { kind: "saving" };
    cx.notify();
    const started = Date.now();
    const saved = await io.saveText(this.rootFor(rel), rel, text, expected);
    if (saved.ok) {
      this.expected.set(rel, text);
      this.diskTexts.set(rel, text);
      delete this.drafts[rel];
      this.dirty.delete(rel);
      this.conflicts.delete(rel);
      this.status = { kind: "clean" };
      this.persistState();
      if (Date.now() - started > 200) notify({ title: "已保存", body: rel, level: "success" });
      if (this.editor) this.editor.focus();
    } else if (saved.reason === "conflict") {
      this.conflicts.add(rel);
      this.status = { kind: "conflict", message: "外部已修改，未保存；请选择重新加载或覆盖保存" };
    } else {
      this.status = { kind: "error", message: saved.message || "保存失败" };
    }
    cx.notify();
  }

  async reloadCurrent(cx) {
    const rel = this.activeRel();
    if (!rel) {
      // 无页签时，「重新加载」重载文件树（加载卡住后的手动重试入口）。
      if (this.root && this.on == null && !this.loading) this.loadRoot(cx);
      return;
    }
    const read = await io.readText(this.rootFor(rel), rel);
    if (rel !== this.activeRel()) return;
    if (read.error) {
      this.status = { kind: "error", message: read.error };
      cx.notify();
      return;
    }
    this.expected.set(rel, read.text);
    this.diskTexts.set(rel, read.text);
    delete this.drafts[rel];
    this.dirty.delete(rel);
    this.conflicts.delete(rel);
    this.createEditorFor(rel, read.text);
    this.status = { kind: "clean" };
    this.persistState();
    if (this.editor) this.editor.focus();
    cx.notify();
  }

  async overwriteCurrent(cx) {
    const rel = this.activeRel();
    const editor = this.editor;
    if (!rel || !editor) return;
    const fresh = await io.readText(this.rootFor(rel), rel);
    if (rel !== this.activeRel()) return;
    if (fresh.error) {
      this.status = { kind: "error", message: fresh.error };
      cx.notify();
      return;
    }
    const text = editor.value();
    this.status = { kind: "saving" };
    cx.notify();
    const saved = await io.saveText(this.rootFor(rel), rel, text, fresh.text);
    if (saved.ok) {
      this.expected.set(rel, text);
      this.diskTexts.set(rel, text);
      delete this.drafts[rel];
      this.dirty.delete(rel);
      this.conflicts.delete(rel);
      this.status = { kind: "clean" };
      this.persistState();
      if (this.editor) this.editor.focus();
    } else if (saved.reason === "conflict") {
      this.conflicts.add(rel);
      this.status = { kind: "conflict", message: "文件仍被修改，请重新加载后再试" };
    } else {
      this.status = { kind: "error", message: saved.message || "保存失败" };
    }
    cx.notify();
  }

  closeTab(index, cx) {
    const tab = this.tabs[index];
    if (!tab) return;
    const rel = tab.path;
    const isDirty = this.dirty.has(rel) || this.drafts[rel] !== undefined;
    if (isDirty) {
      const now = Date.now();
      if (!this.closeConfirm || this.closeConfirm.rel !== rel || now - this.closeConfirm.at > 2000) {
        this.closeConfirm = { rel, at: now };
        this.status = { kind: "dirty", message: "再次点击关闭以丢弃未保存的修改" };
        cx.notify();
        return;
      }
    }
    this.closeConfirm = null;
    if (index === this.active) this.releaseEditor();
    this.tabs.splice(index, 1);
    this.dirty.delete(rel);
    delete this.drafts[rel];
    this.expected.delete(rel);
    this.diskTexts.delete(rel);
    this.cursors.delete(rel);
    this.conflicts.delete(rel);
    this.truncated.delete(rel);
    if (this.active > index) this.active -= 1;
    else if (this.active === index) this.active = Math.min(index, this.tabs.length - 1);
    if (this.active < 0) this.active = this.tabs.length ? 0 : -1;
    if (this.active >= 0) this.activate(this.active, cx);
    else {
      this.editor = null;
      this.status = { kind: "clean" };
    }
    this.persistState();
    cx.notify();
  }

  closeOthers(index, cx) {
    const keep = this.tabs[index];
    if (!keep) return;
    const removed = this.tabs.filter((_, i) => i !== index);
    const dirty = removed.some((t) => this.dirty.has(t.path) || this.drafts[t.path] !== undefined);
    if (dirty) {
      const now = Date.now();
      if (!this.othersConfirm || this.othersConfirm.index !== index || now - this.othersConfirm.at > 2000) {
        this.othersConfirm = { index, at: now };
        this.status = { kind: "dirty", message: "再次执行「关闭其他」以丢弃未保存的修改" };
        cx.notify();
        return;
      }
    }
    this.othersConfirm = null;
    if (this.editorRel !== keep.path) this.releaseEditor();
    for (const t of removed) {
      this.dirty.delete(t.path);
      delete this.drafts[t.path];
      this.expected.delete(t.path);
      this.diskTexts.delete(t.path);
      this.cursors.delete(t.path);
      this.conflicts.delete(t.path);
      this.truncated.delete(t.path);
    }
    this.tabs = [keep];
    this.active = 0;
    if (this.editorRel !== keep.path) this.activate(0, cx);
    this.persistState();
    cx.notify();
  }

  tabIsDirty(index) {
    const path = this.tabs[index]?.path;
    return path != null && (this.dirty.has(path) || this.drafts[path] !== undefined);
  }

  // 批量关闭：菜单的「关闭右侧/关闭已保存/全部关闭」共用。有未保存页签时要求再执行一次。
  closeMany(indices, cx, key, label) {
    const list = [...new Set(indices)].filter((i) => i >= 0 && i < this.tabs.length).sort((a, b) => b - a);
    if (!list.length) return;
    if (list.some((i) => this.tabIsDirty(i))) {
      const now = Date.now();
      if (!this.menuConfirm || this.menuConfirm.key !== key || now - this.menuConfirm.at > 3000) {
        this.menuConfirm = { key, at: now };
        this.status = { kind: "dirty", message: `再次执行「${label}」以丢弃未保存的修改` };
        cx.notify();
        return;
      }
    }
    this.menuConfirm = null;
    const activePath = this.tabs[this.active]?.path ?? null;
    const removing = new Set(list.map((i) => this.tabs[i].path));
    if (activePath && removing.has(activePath)) this.releaseEditor();
    for (const path of removing) {
      this.dirty.delete(path);
      delete this.drafts[path];
      this.expected.delete(path);
      this.diskTexts.delete(path);
      this.cursors.delete(path);
      this.conflicts.delete(path);
      this.truncated.delete(path);
    }
    this.tabs = this.tabs.filter((tab) => !removing.has(tab.path));
    if (!this.tabs.length) {
      this.active = -1;
      this.status = { kind: "clean" };
    } else {
      const kept = activePath ? this.tabs.findIndex((tab) => tab.path === activePath) : -1;
      this.active = kept >= 0 ? kept : Math.min(this.active, this.tabs.length - 1);
      if (this.editorRel !== this.tabs[this.active].path) this.activate(this.active, cx);
    }
    this.persistState();
    cx.notify();
  }

  closeRight(index, cx) {
    const indices = [];
    for (let i = index + 1; i < this.tabs.length; i++) indices.push(i);
    this.closeMany(indices, cx, "closeRight", "关闭右侧标签页");
  }

  closeSaved(cx) {
    const indices = [];
    for (let i = 0; i < this.tabs.length; i++) if (!this.tabIsDirty(i)) indices.push(i);
    this.closeMany(indices, cx, "closeSaved", "关闭已保存");
  }

  closeAll(cx) {
    this.closeMany(this.tabs.map((_, i) => i), cx, "closeAll", "全部关闭");
  }

  // 页签的源码/预览模式（仅 markdown 有意义）。
  setMode(index, mode, cx) {
    const tab = this.tabs[index];
    if (!tab || !isMarkdown(tab.path)) return;
    const next = mode === "preview" ? "preview" : "source";
    if ((tab.mode === "preview" ? "preview" : "source") === next) return;
    tab.mode = next;
    if (index === this.active) {
      if (next === "preview") {
        try { this.editor?.blur(); } catch {}
        this.handle.focus();
      } else if (this.editor) {
        try { this.editor.focus(); } catch {}
      }
    }
    this.persistState();
    cx.notify();
  }

  // 右键页签：弹出 ce-tab-menu（默认落在指针处）。菜单是独立 mod：
  // 复制路径、在资源管理器显示由它直接完成；关闭、预览、树定位经 shared 桥回本 mod。
  openTabMenu(index, cx) {
    const tab = this.tabs[index];
    if (!tab) return;
    const abs = this.absOf(tab.path);
    const rel = this.relFor(abs);
    let saved = 0;
    for (let i = 0; i < this.tabs.length; i++) if (!this.tabIsDirty(i)) saved += 1;
    try {
      openOverlay({
        mod: "ce-tab-menu",
        kind: "popup",
        width: 252,
        // popup 默认高度只有 260px，菜单 9~10 项会裁切：按项数给出内容高度。
        height: isMarkdown(tab.path) ? 340 : 300,
        props: {
          index,
          path: abs,
          rel,
          relative: !isAbsolutePath(rel),
          name: baseName(tab.path),
          count: this.tabs.length,
          rightCount: this.tabs.length - 1 - index,
          savedCount: saved,
          dirty: this.tabIsDirty(index),
          markdown: isMarkdown(tab.path),
          mode: tab.mode === "preview" ? "preview" : "source",
          revealable: Boolean(this.root) && this.on == null && !isAbsolutePath(rel),
        },
      });
    } catch {}
  }

  pollMenu(cx) {
    let req;
    try { req = shared("code-editor.menu"); } catch { return; }
    if (!req || typeof req !== "object" || !req.at) return;
    const at = Number(req.at);
    if (!Number.isFinite(at) || at <= this.menuSeen) return;
    this.menuSeen = at;
    const index = Number(req.index);
    if (!Number.isInteger(index) || index < 0 || index >= this.tabs.length) return;
    switch (String(req.action ?? "")) {
      case "close": this.closeTab(index, cx); break;
      case "closeOthers": this.closeOthers(index, cx); break;
      case "closeRight": this.closeRight(index, cx); break;
      case "closeSaved": this.closeSaved(cx); break;
      case "closeAll": this.closeAll(cx); break;
      case "mode": this.setMode(index, req.mode, cx); break;
      case "reveal": {
        const rel = this.tabs[index]?.path;
        if (rel && !isAbsolutePath(rel)) cx.spawn(async (scx) => { await this.revealPath(rel, scx); });
        break;
      }
    }
  }

  // 展开目标路径上的文件夹，让行可见；树行随后短暂高亮。
  async revealPath(rel, cx) {
    if (!this.root || this.on != null) return;
    const root = this.root;
    const parts = toPosix(rel).split("/").filter(Boolean);
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join("/");
      this.folders.add(dir);
      if (!this.entries.has(dir)) {
        let listed;
        try { listed = await io.listDir(root, dir); }
        catch (error) { listed = { entries: [], error: String(error?.message ?? error) }; }
        if (this.root !== root) return;
        this.entries.set(dir, listed.entries ?? []);
        if (listed.error) this.error = listed.error;
      }
    }
    if (this.root !== root) return;
    this.reveal = { path: rel, at: Date.now() };
    cx.notify();
    // 行直接挂在滚动区域下，按可见行下标滚动到目标。展开后的行要等这一帧布局完成
    // 才存在（ScrollHandle 用的是上一帧的子元素数量），所以延迟一帧再请求滚动。
    cx.timer.after(80, (tcx) => {
      const index = rowIndex({ entries: this.entries, folders: this.folders }, rel);
      if (index >= 0) {
        try { this.treeScroll.scroll_to_item(index); } catch {}
      }
      tcx.notify();
    });
  }

  pollReveal(cx) {
    if (!this.reveal) return;
    if (Date.now() - this.reveal.at < 2500) return;
    this.reveal = null;
    cx.notify();
  }

  startWatch(cx) {
    if (this.on != null || !this.root || this.watchRoot === this.root) return;
    const homePath = toPosix(home()).replace(/\/+$/, "").toLowerCase();
    const rootPath = toPosix(this.root).replace(/\/+$/, "");
    if (!rootPath || rootPath.toLowerCase() === homePath || /^[A-Za-z]:$/.test(rootPath)) {
      // 文档 §11.B.5：不要 watch 整个 home；这种情况下只靠 10s 轮询。
      this.watchRoot = this.root;
      this.watch = null;
      return;
    }
    this.watch?.pending?.cancel();
    const watch = { root: this.root, pending: null };
    this.watch = watch;
    this.watchRoot = this.root;
    cx.spawn(async (cx) => {
      try {
        while (this.watch === watch) {
          watch.pending = watchFolder(watch.root);
          const paths = await watch.pending;
          if (this.watch !== watch) return;
          if (!paths || !paths.length) continue;
          await cx.sleep(250);
          if (this.watch !== watch) return;
          const changed = paths.map((p) => toPosix(p).toLowerCase());
          const rootLower = watch.root.toLowerCase();
          for (const rel of this.tabs.map((t) => t.path)) {
            const abs = this.absOf(rel).toLowerCase();
            if (changed.includes(abs) || changed.includes(rootLower)) await this.checkExternal(rel, cx);
          }
          cx.notify();
        }
      } catch {
        if (this.watch === watch) {
          this.watch = null;
          this.watchRoot = null;
        }
      }
    });
  }

  async checkExternal(rel, cx) {
    const read = await io.readText(this.rootFor(rel), rel);
    if (read.error) return;
    const expected = this.expected.get(rel);
    if (expected === undefined) {
      this.expected.set(rel, read.text);
      this.diskTexts.set(rel, read.text);
      return;
    }
    if (read.text === expected) {
      if (this.conflicts.delete(rel) && rel === this.editorRel && this.status.kind === "conflict") {
        this.status = { kind: this.dirty.has(rel) ? "dirty" : "clean" };
        cx.notify();
      }
      return;
    }
    if (this.dirty.has(rel)) {
      this.conflicts.add(rel);
      if (rel === this.editorRel) {
        this.status = { kind: "conflict", message: "外部已修改，未保存；请选择重新加载或覆盖保存" };
        cx.notify();
      }
      return;
    }
    const pos = this.editor && rel === this.editorRel ? lineColumn(this.editor.value(), this.editor.selected_range().start) : null;
    this.expected.set(rel, read.text);
    this.diskTexts.set(rel, read.text);
    this.conflicts.delete(rel);
    if (rel === this.editorRel) {
      this.createEditorFor(rel, read.text);
      if (pos) this.locate(pos.line, null);
      this.status = { kind: "clean" };
      cx.notify();
    }
  }

  async pollOpenFiles(cx) {
    const activeWindow = window()?.active !== false;
    const refocused = activeWindow && this.windowActive === false;
    this.windowActive = activeWindow;
    if (!activeWindow) return;
    if (!this.root || this.on != null) return;
    if (this.watch && this.watchRoot === this.root && !refocused) return;
    if (!this.tabs.length) return;
    for (const tab of this.tabs.slice()) await this.checkExternal(tab.path, cx);
  }

  pollRequest(cx) {
    const request = shared(REQUEST_KEY);
    if (!request || typeof request !== "object" || !request.at) return;
    const at = Number(request.at);
    if (!Number.isFinite(at) || at <= this.requestSeen) return;
    this.requestSeen = at;
    this.lastRequest = at;
    this.persistState();
    const abs = request.path ? toPosix(request.path) : "";
    if (!abs) return;
    const rel = this.relFor(abs);
    if (!rel) return;
    cx.spawn(async (cx) => {
      if (this.on != null) {
        this.status = { kind: "error", message: "远端空间暂不支持编辑" };
        cx.notify();
        return;
      }
      const existing = this.tabs.findIndex((t) => t.path === rel);
      if (existing >= 0) {
        this.activate(existing, cx);
        this.locate(request.line ?? null, request.column ?? null);
      } else {
        await this.openFile(rel, request.line ?? null, request.column ?? null, cx);
      }
      this.persistState();
    });
  }

  // 启动早期 core 可能丢弃一次 exec 请求，promise 永不结束，loading 就会一直挂着。
  // 超过 12s 自动重试，两次仍失败就放开 loading 并提示手动重试。
  pollLoadWatchdog(cx) {
    // 展开文件夹超时：exec 偶发挂起时不让 UI 永久停在加载中，提示可重试。
    if (this.expand && Date.now() - this.expand.at > 8000) {
      const rel = this.expand.rel;
      this.expand = null;
      this.folders.delete(rel);
      this.loading = false;
      this.loadStartedAt = 0;
      this.error = "展开超时，请重新点击文件夹重试";
      cx.notify();
    }
    if (!this.loading) {
      this.loadStartedAt = 0;
      return;
    }
    const now = Date.now();
    if (!this.loadStartedAt) {
      this.loadStartedAt = now;
      return;
    }
    if (now - this.loadStartedAt < 5000) return;
    this.loadTries += 1;
    if (this.loadTries > 3) {
      this.loading = false;
      this.loadStartedAt = 0;
      this.error = "加载超时，点击「重新加载」重试";
      cx.notify();
      return;
    }
    this.loadStartedAt = 0;
    this.loadRoot(cx);
  }

  pollSelfTest(cx) {
    const flag = shared("code-editor.selftest.run");
    if (!flag || typeof flag !== "object" || !flag.at) return;
    const at = Number(flag.at);
    if (!Number.isFinite(at) || at <= this.selftestSeen) return;
    this.selftestSeen = at;
    cx.spawn(async () => { await this.selfTest(); });
  }

  pollLinkTest(cx) {
    const flag = shared("code-editor.linktest.run");
    if (!flag || typeof flag !== "object" || !flag.at) return;
    const at = Number(flag.at);
    if (!Number.isFinite(at) || at <= this.linkTestSeen) return;
    this.linkTestSeen = at;
    cx.spawn(async () => {
      const path = `${toPosix(appHome()).replace(/\/+$/, "")}/.temp/test-repo/ce.txt`;
      let result;
      try {
        result = await handleLink({
          link: { kind: "file", raw: path, path, line: 1, column: 6 },
          source: { terminal: "selftest", machine: null, cwd: toPosix(home()), pane: null, tab: null, space: null },
        });
      } catch (error) {
        result = `error: ${String(error)}`;
      }
      setShared("code-editor.linktest.result", { result, at: Date.now() });
    });
  }

  openQuick(cx) {
    if (this.on != null) {
      this.status = { kind: "error", message: "远端空间暂不支持编辑" };
      cx.notify();
      return;
    }
    if (!this.root) {
      this.status = { kind: "error", message: "未定位到文件夹" };
      cx.notify();
      return;
    }
    if (!this.quickInput) {
      this.quickInput = InputState.new({ placeholder: "搜索文件…" });
      this.quickInput.on("change", (_event, cx) => {
        this.quickQuery = this.quickInput.value();
        this.updateQuick(cx);
      });
      this.quickInput.on("submit", (_event, cx) => this.chooseQuick(cx));
    }
    this.quickOpen = true;
    this.quickQuery = "";
    this.quickIndex = 0;
    try { this.quickInput.set_value(""); } catch {}
    this.quickInput.focus();
    cx.timer.after(100, () => { if (this.quickOpen) this.quickInput?.focus(); });
    if (this.quickFiles) {
      this.updateQuick(cx);
    } else {
      this.quickLoading = true;
      const root = this.root;
      cx.spawn(async (cx) => {
        const files = await io.repoFiles(root);
        if (this.root !== root) return;
        this.quickFiles = files;
        this.quickLoading = false;
        this.updateQuick(cx);
      });
    }
    cx.notify();
  }

  updateQuick(cx) {
    const query = this.quickQuery.trim();
    const files = this.quickFiles || [];
    const scored = files
      .map((path) => ({ path, score: query ? fuzzyScore(query, path) : 1 }))
      .filter((item) => item.score > 0);
    scored.sort((a, b) => b.score - a.score || a.path.length - b.path.length || a.path.localeCompare(b.path));
    this.quickResults = scored.slice(0, 50).map((item) => item.path);
    this.quickIndex = clamp(this.quickIndex, 0, Math.max(0, this.quickResults.length - 1));
    cx.notify();
  }

  chooseQuick(cx) {
    const path = this.quickResults[this.quickIndex];
    this.closeQuick(cx);
    if (!path) return;
    cx.spawn(async (cx) => { await this.openFile(path, null, null, cx); });
  }

  closeQuick(cx) {
    this.quickOpen = false;
    try { this.quickInput?.blur(); } catch {}
    if (this.editor) this.editor.focus();
    else this.handle.focus();
    cx.notify();
  }

  cycleTab(delta, cx) {
    if (!this.tabs.length) return;
    const next = (this.active + delta + this.tabs.length) % this.tabs.length;
    this.activate(next, cx);
  }

  onKey(event, cx) {
    const key = String(event.key ?? "").toLowerCase();
    const ctrl = Boolean(event.modifiers?.control || event.modifiers?.platform);
    if (this.quickOpen) {
      if (key === "escape") {
        this.closeQuick(cx);
        cx.stop_propagation();
        return;
      }
      if (key === "arrowdown" || key === "down") {
        this.quickIndex = clamp(this.quickIndex + 1, 0, Math.max(0, this.quickResults.length - 1));
        cx.stop_propagation();
        cx.notify();
        return;
      }
      if (key === "arrowup" || key === "up") {
        this.quickIndex = clamp(this.quickIndex - 1, 0, Math.max(0, this.quickResults.length - 1));
        cx.stop_propagation();
        cx.notify();
        return;
      }
      if (key === "enter") {
        this.chooseQuick(cx);
        cx.stop_propagation();
        return;
      }
    }
    if (ctrl && key === "s") {
      this.saveCurrent(cx);
      cx.stop_propagation();
      return;
    }
    if (ctrl && key === "w") {
      this.closeTab(this.active, cx);
      cx.stop_propagation();
      return;
    }
    if (ctrl && !event.modifiers?.shift && key === "p") {
      this.openQuick(cx);
      cx.stop_propagation();
      return;
    }
    if (ctrl && key === "tab") {
      this.cycleTab(event.modifiers?.shift ? -1 : 1, cx);
      cx.stop_propagation();
    }
  }

  onWindowMove(event, cx) {
    if (!this.drag) return;
    if (event.pressed_button !== "left") {
      this.drag = null;
      this.persistState();
      cx.notify();
      return;
    }
    const dx = (event.position?.x ?? this.drag.x) - this.drag.x;
    this.treeWidth = clamp(this.drag.width + dx, 160, 520);
    cx.notify();
  }

  onWindowUp(cx) {
    if (!this.drag) return;
    this.drag = null;
    this.persistState();
    cx.notify();
  }

  closeWindow() {
    this.persistState();
    const id = props()?.overlay;
    if (id) closeOverlay(id);
  }

  hidePanel() {
    const tree = layout();
    const target = findLayoutBlock(tree, "code-editor");
    if (!target) return;
    const id = target.ancestors.find((item) => item === "panel") ?? target.ancestors[1] ?? target.block;
    if (id && (!tree || id !== tree.id)) run("layout.hide", { id });
    this.persistState();
  }

  statusText() {
    const kind = this.status?.kind ?? "clean";
    if (kind === "conflict") return "外部已修改";
    if (kind === "saving") return "保存中…";
    if (kind === "error") return this.status?.message || "错误";
    if (kind === "dirty") return this.status?.message || "未保存";
    return this.status?.message || "就绪";
  }

  // action 接收事件回调的 cx；render 捕获的 cx 渲染后即失效，不能留给异步操作用。
  button(id, text, primary, action) {
    const t = theme();
    return h_flex().id(id).h(24).px(10).flex_none().items_center().rounded(6)
      .border_1().border_color(primary ? t.solid : t.input)
      .bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground)
      .text_size(11.5).cursor_pointer()
      .hover((s) => s.opacity(0.88))
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
      .on_click((_event, cx) => { cx.stop_propagation(); action(cx); })
      .child(text);
  }

  empty(id, text, color) {
    // id 必须稳定：条件分支互换时 GPUI 按 id 识别元素，无 id 会按位置匹配到别的元素。
    return v_flex().id(id).size_full().items_center().justify_center()
      .child(div().text_size(12.5).text_color(color).child(text));
  }

  renderTitle(cx, t) {
    const current = this.activeRel() ?? "";
    const title = this.root ? baseName(this.root) : "Code Editor";
    return h_flex().id("ce-title").h(36).flex_none().px(12).gap(8).items_center()
      .border_b(1).border_color(t.border)
      .on_mouse_down("left", (_event, _cx) => this.handle.focus())
      .child(div().text_size(13).font_semibold().child("Code Editor"))
      .child(div().text_size(11).text_color(t.dim).child(title))
      .when(Boolean(current), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted).child(current)))
      .when(!current, (el) => el.child(div().flex_1()))
      .child(this.button("ce-save-title", "保存", true, (cx) => this.saveCurrent(cx)))
      .when(Boolean(props()?.overlay), (el) => el.child(this.button("ce-close-window", "关闭", false, (_cx) => this.closeWindow())))
      .when(!Boolean(props()?.overlay), (el) => el.child(this.button("ce-collapse", "收起", false, (_cx) => this.hidePanel())));
  }

  renderToolbar(cx, t) {
    return h_flex().id("ce-toolbar").h(32).flex_none().px(12).gap(8).items_center()
      .border_b(1).border_color(t.border)
      .child(this.button("ce-open", "打开文件", false, (cx) => this.openQuick(cx)))
      .child(this.button("ce-save", "保存", false, (cx) => this.saveCurrent(cx)))
      .child(this.button("ce-reload-file", "重新加载", false, (cx) => this.reloadCurrent(cx)))
      .child(div().flex_1())
      .child(div().max_w(460).min_w(0).truncate().text_size(11).text_color(t.dim).child(this.statusText()));
  }

  renderMain(cx, t) {
    if (this.on != null) return this.empty("ce-empty-remote", "远端空间暂不支持编辑", t.dim);
    if (!this.tabs.length) return this.empty("ce-empty-main", "从左侧选择一个文件", t.dim);
    if (!this.editor) {
      const error = this.status?.kind === "error";
      return this.empty("ce-empty-loading", error ? this.status.message : "正在加载…", error ? t.ansi1 : t.dim);
    }
    const pos = lineColumn(this.editor.value(), this.editor.selected_range().start);
    const rel = this.editorRel ?? this.activeRel() ?? "";
    const markdown = isMarkdown(rel);
    const tab = this.tabs[this.active];
    const mode = markdown && tab?.mode === "preview" ? "preview" : "source";
    const previewText = markdown ? (this.editor ? this.editor.value() : this.diskTexts.get(rel) ?? "") : "";
    return renderEditor({
      state: this.editor,
      rel,
      status: this.status,
      line: pos?.line ?? null,
      column: pos?.column ?? null,
      markdown,
      mode,
      previewText,
      onSetMode: (next, ecx) => this.setMode(this.active, next, ecx),
      onSave: (ecx) => this.saveCurrent(ecx),
      onReload: (ecx) => this.reloadCurrent(ecx),
      onOverwrite: (ecx) => this.overwriteCurrent(ecx),
      onDismissConflict: (ecx) => {
        const rel = this.editorRel;
        if (rel) this.conflicts.delete(rel);
        this.status = { kind: rel && this.dirty.has(rel) ? "dirty" : "clean" };
        ecx.notify();
      },
    });
  }

  renderQuick(cx, t) {
    if (!this.quickInput) return this.empty("ce-empty-quick", "", t.dim);
    return h_flex().absolute().top(74).left(0).right(0).justify_center()
      .child(v_flex().id("ce-quick").w(520).max_h(380).min_h(0).rounded(10).border_1().border_color(t.border)
        .bg(t.popover)
        .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
        .child(h_flex().p(8).gap(6).items_center()
          .child(Input.new(this.quickInput).h(30).flex_1().px(8).rounded(6).border_1().border_color(t.input)
            .bg(t.background).text_size(12.5).text_color(t.foreground))
          .child(div().text_size(10).text_color(t.dim).child("Esc")))
        .child(v_flex().flex_1().min_h(0).max_h(320).overflow_y_scrollbar().p(4).gap(1)
          .when(this.quickLoading, (el) => el.child(div().p(6).text_size(11).text_color(t.dim).child("Loading files…")))
          .when(!this.quickLoading && !this.quickResults.length, (el) => el.child(div().p(6).text_size(11).text_color(t.dim).child("No files")))
          .children(this.quickResults.map((path, index) => h_flex().id(`ce-q-${index}`).h(26).px(8).items_center().rounded(5)
            .when(index === this.quickIndex, (el) => el.bg(t.selected))
            .hover((s) => s.bg(t.hover))
            .on_click((_event, cx) => { cx.stop_propagation(); this.quickIndex = index; this.chooseQuick(cx); })
            .child(div().truncate().text_size(12).child(path))))));
  }

  render(cx) {
    // render 阶段禁止调用 cx.notify()（Herdr 会拒绝整次重渲染）；refreshIfDue 由 400ms
    // 定时器驱动（与内置 files mod 相同），不在这里调用。
    if (checking()) {
      // check 只验证元素构建；不跑 IO、不写 shared。
      return v_flex().id("code-editor-check").size_full()
        .child(renderTabs({ tabs: [], active: -1, onSelect() {}, onClose() {}, onCloseOthers() {}, onContext() {} }))
        .child(renderTree({
          root: null, entries: new Map(), folders: new Set(), marks: {}, activePath: null,
          loading: false, limited: false, error: null, scrollHandle: this.treeScroll,
          onToggleFolder() {}, onOpenFile() {},
        }));
    }
    // space 切换会重渲染本 mod：在这里立即应用该 space 的侧栏选择，不用等 400ms 定时器。
    this.syncPanel();
    const t = theme();
    const body = h_flex().id("ce-body").flex_1().min_h(0).items_stretch()
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
      .child(v_flex().id("ce-tree-side").w(this.treeWidth).flex_none().min_w(160).max_w(520).min_h(0)
        .border_r(1).border_color(t.border)
        .when(this.on != null, (el) => el.child(this.empty("ce-empty-tree-remote", "远端空间暂不支持编辑", t.dim)))
        .when(this.on == null, (el) => el.child(renderTree({
          root: this.root,
          epoch: this.treeEpoch ?? 0,
          entries: this.entries,
          folders: this.folders,
          marks: this.marks,
          activePath: this.editorRel,
          revealPath: this.reveal?.path ?? null,
          scrollHandle: this.treeScroll,
          loading: this.loading,
          limited: this.limited,
          error: this.error,
          // 回调拿到的是事件 cx（render 捕获的 cx 渲染后失效）。
          onToggleFolder: (path, ecx) => this.toggleFolder(path, ecx),
          onOpenFile: (path, ecx) => { ecx.spawn(async (scx) => { await this.openFile(path, null, null, scx); }); },
        }))))
      .child(div().id("ce-divider").w(4).flex_none().h_full().cursor_col_resize().bg(t.border)
        .hover((s) => s.bg(t.accent))
        .on_mouse_down("left", (event, cx) => {
          this.drag = { x: event.position?.x ?? 0, width: this.treeWidth };
          cx.stop_propagation();
        }))
      .child(v_flex().id("ce-right").flex_1().min_w(0).min_h(0)
        .when(this.tabs.length > 0, (el) => el.child(renderTabs({
          tabs: this.tabs.map((tab) => ({
            path: tab.path,
            name: baseName(tab.path),
            dirty: this.dirty.has(tab.path) || this.drafts[tab.path] !== undefined,
          })),
          active: this.active,
          onSelect: (index, ecx) => this.activate(index, ecx),
          onClose: (index, ecx) => this.closeTab(index, ecx),
          onCloseOthers: (index, ecx) => this.closeOthers(index, ecx),
          onContext: (index, ecx) => this.openTabMenu(index, ecx),
        })))
        .child(this.renderMain(cx, t)));

    const bare = props()?.bare === true;
    return v_flex().id("code-editor").size_full().min_h(0).relative()
      .bg(t.background).text_color(t.foreground)
      .when(!bare, (el) => el.border_1().border_color(t.border).rounded(10))
      .track_focus(this.handle)
      .on_key_down((event, cx) => this.onKey(event, cx))
      .on_window_mouse_move((event, cx) => this.onWindowMove(event, cx))
      .on_window_mouse_up("left", (_event, cx) => this.onWindowUp(cx))
      .child(this.renderTitle(cx, t))
      .child(this.renderToolbar(cx, t))
      .child(body)
      .when(this.quickOpen, (el) => el.child(this.renderQuick(cx, t)));
  }

  async selfTest() {
    const repo = `${toPosix(appHome()).replace(/\/+$/, "")}/.temp/test-repo`;
    const lines = [];
    const check = (name, cond, extra = "") => lines.push(`${cond ? "PASS" : "FAIL"} ${name}${extra ? ` ${extra}` : ""}`);
    const markOf = (marks, rel) => {
      const want = `${repo}/${rel}`.toLowerCase();
      const hit = Object.entries(marks || {}).find(([key]) => key.toLowerCase() === want);
      return hit?.[1];
    };
    try {
      const dir = await io.listDir(repo, "");
      check("listDir", !dir.error && dir.entries.some((e) => e.name === "src" && e.dir), `entries=${dir.entries.length}`);
      const read = await io.readText(repo, "src/a.txt");
      check("readText", read.text !== null && read.text.includes("line4"));
      const missing = await io.readText(repo, "no-such-file.txt");
      check("readText missing", missing.text === null && missing.error === "This file is no longer available", missing.error ?? "");
      const testName = `ce-selftest-${Date.now()}.txt`;
      const created = await io.saveText(repo, testName, "one", null);
      check("saveText create", created.ok === true, JSON.stringify(created));
      const stale = await io.saveText(repo, testName, "two", "not-the-disk");
      const after = await io.readText(repo, testName);
      check("saveText conflict", stale.ok === false && stale.reason === "conflict" && after.text === "one", JSON.stringify(stale));
      const marks = await io.gitMarks(repo);
      check("gitMarks M", markOf(marks.marks, "src/a.txt") === "M", String(markOf(marks.marks, "src/a.txt")));
      check("gitMarks A", markOf(marks.marks, "new-file.txt") === "A", String(markOf(marks.marks, "new-file.txt")));
      check("gitMarks D", markOf(marks.marks, "to-delete.txt") === "D", String(markOf(marks.marks, "to-delete.txt")));
      const files = await io.repoFiles(repo);
      check("repoFiles", files.includes("src/a.txt") && files.includes("cords.patch.yml") && !files.some((f) => f.startsWith(".git/")), `count=${files.length}`);
    } catch (error) {
      lines.push(`FAIL exception ${String(error)}`);
    }
    const report = `CE SELFTEST\n${lines.join("\n")}\n`;
    try { setShared("code-editor.selftest.result", { lines, at: Date.now() }); } catch {}
    try { await writeFile(`${toPosix(appHome()).replace(/\/+$/, "")}/.temp/ce-selftest-result.txt`, report); } catch {}
    console.log(report);
    return lines;
  }
}
