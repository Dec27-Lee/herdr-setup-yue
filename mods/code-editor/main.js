// code-editor 的 View：状态机、布局装配、保存/冲突/外部变更。
// 数据在 shared("code-editor.state")，localStorage 只是重启镜像；EditorState 只在事件/回调里创建。
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { writeFile } from "fs/promises";
import {
  appHome, checking, closeOverlay, focused, home, layout, notify, openOverlay, panes, pickFiles, props, run,
  setShared, settings, shared, spaces, theme, watchFolder, window,
} from "herdr";
import * as io from "./io.js";
import { cleanChildPath, defaultFileMode, dirsToRefresh, dropTarget, findIndexFrom, findMatches, fuzzyPositions, fuzzyScore, isImage, isMarkdown, isRaster, isSvg, lineOffset, matchRows, panelStateOf, panelStep, parentRel, rowAtOffset, sameEntries, toNative, toPosix, watchPathPosix } from "./pure.js";
import { renderTree, rowIndex, visibleRows } from "./tree.js";
import { renderTabs } from "./tabs.js";
import { createEditor, renderEditor, renderImageViewer } from "./editorpane.js";
import { handleLink } from "./link.js";

const STATE_KEY = "code-editor.state";
const REQUEST_KEY = "code-editor.request";
const STORE_KEY = "code-editor.state.v1";
// 侧栏显隐按 space 记忆；与页签状态分开存，避免持久化节奏互相影响。
const PANEL_KEY = "code-editor.panels";
const PANEL_STORE = "code-editor.panels.v1";
const MAX_DRAFT = 400000;
const DEFAULT_TREE_WIDTH = 240;
// 标题栏/工具栏的图标（svg 路径相对 appHome）。
const ICON_EXPAND = "mods/code-editor/expand.svg";
const ICON_RESTORE = "mods/code-editor/restore.svg";
const ICON_COLLAPSE = "mods/code-editor/collapse.svg";
// 抽屉：把常驻侧栏换成浮在终端上的窗口（布局里 panel 隐藏、终端占满）。
const ICON_DRAWER = "mods/code-editor/drawer.svg";
const ICON_DOCK = "mods/code-editor/dock.svg";
const DRAWER_KEY = "code-editor.drawer";
// 抽屉窗口上次调好的大小，按 space（工作区）各记一份：{ bySpace: { <space>: {width,height} }, def }。
// 旧版本存的是全局 { width, height }，读到时当作默认值（见 drawerSizes()）。
// Herdr 没有 window 的 resize API：改尺寸只能关掉、用同一个 key 重开（同 key 会替换窗口并保持位置）。
const DRAWER_SIZE_KEY = "code-editor.drawerSize";
// 调大小 = 关掉重开窗口，新实例会从头读盘（图片要走 PowerShell、文本可能也在 home 外）。
// 重开前把已读好的内容塞进这个一次性快照，新实例 init 时同步载入，预览不再先空白再刷新。
const DRAWER_SNAP_KEY = "code-editor.drawerSnap";
// 哪些工作区把侧栏记成「悬浮」形态：切回该工作区时自动重开抽屉窗口；
// 切走时窗口关闭但记忆保留，用户点「停靠 / 全屏 / 收起」才清掉。
const DRAWER_SPACES_KEY = "code-editor.drawerSpaces";
const DRAWER_SPACES_STORE = "code-editor.drawerSpaces.v1";
// 拖动调大小时窗口本身要跟手变，但窗口没有 resize API。做法：mousedown 时把窗口关掉，
// 用这个上限尺寸 + frame none 重开成透明外壳；目标尺寸总在壳内，1:1 画窗口卡片，
// 松手再重开成最终尺寸的常规窗口。上限与抽屉尺寸 clamp 一致（1600×1200）。
const DRAWER_MAX_W = 1600;
const DRAWER_MAX_H = 1200;
const ICON_REFRESH = "mods/code-editor/refresh.svg";
const ICON_SEARCH = "mods/code-editor/search.svg";
const ICON_OPEN = "mods/code-editor/open.svg";

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
// 给 #rrggbb 拼 alpha 后缀（#rrggbbaa）；非 6 位 hex 原样返回。
function withAlpha(c, aa) {
  return typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c) ? c + aa : c;
}
// 布局里终端 tab 的 pane 样式（背景、边框、圆角、间距）。侧栏挂成 panel 时直接复用，
// 外观只在一处（布局的 content.pane）维护，改终端卡片时侧栏自动跟随。
function findPaneStyle(node) {
  if (!node || typeof node !== "object") return null;
  if (node.content?.pane) return node.content.pane;
  for (const child of node.children ?? []) {
    const pane = findPaneStyle(child);
    if (pane) return pane;
  }
  return null;
}
// #rrggbb[aa] → { r, g, b, a }；解析失败返回 null。
function parseHex(c) {
  const m = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(String(c ?? ""));
  if (!m) return null;
  return {
    r: parseInt(m[1].slice(0, 2), 16), g: parseInt(m[1].slice(2, 4), 16), b: parseInt(m[1].slice(4, 6), 16),
    a: m[2] ? parseInt(m[2], 16) / 255 : 1,
  };
}
// parseHex 的结果写回 #rrggbbaa。
function toHex(c) {
  if (!c) return null;
  const h = (v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0");
  return `#${h(c.r)}${h(c.g)}${h(c.b)}${h(c.a * 255)}`;
}
// 窗口事件坐标是窗口物理像素，布局 px 是 zoom 1 下的逻辑像素：两者换算除以 zoom。
function zoomOf() {
  try { return Number(settings()?.zoom) || 1; } catch { return 1; }
}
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
  // 焦点在 mod/浮层上时 focused() 没有 pane/cwd；不能用 space.folder 冒充 cwd，
  // 否则点一下侧栏就会把根目录切回 space 的默认文件夹、清空页签。
  // focusSpace：focused() 报告的 space；切 space 的一瞬间它可能还是旧 space，
  // 此时 cwd 属于旧目录，refreshIfDue 会等下一拍再用。
  return {
    cwd: pane?.cwd || f?.cwd || null,
    focusSpace: f?.space ?? null,
    folder: space?.folder ?? null,
    on,
    space: space?.id,
  };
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
    // openOverlay 会再开一个本 mod 实例来显示大图：这个实例只画 viewer，
    // 不初始化文件树、watch、轮询和状态持久化，避免与侧栏实例互相干扰。
    const viewerProps = props();
    if (viewerProps?.viewer === "image") {
      this.viewer = {
        image: String(viewerProps.image ?? ""),
        rel: String(viewerProps.rel ?? ""),
        overlay: viewerProps.overlay ?? null,
        // zoom=1 表示适应窗口；pan 是像素偏移，size 是图片区尺寸（on_size_change 更新）。
        zoom: 1,
        pan: { x: 0, y: 0 },
        size: null,
        drag: null,
        note: "",
      };
      return;
    }
    // init 的 cx 是 AsyncContext，当前视图存活期间可用。大图解码/哈希分块让出
    // 执行权，避免 Herdr 取消任务后 Promise 永久 pending。
    this.yieldControl = () => cx.sleep(0);
    // 抽屉：常驻侧栏换成浮在终端上的窗口副本（openDrawer）。窗口副本 props.drawer = true，
    // 与常驻实例互斥工作：常驻实例休眠（停 watch、跳过轮询与持久化），窗口副本接管。
    this.drawerWindow = props()?.drawer === true;
    this.drawerSleep = false;
    this.dragMode = false;
    this.drawerOverlay = null;
    this.orphanDrawer = false;
    try { this.drawerSeen = Number(shared(DRAWER_KEY)?.at) || 0; } catch { this.drawerSeen = 0; }
    if (this.drawerWindow) {
      // 旧版本用 keep: true 开过抽屉，Herdr 重启会把它恢复出来，但常驻实例并不知道。
      // 抽屉标记不是 open 的窗口就是孤儿：自己关掉，且不触发停靠清理（不碰 panel）。
      let st = null;
      try { st = shared(DRAWER_KEY); } catch {}
      if (!(st && st.open === true)) {
        this.orphanDrawer = true;
        cx.timer.after(0, () => { try { closeOverlay(props().overlay); } catch {} });
      }
      // 窗口副本记住自己的尺寸：props 优先（调大小重开时带过来），其次 shared 里按 space 存的。
      let savedSize = null;
      try { savedSize = this.drawerSizeFor(); } catch {}
      const pw = Number(props()?.width), ph = Number(props()?.height);
      this.drawerSize = {
        width: clamp(Number.isFinite(pw) && pw > 0 ? pw : Number(savedSize?.width) || 760, 420, 1600),
        height: clamp(Number.isFinite(ph) && ph > 0 ? ph : Number(savedSize?.height) || 620, 320, 1200),
      };
      this.drawerResize = null;
      this.suppressDrawerClose = false;
      // 打开时的工作区：窗口开着期间切 space 不会改它，调大小要记回打开它的工作区。
      this.drawerSpace = typeof props()?.drawerSpace === "string" ? props().drawerSpace : null;
      // 标题栏按钮（全屏 / 收起 / 停靠）要做什么，由 close() 钩子读取并执行。
      this.drawerCloseAction = null;
      // 把窗口 id 写回抽屉标记：常驻实例切走工作区时要按 id 关闭这个窗口。
      if (!this.orphanDrawer) {
        try {
          setShared(DRAWER_KEY, { open: true, at: Date.now(), space: this.drawerSpace, id: props()?.overlay });
        } catch {}
      }
      // 拖动外壳实例（frame none、上限尺寸）：恢复拖动起点与目标尺寸，继续跟手更新。
      // 壳不渲染内容，init 尾部会跳过快照消费与 loadRoot（快照留给松手后的常规实例）。
      this.dragMode = props()?.dragMode === true;
      if (this.dragMode) {
        const ds = props()?.dragSize;
        this.drawerSize = {
          width: clamp(Number(ds?.width) || 760, 420, 1600),
          height: clamp(Number(ds?.height) || 620, 320, 1200),
        };
        const r = props()?.dragResize;
        this.drawerResize = r && typeof r === "object" && typeof r.dir === "string"
          ? { dir: r.dir, x: Number(r.x) || 0, y: Number(r.y) || 0, width: Number(r.width) || this.drawerSize.width, height: Number(r.height) || this.drawerSize.height }
          : null;
      }
    }
    // 文件树的滚动位置：定位到某行时用它滚动过去。
    this.treeScroll = ScrollHandle.new();
    const saved = this.loadState();
    this.space = saved.space;
    this.root = saved.root;
    this.on = saved.on;
    // 分栏：每个 group 有自己的页签列表、当前页签与编辑器（EditorState），按数组顺序横向排布。
    // 文件级状态（drafts / dirty / expected / diskTexts ...）仍按 rel 存在实例级；同一文件只开在一个分组里。
    this.nextGroupId = 1;
    this.groups = saved.groups.map((sg) => this.makeGroup(sg.tabs, sg.active));
    if (!this.groups.length) this.groups.push(this.makeGroup());
    this.activeGroup = this.groups[clamp(saved.activeGroup ?? 0, 0, this.groups.length - 1)].id;
    // 兼容既有代码：this.tabs / this.active / this.editor / this.editorRel / this.status
    // 都读写当前 active group 的字段；针对其他分组的操作显式用 group 对象和 g.* 字段。
    const bind = (name, key) => Object.defineProperty(this, name, {
      configurable: true,
      get: () => this.activeGroupObj()[key],
      set: (value) => { this.activeGroupObj()[key] = value; },
    });
    bind("tabs", "tabs");
    bind("active", "active");
    bind("editor", "editor");
    bind("editorRel", "editorRel");
    bind("status", "status");
    this.treeWidth = saved.treeWidth;
    this.drafts = { ...saved.drafts };
    this.dirty = new Set(Object.keys(this.drafts));
    this.lastRequest = saved.lastRequest;
    this.requestSeen = saved.lastRequest;
    try { this.selftestSeen = Number(shared("code-editor.selftest.run")?.at) || 0; } catch { this.selftestSeen = 0; }
    try { this.linkTestSeen = Number(shared("code-editor.linktest.run")?.at) || 0; } catch { this.linkTestSeen = 0; }
    this.expected = new Map();
    this.diskTexts = new Map();
    // 图片预览路径与位图内容戳按文件路径索引；缓存本体在 io.js 的 appHome data 目录。
    this.images = new Map();
    this.imageStamps = new Map();
    // 图片像素尺寸（限定点击命中区）与各分栏预览区的实际尺寸（contain 计算用）。
    this.imageSizes = new Map();
    this.previewSizes = new Map();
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
    // 切 space 后 render 置位、由 60ms 快拍消费的标记；以及要还原的树滚动偏移。
    this.needRefresh = false;
    this.restoreScroll = 0;
    this.limited = false;
    this.error = null;
    this.quickInput = null;
    this.quickOpen = false;
    this.quickQuery = "";
    this.quickResults = [];
    this.quickIndex = 0;
    this.quickFiles = null;
    this.quickLoading = false;
    // 快速打开列表的滚动句柄：上下键移动时让当前项保持可见。
    this.quickScroll = ScrollHandle.new();
    // 查找浮层匹配列表的滚动句柄：翻到第 N 个匹配时让列表跟着当前行。
    this.findScroll = ScrollHandle.new();
    // 键盘焦点所在的区域：Ctrl+F 在文件树里触发快速打开，在文件区里触发文件内查找/替换。
    this.focusArea = "editor";
    // 指针最近悬停的区域（tree / editor）：点文件树后打开文件会把键盘焦点交给编辑器，
    // 按指针所在区域分流 Ctrl+F 更符合“在文件树里按”的直觉。
    this.hoverArea = null;
    this.findInput = null;
    this.replaceInput = null;
    this.find = {
      open: false, replaceOpen: false, query: "", replacement: "", caseSensitive: false,
      matches: [], index: -1, input: null, replaceInput: null,
      // Markdown 源码打开查找时自动切到预览，记下页签以便关闭时切回。
      autoPreview: null,
    };
    this.closeConfirm = null;
    this.othersConfirm = null;
    this.drag = null;
    // 页签拖拽（移动到其他分组 / 拆分新分组）与各分组、页签条、单页签的窗口坐标 bounds。
    this.tabDrag = null;
    this.groupBounds = {};
    this.tabBarBounds = {};
    this.tabBounds = {};
    this.rootBounds = null;
    this.watch = null;
    this.watchRoot = null;
    this.persistTimer = false;
    this.windowActive = window()?.active !== false;
    // 右键菜单经 shared 桥接：菜单 mod 写 {action, index, mode, at}，
    // 本 mod 在定时器里取出执行（render 期间不能有副作用）。
    try { this.menuSeen = Number(shared("code-editor.menu")?.at) || 0; } catch { this.menuSeen = 0; }
    this.menuConfirm = null;
    // 文件树右键菜单走同一条 shared 桥；fileClip 是树内的剪切/复制剪贴板。
    try { this.treeMenuSeen = Number(shared("code-editor.treeMenu")?.at) || 0; } catch { this.treeMenuSeen = 0; }
    try {
      const clip = shared("code-editor.fileClip");
      this.fileClip = clip && typeof clip === "object" && typeof clip.path === "string" ? clip : null;
    } catch { this.fileClip = null; }
    // 最近一次点选/右键的树行（键盘操作与菜单都以它为目标）以及菜单操作后的标记刷新节流。
    this.treeSelected = null;
    this.marksAt = 0;
    // 快速打开的目录范围（树菜单的「在此文件夹中搜索文件…」）。
    this.quickScope = null;
    this.reveal = null;
    // 侧栏状态按 space 记忆：panelMem 存每个 space 的 closed / open / full，
    // panel 是上次看到的布局状态（space、观察值、待落地的还原）。
    this.panelMem = this.loadPanelMem();
    this.panel = { space: null, seen: null, pending: null };
    // 侧栏可见性的上一拍观察值：closed→open 的跳变用来补一次 autoReveal（首拍 null 不触发）。
    this.panelSeenVisible = null;
    this.panelRevealPending = false;
    // 抽屉窗口里点「全屏」时由窗口副本记录展开宽度（它才是当时读到 panel px 的实例），
    // 常驻实例退出全屏时要用它还原，否则会退回默认宽度。
    try {
      const pw = Number(shared("code-editor.panelWidth"));
      if (Number.isFinite(pw) && pw > 0) this.panelWidth = pw;
    } catch {}

    if (checking()) {
      // check 也会渲染；这里不启动异步任务，避免 check 退出时留下 stranded task。
      return;
    }

    // gpui-base 的编辑器控件自己消费了 ctrl-f（Emacs 风格的向右移光标）等按键，
    // 根元素的 on_key_down 收不到它们。改用 GPUI 的 key binding + action：
    // 只在带 key_context 的编辑器/输入控件获得焦点时匹配，不影响终端和其他 mod。
    // 两个坑（0.1.21 实测）：
    // 1. EditorState 的正文只在键盘上下文链里暴露 "Input"，不继承外层 div 的
    //    key_context("CodeEditor")——所以「CodeEditor && …」的绑定对正文无效；
    //    正文必须单独用纯 "Input" 上下文绑定。
    // 2. 处理函数只挂在根元素上：焦点在别的 mod 的输入框里时派发不到这里，不会误触；
    //    代价是那些输入框里的 Emacs 风格 ctrl-f / ctrl-h 让给了本 mod。
    try {
      const contexts = ["CodeEditor && Editor", "CodeEditor && TextInput", "CodeEditor && Input", "CodeEditor"];
      const bindings = [];
      for (const context of contexts) {
        bindings.push(
          { keystroke: "ctrl-f", action: "code-editor-find", context },
          { keystroke: "ctrl-h", action: "code-editor-replace", context },
          { keystroke: "ctrl-p", action: "code-editor-quick-open", context },
          { keystroke: "ctrl-s", action: "code-editor-save", context },
          { keystroke: "ctrl-w", action: "code-editor-close-tab", context },
        );
      }
      bindings.push(
        { keystroke: "ctrl-f", action: "code-editor-find", context: "Input" },
        { keystroke: "ctrl-h", action: "code-editor-replace", context: "Input" },
        { keystroke: "ctrl-p", action: "code-editor-quick-open", context: "Input" },
      );
      cx.bind_keys(bindings);
    } catch {}

    // 抽屉窗口（首次打开或调大小重开）先取用上一实例留下的快照：
    // 文本/图片缓存/根目录同步就位，页签与预览第一帧就能画出内容。
    if (this.drawerWindow && !this.dragMode) this.consumeDrawerSnap();
    // 把上次退出时的页签/草稿登记为该 workspace 的初始缓存，重启后切走再切回也能还原。
    if (this.root && this.allTabs().length) {
      const key = this.workspaceKey();
      if (key) this.workspaceCache.set(key, this.snapshot());
    }
    this.refreshIfDue(cx);
    for (const g of this.groups) {
      if (g.tabs.length && g.active >= 0) this.restoreActiveInGroup(g, cx);
    }
    // 抽屉窗口即便有快照也重列一次根目录（同名内容不重绘，不会闪树）。
    if (this.root && !this.dragMode && (this.entries.size === 0 || this.drawerWindow) && !this.loading) this.loadRoot(cx);
    cx.timer.every(400, (cx) => {
      // 抽屉状态最先查（休眠中也跑）：切 space 时按各工作区的悬浮记忆开关窗口。
      this.pollDrawerSpace(cx);
      // 抽屉标记：休眠中的常驻实例靠它发现窗口副本已关闭。
      this.pollDrawer(cx);
      if (this.drawerSleep) return;
      this.refreshIfDue(cx);
      this.syncPanel(cx);
      // syncPanel 只记标记（render 调用没有 cx），在这里统一补一次定位。
      if (this.panelRevealPending) {
        this.panelRevealPending = false;
        this.revealActive(cx);
      }
      this.pollRequest(cx); this.pollSelfTest(cx); this.pollLinkTest(cx); this.pollLoadWatchdog(cx);
      this.pollReveal(cx);
    });
    // 切 space 时 render 会置位 needRefresh：这个快拍只查一个布尔值，
    // 让工作区切换紧跟 space 切换，不必等 400ms 定时器（否则树会先停在上一个
    // space 的内容上，再整棵换掉，看起来像“刷新了一下”）。
    cx.timer.every(60, (cx) => {
      if (!this.needRefresh) return;
      this.needRefresh = false;
      this.refreshIfDue(cx);
    });
    // 页签/文件树右键菜单的动作要立刻生效，用更短的轮询间隔。
    cx.timer.every(120, (cx) => {
      if (this.drawerSleep) return;
      this.pollMenu(cx); this.pollTreeMenu(cx);
    });
    cx.timer.every(10000, (cx) => { if (!this.drawerSleep) this.pollOpenFiles(cx); });
    cx.timer.after(150, () => { this.focusGroupEditor(this.activeGroupObj()); });
    if (props()?.selftest === true || props()?.selftest === "true") {
      try { setShared("code-editor.selftest.debug", { props: props(), at: Date.now() }); } catch {}
      cx.spawn(async () => { await this.selfTest(); });
    }
  }

  loadState() {
    const empty = {
      v: 1, space: null, root: null, on: null, groups: [{ tabs: [], active: -1 }], activeGroup: 0,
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
    const parseTabs = (list) => Array.isArray(list)
      ? list.filter((t) => t && typeof t.path === "string")
        .map((t) => ({
          path: toPosix(t.path),
          line: t.line ?? null,
          column: t.column ?? null,
          mode: t.mode == null ? defaultFileMode(t.path) : (t.mode === "preview" ? "preview" : "source"),
        }))
      : [];
    const clampActive = (tabs, active) => tabs.length ? clamp(Number.isInteger(active) ? active : 0, 0, tabs.length - 1) : -1;
    // 旧格式只有一个页签组：tabs / active 平铺在顶层；新格式存 groups（每个分组一组 tabs + active）。
    const rawGroups = Array.isArray(s.groups) && s.groups.length
      ? s.groups.map((sg) => ({ tabs: parseTabs(sg?.tabs), active: sg?.active }))
      : [{ tabs: parseTabs(s.tabs), active: s.active }];
    // 同一文件只允许出现在一个分组里（防御旧数据或手改数据）。
    const seen = new Set();
    const groups = [];
    for (const rg of rawGroups) {
      const tabs = rg.tabs.filter((t) => {
        if (seen.has(t.path)) return false;
        seen.add(t.path);
        return true;
      });
      if (tabs.length) groups.push({ tabs, active: clampActive(tabs, rg.active) });
    }
    if (!groups.length) groups.push({ tabs: [], active: -1 });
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
      groups,
      activeGroup: clamp(Number.isInteger(s.activeGroup) ? s.activeGroup : 0, 0, groups.length - 1),
      drafts,
      treeWidth: clamp(Number(s.treeWidth) || DEFAULT_TREE_WIDTH, 160, 520),
      lastRequest: Number(s.lastRequest) || 0,
    };
  }

  persistState() {
    // 抽屉打开时常驻实例休眠：状态由窗口副本负责写，休眠这边写了会互相覆盖。
    if (this.drawerSleep) return;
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
      groups: this.groups.map((g) => ({
        tabs: g.tabs.map((t) => ({
          path: toPosix(t.path),
          line: t.line ?? null,
          column: t.column ?? null,
          mode: t.mode === "preview" ? "preview" : "source",
        })),
        active: g.active,
      })),
      activeGroup: Math.max(0, this.groups.findIndex((g) => g.id === this.activeGroup)),
      drafts,
      treeWidth: Math.round(this.treeWidth),
      lastRequest: this.lastRequest,
    };
    this.state = state;
    try { setShared(STATE_KEY, state); } catch {}
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch {}
  }

  // —— 分栏 (group) 基础设施 ——
  // 一个 group = 一个页签条 + 一个编辑区；groups 数组顺序就是窗口里从左到右的顺序。
  makeGroup(tabs = [], active = -1) {
    const list = Array.isArray(tabs) ? tabs : [];
    return {
      id: this.nextGroupId++,
      tabs: list,
      active: list.length ? clamp(active, 0, list.length - 1) : -1,
      editor: null,
      editorRel: null,
      status: { kind: "clean" },
    };
  }

  activeGroupObj() {
    return this.groups.find((g) => g.id === this.activeGroup) ?? this.groups[0];
  }

  groupById(id) {
    return this.groups.find((g) => g.id === id) ?? null;
  }

  allTabs() {
    return this.groups.flatMap((g) => g.tabs);
  }

  findTab(path) {
    for (const g of this.groups) {
      const index = g.tabs.findIndex((t) => t.path === path);
      if (index >= 0) return { g, index };
    }
    return null;
  }

  groupByEditor(editor) {
    return this.groups.find((g) => g.editor === editor) ?? null;
  }

  groupShowing(rel) {
    return this.groups.find((g) => g.editorRel === rel) ?? null;
  }

  setActiveGroup(id, cx) {
    if (this.activeGroup === id) return;
    if (!this.groupById(id)) return;
    if (this.find?.open) this.closeFind(cx, false);
    this.activeGroup = id;
    this.schedulePersist(cx);
    cx.notify();
  }

  focusGroupEditor(g) {
    if (g.id !== this.activeGroup) return;
    const rel = g.editorRel ?? g.tabs[g.active]?.path ?? "";
    const imagePreview = isImage(rel) && g.tabs[g.active]?.mode === "preview";
    if (g.editor && !imagePreview && !isRaster(rel)) { try { g.editor.focus(); } catch {} }
    else { try { this.handle.focus(); } catch {} }
  }

  // 空分组：只剩一个分组时保留它（显示空状态）；否则移除，并把 activeGroup 挪到相邻分组。
  pruneGroups(cx) {
    if (this.groups.length <= 1) return;
    const before = this.groups.indexOf(this.activeGroupObj());
    this.groups = this.groups.filter((g) => g.tabs.length > 0);
    if (!this.groups.length) this.groups.push(this.makeGroup());
    if (!this.groupById(this.activeGroup)) {
      const next = this.groups[Math.min(Math.max(before, 0), this.groups.length - 1)];
      this.activeGroup = next.id;
      if (next.tabs.length && !next.editor) this.activateInGroup(next, next.active, cx);
      this.focusGroupEditor(next);
    }
  }

  forgetFile(rel) {
    this.dirty.delete(rel);
    delete this.drafts[rel];
    this.expected.delete(rel);
    this.diskTexts.delete(rel);
    this.images.delete(rel);
    this.imageStamps.delete(rel);
    this.cursors.delete(rel);
    this.conflicts.delete(rel);
    this.truncated.delete(rel);
  }

  loadPanelMem() {
    let s = null;
    try { s = shared(PANEL_KEY); } catch {}
    if (!s || typeof s !== "object" || Array.isArray(s)) {
      try { s = JSON.parse(localStorage.getItem(PANEL_STORE) ?? "null"); } catch {}
    }
    const out = {};
    if (s && typeof s === "object" && !Array.isArray(s)) {
      // 旧版本存的是布尔（开 / 关），统一成 "open" / "closed"；"full" 是新状态。
      for (const [space, value] of Object.entries(s)) {
        if (typeof value === "boolean" || value === "open" || value === "closed" || value === "full") {
          out[space] = panelStateOf(value);
        }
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
    // 抽屉窗口固定属于打开它的工作区：窗口开着时用户切 space，内容不能跟着换。
    if (this.drawerWindow) return;
    const loc = location();
    // 启动初期 core 还没给出 space/focused，不能把 null 当成“换了目录”。
    if (!loc.space && !loc.cwd) return;
    const on = loc.on ?? null;
    const space = loc.space ?? null;
    // 刚切 space 时 focused() 可能还指向旧 space 的 pane，它的 cwd 属于旧目录：
    // 这一拍先不动，等焦点跟上来再切，避免先按旧目录重置一次、再按新目录重置一次。
    if (space !== this.space && loc.focusSpace && loc.focusSpace !== space) return;
    const cwd = loc.cwd ? toPosix(loc.cwd) : null;
    // 焦点在 mod 上（cwd 为 null）且 space 没变：保持现有 root，避免反复重置。
    if (!cwd && space === this.space) return;
    // 切到新 space 但焦点还没落到终端时，用该 space 的默认文件夹起步。
    const nextRoot = cwd ?? (loc.folder ? toPosix(loc.folder) : null);
    if (space === this.space && nextRoot === this.root && on === this.on) return;
    // 更新字段前先保存旧 workspace 的快照（key 还是旧 space/root）。
    this.releaseAllEditors();
    this.saveWorkspace();
    this.space = space;
    this.root = nextRoot;
    this.on = on;
    this.resetWorkspace(cx);
  }

  // —— 抽屉：常驻侧栏 ⇄ 浮在终端上的窗口副本 ——
  // Herdr 切换布局会关闭所有 window，所以抽屉不切布局，而是隐藏 panel（终端占满）再开窗口副本。
  // 同一 mod 两个实例不能同时工作（各自 watch / 轮询 / 写 state），因此常驻实例随之休眠。
  // 窗口尺寸：width/height 生效，但窗口打开后没有 resize API——调大小只能关掉、同 key
  // 用新尺寸重开（同 key 会替换窗口并保持位置），所以用上次记住的像素尺寸。
  openDrawer(cx) {
    if (this.drawerOverlay || this.drawerWindow) return;
    // 不按 shared 里的 open 标记“直接接回”：窗口不带 keep，重启后可能根本没有窗口，
    // 那样会把侧栏藏掉却什么都没弹出来。总是尝试打开，失败再回退。
    // 抽屉固定属于「当前活动工作区」：this.space 可能落后一拍，位置记忆与尺寸都按它算。
    const sp = spaces().find((s) => s.active)?.id ?? this.space;
    // 上次在本工作区调好的大小优先；没有就用「树宽 + 编辑器」的经验值。
    // 旧版全局尺寸先归到本工作区（只发生一次）。
    this.migrateDrawerSize(sp);
    let savedSize = null;
    try { savedSize = this.drawerSizeFor(sp); } catch {}
    const width = clamp(Number(savedSize?.width) || Math.round(this.treeWidth) + 520, 420, 1600);
    const height = clamp(Number(savedSize?.height) || 620, 320, 1200);
    const key = this.drawerKeyFor(sp);
    // 先落盘状态、快照并写「抽屉已打开」标记，再开窗口：
    // 窗口副本的 init 可能同步执行，它靠这个标记判断自己不是孤儿窗口。
    this.persistState();
    this.saveDrawerSnap();
    this.setDrawerWanted(sp, true);
    this.setDrawerShared(true, sp);
    let id = null;
    try {
      id = openOverlay({
        mod: "code-editor",
        kind: "window",
        key,
        // 不用 keep：重启后 Herdr 会无条件恢复 keep 窗口，而常驻实例并不知道，
        // 再点「弹出」就会撞上同 key 的恢复窗口；抽屉每次手动开更可控。
        width,
        height,
        props: { drawer: true, width, height, drawerKey: key, drawerSpace: sp },
      });
    } catch {
      // 打不开（同 key 冲突等）：回退标记并恢复侧栏，别留下「什么都没有」的状态。
      this.setDrawerWanted(sp, false);
      this.setDrawerShared(false);
      run("layout.show", { id: "panel" });
      return;
    }
    this.drawerOverlay = id;
    run("layout.hide", { id: "panel" });
    this.sleepForDrawer();
    cx.notify();
  }

  // 抽屉窗口按 space（工作区）各记一份大小与位置：窗口 key 带上 space，
  // Herdr 按 key 记住窗口位置；大小存在 shared 里（结构见 DRAWER_SIZE_KEY）。
  drawerKeyFor(space = this.space) {
    return `ce-drawer-${space ?? "none"}`;
  }

  // 窗口副本沿用自己的 key：props 里带着打开时的 key；旧版残留窗口没有就按当前 space 现算。
  drawerKeyName() {
    const k = props()?.drawerKey;
    if (typeof k === "string" && k) return k;
    return this.drawerKeyFor();
  }

  drawerSizes() {
    let raw = null;
    try { raw = shared(DRAWER_SIZE_KEY); } catch {}
    if (!raw || typeof raw !== "object") return { bySpace: {}, def: null };
    const bySpace = raw.bySpace && typeof raw.bySpace === "object" ? { ...raw.bySpace } : {};
    const def = raw.def && Number.isFinite(Number(raw.def.width))
      ? { width: Number(raw.def.width), height: Number(raw.def.height) } : null;
    return { bySpace, def };
  }

  drawerSizeFor(space = this.space) {
    const { bySpace, def } = this.drawerSizes();
    const hit = bySpace[space ?? ""];
    return hit && Number.isFinite(Number(hit.width)) ? hit : def;
  }

  setDrawerSizeFor(size, space = this.space) {
    const { bySpace, def } = this.drawerSizes();
    bySpace[space ?? ""] = { width: Math.round(size.width), height: Math.round(size.height) };
    try { setShared(DRAWER_SIZE_KEY, { bySpace, def }); } catch {}
  }

  // 旧版本的尺寸是全局一份 { width, height }，无法知道它属于哪个工作区。
  // 第一次在某个工作区打开抽屉时把它归到该工作区（用户一直在用的那个保留旧大小），
  // 其他工作区回落到默认尺寸——不能当作所有工作区的默认值，否则看起来就像没分区。
  migrateDrawerSize(space) {
    let raw = null;
    try { raw = shared(DRAWER_SIZE_KEY); } catch {}
    if (!raw || typeof raw !== "object" || !Number.isFinite(Number(raw.width))) return;
    const bySpace = { [space ?? ""]: { width: Number(raw.width), height: Number(raw.height) } };
    try { setShared(DRAWER_SIZE_KEY, { bySpace, def: null }); } catch {}
  }

  setDrawerShared(open, space = null) {
    try {
      const st = { open, at: Date.now() };
      const sp = space ?? this.drawerSpace ?? this.space;
      if (sp) st.space = sp;
      setShared(DRAWER_KEY, st);
      this.drawerSeen = Number(shared(DRAWER_KEY)?.at) || this.drawerSeen;
    } catch {}
  }

  // 开始拖动调大小：窗口本身要跟手变，但窗口没有 resize API。关掉当前窗口，
  // 用上限尺寸 + frame none 重开成透明外壳（dragMode 实例），目标尺寸在壳里
  // 1:1 画；拖动中的 mousemove 继续更新 drawerSize，壳随之变化；松手 applyDrawerSize
  // 再重开成最终尺寸的常规窗口。位置由同 key 保持（左上角锚定）。
  beginDragShell(cx) {
    if (!this.drawerWindow || this.dragMode || !props()?.overlay) return;
    const size = this.drawerSize ?? { width: 760, height: 620 };
    // 壳开在原窗口的位置上，拖动开始不跳位。at 与 mousemove 的 bounds 同为窗口坐标
    // （实测 at={300,200} 落在窗口坐标 (300,200)，是布局 px 的 1.2 倍），不换算；
    // 拿不到位置时交给 Herdr 居中。
    const rb = this.rootBounds;
    const at = Number.isFinite(rb?.x) && Number.isFinite(rb?.y) ? { x: rb.x, y: rb.y } : null;
    // 先把状态、快照与抽屉标记落好再开壳：壳实例不读内容，快照留给松手后的常规实例。
    this.persistState();
    this.saveDrawerSnap();
    this.setDrawerShared(true);
    this.suppressDrawerClose = true;
    const current = props()?.overlay;
    try { if (current) closeOverlay(current); } catch {}
    try {
      const id = openOverlay({
        mod: "code-editor",
        kind: "window",
        key: this.drawerKeyName(),
        width: DRAWER_MAX_W,
        height: DRAWER_MAX_H,
        frame: "none",
        ...(at ? { at } : {}),
        props: {
          drawer: true,
          dragMode: true,
          drawerKey: this.drawerKeyName(),
          drawerSpace: this.drawerSpace ?? this.space,
          width: DRAWER_MAX_W,
          height: DRAWER_MAX_H,
          dragSize: { width: size.width, height: size.height },
          dragResize: this.drawerResize,
        },
      });
      this.drawerOverlay = id;
    } catch {
      // 开壳失败：回退成「恢复常驻侧栏」，别留下窗口没了、侧栏也藏着的状态。
      this.suppressDrawerClose = false;
      this.setDrawerShared(false);
      run("layout.show", { id: "panel" });
      return;
    }
    cx.notify();
  }

  sleepForDrawer() {
    if (this.drawerSleep) return;
    this.drawerSleep = true;
    this.watch?.pending?.cancel();
    this.watch = null;
    this.watchRoot = null;
    this.groupBounds = {};
  }

  // 400ms 一拍：窗口副本关闭（停靠）后，把常驻侧栏放回来。
  pollDrawer(cx) {
    if (this.drawerWindow) return;
    let st = null;
    try { st = shared(DRAWER_KEY); } catch {}
    if (!st || typeof st !== "object") return;
    const at = Number(st.at) || 0;
    if (at <= this.drawerSeen) return;
    this.drawerSeen = at;
    if (st.open === true) this.sleepForDrawer();
    else if (this.drawerSleep) this.wakeFromDrawer(cx);
  }

  // 悬浮形态按工作区记忆：窗口开着但当前工作区不是它的 → 关闭（保留原工作区的记忆，
  // 切回时自动重开）；当前工作区记忆为悬浮且没有窗口 → 打开。
  // 休眠中也跑：常驻实例是唯一能发起这两件事的实例。
  pollDrawerSpace(cx) {
    if (this.drawerWindow) return;
    const active = spaces().find((s) => s.active)?.id ?? null;
    if (!active) return;
    let st = null;
    try { st = shared(DRAWER_KEY); } catch {}
    if (st && st.open === true) {
      if (st.space && st.space !== active) {
        const id = st.id ?? this.drawerOverlay;
        if (id) { try { closeOverlay(id); } catch {} }
      }
      return;
    }
    if (this.drawerWanted(active)) {
      // 本实例的 workspace 还没切到该工作区时先不动：openDrawer 会 persistState，
      // 抢先打开会把旧工作区的内容写进状态；等 refreshIfDue 切好（下一拍）再开。
      if (this.space !== active) return;
      // sleepForDrawer 期间 watch 停了，但 openDrawer 只依赖持久化状态与快照，可以直接开。
      if (!this.drawerOverlay) this.openDrawer(cx);
    }
  }

  // 哪些工作区记为「悬浮」：shared + localStorage 镜像；窗口副本的 close() 也会读写。
  loadDrawerSpaces() {
    let s = null;
    try { s = shared(DRAWER_SPACES_KEY); } catch {}
    if (!s || typeof s !== "object" || Array.isArray(s)) {
      try { s = JSON.parse(localStorage.getItem(DRAWER_SPACES_STORE) ?? "null"); } catch {}
    }
    const out = {};
    if (s && typeof s === "object" && !Array.isArray(s)) {
      for (const [space, on] of Object.entries(s)) if (on === true) out[space] = true;
    }
    return out;
  }

  drawerWanted(space) {
    return Boolean(this.loadDrawerSpaces()[space]);
  }

  setDrawerWanted(space, on) {
    if (!space) return;
    const map = this.loadDrawerSpaces();
    if (on) map[space] = true; else delete map[space];
    try { setShared(DRAWER_SPACES_KEY, map); } catch {}
    try { localStorage.setItem(DRAWER_SPACES_STORE, JSON.stringify(map)); } catch {}
  }

  wakeFromDrawer(cx) {
    this.drawerSleep = false;
    this.drawerOverlay = null;
    // 窗口副本可能开/关了页签、改了草稿、切了工作区：以它写的 shared 为准重建。
    const saved = this.loadState();
    if (saved.space !== null) this.space = saved.space;
    if (saved.root) this.root = toPosix(saved.root);
    this.on = saved.on ?? this.on;
    this.releaseAllEditors();
    this.groups = saved.groups.map((sg) => this.makeGroup(sg.tabs, sg.active));
    if (!this.groups.length) this.groups.push(this.makeGroup());
    this.nextGroupId = this.groups.length + 1;
    this.activeGroup = this.groups[clamp(saved.activeGroup ?? 0, 0, this.groups.length - 1)].id;
    this.drafts = { ...saved.drafts };
    this.dirty = new Set(Object.keys(this.drafts));
    this.expected.clear();
    this.diskTexts.clear();
    this.images.clear();
    this.imageStamps.clear();
    this.imageSizes.clear();
    this.cursors.clear();
    this.conflicts.clear();
    // 窗口副本停靠时留了快照：先同步载入，页签与预览立即可见，随后再静默刷新。
    this.consumeDrawerSnap();
    // 行容器 id 带 epoch：重建树而不是按位置配对。
    this.treeEpoch = (this.treeEpoch ?? 0) + 1;
    for (const g of this.groups) {
      if (g.tabs.length && g.active >= 0) this.restoreActiveInGroup(g, cx);
    }
    this.startWatch(cx);
    this.loadRoot(cx);
    cx.notify();
  }

  // 窗口副本关闭时（Herdr 在关闭时调用 close）：
  // - 调大小/重开：suppressDrawerClose 挡掉，不算关闭；
  // - 切走工作区（active ≠ 窗口所属 space）：只保存快照与标记，保留该工作区的悬浮记忆，
  //   新工作区的侧栏显隐由常驻实例按它自己的记忆恢复；
  // - 停靠 / 全屏 / 收起（标题栏按钮）：清掉悬浮记忆，再按动作恢复布局。
  async close(cx) {
    if (!this.drawerWindow || this.orphanDrawer) return;
    if (this.suppressDrawerClose) return;
    // 窗口关闭后常驻实例会唤醒并重建：留一份快照，让它也同步拿到内容。
    this.saveDrawerSnap();
    this.setDrawerShared(false);
    const active = spaces().find((s) => s.active)?.id ?? null;
    const mine = this.drawerSpace ?? this.space ?? null;
    if (mine && active && active !== mine) return;
    this.setDrawerWanted(mine, false);
    const act = this.drawerCloseAction ?? "dock";
    const tree = layout();
    const panel = findLayoutNode(tree, "panel");
    const main = findLayoutNode(tree, "main");
    if (act === "full") {
      // 全屏编辑器：侧栏占满、终端区隐藏（和常驻标题栏的全屏一致）。
      if (panel && panel.hidden === true) run("layout.show", { id: "panel" });
      this.panelWidth = Number(panel?.size?.px) || this.panelWidth || 520;
      try { setShared("code-editor.panelWidth", this.panelWidth); } catch {}
      if (panel && !(Number(panel.size?.weight) === 1)) run("layout.resize", { id: "panel", weight: 1 });
      if (main && main.hidden !== true) run("layout.hide", { id: "main" });
      return;
    }
    if (act === "hide") {
      // 收起侧栏：终端区必须可见（悬浮时 panel 本来就隐藏着）。
      if (main && main.hidden === true) run("layout.show", { id: "main" });
      if (panel && panel.hidden !== true) run("layout.hide", { id: "panel" });
      return;
    }
    // 停靠：放回常驻侧栏。
    this.leaveMaximize(tree);
    if (panel && panel.hidden === true) run("layout.show", { id: "panel" });
  }

  // 把当前实例已读好的内容存成一次性快照（只放小数据：文本按大小截断）。
  // 拖动外壳实例没有内容（不读盘），写快照会覆盖掉 beginDragShell 存好的完整快照。
  saveDrawerSnap() {
    if (this.dragMode) return;
    const texts = {};
    let total = 0;
    for (const [rel, text] of this.diskTexts) {
      if (typeof text !== "string") continue;
      if (text.length > 131072) continue;
      total += text.length;
      if (total > 262144) break;
      // 位图的正文是空串，也要带上：新实例据此走同步建编辑器、直接渲染缓存图片。
      texts[rel] = text;
    }
    const entries = {};
    let rows = 0;
    for (const [rel, list] of this.entries) {
      if (!Array.isArray(list)) continue;
      rows += list.length;
      if (rows > 3000) break;
      entries[rel] = list.map((e) => ({ name: e.name, dir: Boolean(e.dir) }));
    }
    try {
      setShared(DRAWER_SNAP_KEY, {
        images: Object.fromEntries(this.images),
        stamps: Object.fromEntries(this.imageStamps),
        sizes: Object.fromEntries(this.imageSizes),
        texts,
        entries,
        folders: [...this.folders],
        marks: this.marks ?? {},
        rootLoaded: Boolean(this.rootLoaded),
        limited: Boolean(this.limited),
      });
    } catch {}
  }

  // 取用并清掉快照。目标映射必须先于调用创建好。
  consumeDrawerSnap() {
    let snap = null;
    try { snap = shared(DRAWER_SNAP_KEY); } catch {}
    if (!snap || typeof snap !== "object") return;
    try { setShared(DRAWER_SNAP_KEY, null); } catch {}
    for (const [rel, p] of Object.entries(snap.images ?? {})) if (typeof p === "string" && p) this.images.set(rel, p);
    for (const [rel, s] of Object.entries(snap.stamps ?? {})) if (typeof s === "string" && s) this.imageStamps.set(rel, s);
    for (const [rel, sz] of Object.entries(snap.sizes ?? {})) {
      const w = Number(sz?.width), h = Number(sz?.height);
      if (w > 0 && h > 0) this.imageSizes.set(rel, { width: w, height: h });
    }
    for (const [rel, t] of Object.entries(snap.texts ?? {})) if (typeof t === "string") this.diskTexts.set(rel, t);
    for (const [rel, list] of Object.entries(snap.entries ?? {})) {
      if (!Array.isArray(list)) continue;
      this.entries.set(rel, list.filter((e) => e && typeof e.name === "string").map((e) => ({ name: e.name, dir: Boolean(e.dir) })));
    }
    if (Array.isArray(snap.folders)) this.folders = new Set(snap.folders.filter((x) => typeof x === "string"));
    if (snap.marks && typeof snap.marks === "object") this.marks = snap.marks;
    if (snap.rootLoaded === true) this.rootLoaded = true;
    this.limited = Boolean(snap.limited);
  }

  // 松手时应用新尺寸：关掉旧窗口，用同一个 key 和新的 width/height 重开（位置由 key 记住）。
  // suppressDrawerClose 保持为 true：旧实例的 close() 是异步到的，重置早了会被当成「停靠」。
  applyDrawerSize(cx) {
    const size = this.drawerSize;
    this.drawerResize = null;
    if (!size || !props()?.overlay) return;
    size.width = clamp(Math.round(size.width), 420, 1600);
    size.height = clamp(Math.round(size.height), 320, 1200);
    // 记回打开抽屉的那个工作区（窗口开着期间用户可能切了 space）。
    this.setDrawerSizeFor(size, this.drawerSpace ?? this.space);
    // 重开的新实例从这里同步拿到已读内容，预览区不再先空白再重新加载。
    this.saveDrawerSnap();
    this.suppressDrawerClose = true;
    // 同 key 直接重开会抛错，先关掉再开；这次关闭触发的 close() 被 suppress 挡掉。
    const current = props()?.overlay;
    try { if (current) closeOverlay(current); } catch {}
    try {
      openOverlay({
        mod: "code-editor",
        kind: "window",
        key: this.drawerKeyName(),
        width: size.width,
        height: size.height,
        props: {
          drawer: true, width: size.width, height: size.height,
          drawerKey: this.drawerKeyName(), drawerSpace: this.drawerSpace ?? this.space,
        },
      });
    } catch {
      // 重开失败不能留下「窗口没了、侧栏也隐藏」的状态。
      this.suppressDrawerClose = false;
      this.setDrawerShared(false);
      run("layout.show", { id: "panel" });
      return;
    }
    cx.notify();
  }

  // 拖动中的外壳：窗口是 frame none 的上限尺寸透明窗口，这里 1:1 画目标尺寸的窗口卡片。
  // 卡片右/下边缘跟着鼠标走（桌面窗口拖边缘的效果）；松手后 applyDrawerSize 换成常规窗口。
  // 单位：on_size_change 报窗口坐标（实测是布局 px 的 1.2 倍），而 drawerSize 是布局 px。
  // 用「请求宽度 / 实测宽度」校准出窗口实际的布局尺寸：没被缩小时就是上限尺寸；
  // 被主窗口缩小时按实际大小绘制，卡片始终装在窗口内。
  renderDragShell(t) {
    const s = this.drawerSize ?? { width: 760, height: 620 };
    const w = Math.round(s.width), h = Math.round(s.height);
    const rbW = Number(this.rootBounds?.w) || 0, rbH = Number(this.rootBounds?.h) || 0;
    const reqW = Number(props()?.width) || DRAWER_MAX_W, reqH = Number(props()?.height) || DRAWER_MAX_H;
    const scale = rbW > 0 ? rbW / reqW : 1;
    const bw = rbW > 0 ? rbW / scale : reqW, bh = rbH > 0 ? rbH / scale : reqH;
    const fit = Math.min(1, (bw - 6) / w, (bh - 6) / h);
    const pw = Math.max(1, Math.round(w * fit)), ph = Math.max(1, Math.round(h * fit));
    return v_flex().id("ce-drag-root").size_full().relative()
      .on_size_change((size) => {
        if (!size) return;
        const rb = this.rootBounds ?? { x: 0, y: 0, w: 0, h: 0 };
        this.rootBounds = { x: rb.x, y: rb.y, w: size.width, h: size.height };
      })
      .on_window_mouse_move((event, cx) => { this.onWindowMove(event, cx); })
      .on_window_mouse_up("left", (_event, cx) => this.onWindowUp(cx))
      .child(v_flex().id("ce-drag-shell").absolute().left(0).top(0).w(pw).h(ph)
        .rounded(10).border_1().border_color(t.border).bg(t.background).overflow_hidden()
        .child(h_flex().id("ce-drag-head").h(36).flex_none().px(12).gap(8).items_center()
          .border_b(1).border_color(t.border)
          .child(div().text_size(13).font_semibold().child("文件"))
          .child(div().flex_1())
          .child(div().text_size(12).text_color(t.dim).child(`${w} × ${h}${fit < 1 ? " · 缩小显示" : ""}`)))
        .child(v_flex().id("ce-drag-body").flex_1().items_center().justify_center()
          .child(div().text_size(12).text_color(t.dim).child("松开鼠标应用大小"))));
  }

  // 窗口四边 + 四角的缩放手柄（元素级 on_mouse_down，和右下角手柄同一套，实测可触发）。
  // 左/上边缘拖动只改宽高：窗口位置由 Herdr 保持，结果仍是左上角锚定（轮廓即最终位置）。
  renderDrawerGrips(t) {
    const start = (dir) => (event, cx) => {
      cx.stop_propagation();
      const size = this.drawerSize ?? { width: 760, height: 620 };
      this.drawerResize = { dir, x: event.position.x, y: event.position.y, width: size.width, height: size.height };
      this.beginDragShell(cx);
    };
    const arm = (id, dir, cursor) => cursor(
      div().id(id).absolute().hover((s) => s.bg(withAlpha(t.accent, "33")))
        .on_mouse_down("left", start(dir))
    );
    return [
      arm("ce-grip-n", "n", (el) => el.left(16).right(16).top(0).h(5).cursor_ns_resize()),
      arm("ce-grip-s", "s", (el) => el.left(16).right(16).bottom(0).h(5).cursor_ns_resize()),
      arm("ce-grip-w", "w", (el) => el.top(16).bottom(16).left(0).w(5).cursor_ew_resize()),
      arm("ce-grip-e", "e", (el) => el.top(16).bottom(16).right(0).w(5).cursor_ew_resize()),
      arm("ce-grip-nw", "nw", (el) => el.left(0).top(0).w(16).h(16).cursor_nwse_resize()),
      arm("ce-grip-ne", "ne", (el) => el.right(0).top(0).w(16).h(16).cursor_nesw_resize()),
      arm("ce-grip-sw", "sw", (el) => el.left(0).bottom(0).w(16).h(16).cursor_nesw_resize()),
      arm("ce-grip-se", "se", (el) => el.right(0).bottom(0).w(18).h(18).cursor_nwse_resize()
        .flex().items_end().justify_end().p(3)
        .child(div().w(8).h(8).border_r(2).border_b(2).border_color(t.muted))),
    ];
  }

  // 侧栏状态按 space 记忆：收起（closed）/ 展开（open）/ 全屏（full，终端区 main 隐藏）。
  // panel 隐藏时这个 View 不渲染，但定时器仍在跑，所以 timer 和 render 都调用这里。
  syncPanel(cx = null) {
    // overlay 里打开的副本不拥有布局里的侧栏。
    if (props()?.overlay) return;
    // 当前工作区记忆为「悬浮」：侧栏显隐交给抽屉窗口（pollDrawerSpace 负责开关），
    // 不能按常驻记忆把 panel 恢复出来，否则会和悬浮窗双份显示。
    const active = spaces().find((s) => s.active)?.id ?? null;
    if (active && this.drawerWanted(active)) return;
    const tree = layout();
    const target = tree ? findLayoutBlock(tree, "code-editor") : null;
    if (!target || !target.ancestors.includes("panel")) return;
    const node = findLayoutNode(tree, "panel");
    if (!node) return;
    const main = findLayoutNode(tree, "main");
    const space = spaces().find((s) => s.active)?.id ?? null;
    const visible = node.hidden !== true;
    // 侧栏从收起到重新展开时补一次 autoReveal（VS Code：资源管理器重新出现时定位到活动文件）。
    // 只在同一工作区内补：切工作区时保留各自的树滚动位置。首拍不触发（null 不算“曾经收起”）。
    const wasVisible = this.panelSeenVisible;
    this.panelSeenVisible = visible;
    const prevSpace = this.panel?.space ?? null;
    const full = visible && main?.hidden === true;
    const cur = !visible ? "closed" : full ? "full" : "open";
    // 全屏时 panel 被改成 weight 1，展开宽度要单独记住，退出全屏/收起时靠它还原。
    if (cur === "open") {
      const px = Number(node.size?.px);
      if (Number.isFinite(px) && px > 0) this.panelWidth = px;
    }
    const step = panelStep({ ...this.panel, mem: this.panelMem }, cur, space, Date.now());
    if (step.remember) {
      this.panelMem[step.remember.space] = step.remember.state;
      this.persistPanels();
    }
    if (step.action) this.applyPanelState(step.action, tree);
    // 终端区与侧栏同时隐藏 = 工作区整片空白（全屏时点顶部「文件」按钮收起侧栏，
    // 或上次异常退出留下的状态都会到这一步）。侧栏既然收起了，终端区就不该继续隐藏。
    else if (!visible && main?.hidden === true) this.leaveMaximize(tree);
    // 侧栏从收起到重新展开时补一次 autoReveal（VS Code：资源管理器重新出现时定位到活动文件）。
    // 这里只记标记：render 也会调用本函数（没有 cx），由 400ms 定时器统一消费——
    // 否则跳变会先被 render 的调用改掉 seen，持 cx 的定时器就再也看不到它。
    // 只在同一工作区内补：切工作区时保留各自的树滚动位置。
    if (wasVisible === false && visible && prevSpace === space && !step.action) this.panelRevealPending = true;
    this.panel = { space: step.space, seen: step.seen, pending: step.pending };
  }

  // 把侧栏切到某个 space 记住的状态：show=展开、hide=收起、full=全屏。
  // 全屏是布局级动作（隐藏终端区 + panel weight 1），退出时先还原宽度，
  // 否则之后再显示侧栏会用 weight 1 占满整行。
  applyPanelState(action, tree = layout()) {
    const panel = findLayoutNode(tree, "panel");
    const main = findLayoutNode(tree, "main");
    if (!panel || !main) return;
    const visible = panel.hidden !== true;
    if (action === "full") {
      if (!visible) run("layout.show", { id: "panel" });
      if (visible && main.hidden === true) return;
      this.panelWidth = Number(panel.size?.px) || this.panelWidth || 520;
      run("layout.hide", { id: "main" });
      run("layout.resize", { id: "panel", weight: 1 });
      return;
    }
    // 收起和展开都要求终端区可见：main 被隐藏（全屏，或侧栏收起后残留的空白状态）时先还原。
    this.leaveMaximize(tree);
    if (action === "hide") {
      if (visible) run("layout.hide", { id: "panel" });
    } else if (!visible) {
      run("layout.show", { id: "panel" });
    }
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
      groups: this.groups.map((g) => ({ tabs: g.tabs.map((tab) => ({ ...tab })), active: g.active })),
      activeGroup: Math.max(0, this.groups.findIndex((g) => g.id === this.activeGroup)),
      drafts: { ...this.drafts },
      diskTexts: new Map(this.diskTexts),
      images: new Map(this.images),
      imageStamps: new Map(this.imageStamps),
      cursors: new Map(this.cursors),
      loaded: this.rootLoaded,
      // 文件树的滚动偏移（px）：切回这个 space 时回到原来的位置。
      scrollTop: this.treeScrollTop(),
      savedAt: Date.now(),
    };
  }

  // 文件树当前滚动偏移；读不到（还没布局）时算 0。
  treeScrollTop() {
    try {
      const y = Number(this.treeScroll.offset?.()?.y);
      return Number.isFinite(y) && y > 0 ? Math.round(y) : 0;
    } catch { return 0; }
  }

  // 切走时把整棵工作区状态存进内存缓存，切回时立即还原（树、展开项、页签、草稿、已读文本）。
  saveWorkspace() {
    const key = this.workspaceKey();
    if (!key || (!this.rootLoaded && this.entries.size === 0)) return;
    this.workspaceCache.set(key, this.snapshot());
    if (this.workspaceCache.size > 8) {
      const oldest = [...this.workspaceCache.entries()].sort((a, b) => a[1].savedAt - b[1].savedAt)[0];
      if (oldest) this.workspaceCache.delete(oldest[0]);
    }
  }

  restoreWorkspace(cx) {
    const key = this.workspaceKey();
    const snap = key ? this.workspaceCache.get(key) : null;
    if (!snap) return false;
    this.groups = snap.groups.map((sg) => this.makeGroup(sg.tabs.map((tab) => ({ ...tab })), sg.active));
    if (!this.groups.length) this.groups.push(this.makeGroup());
    this.activeGroup = this.groups[clamp(snap.activeGroup ?? 0, 0, this.groups.length - 1)].id;
    this.drafts = { ...snap.drafts };
    this.dirty = new Set(Object.keys(this.drafts));
    this.diskTexts = new Map(snap.diskTexts);
    this.images = new Map(snap.images ?? []);
    this.imageStamps = new Map(snap.imageStamps ?? []);
    this.cursors = new Map(snap.cursors);
    // 每个分组恢复自己的当前页签（已读过的文件直接用缓存文本立即显示，其余异步读盘）。
    for (const g of this.groups) {
      if (g.tabs.length && g.active >= 0) this.restoreActiveInGroup(g, cx);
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
    this.restoreScroll = snap.scrollTop ?? 0;
    return true;
  }

  resetWorkspace(cx) {
    if (this.find?.open) this.closeFind(cx, false);
    this.releaseAllEditors();
    this.groups = [this.makeGroup()];
    this.activeGroup = this.groups[0].id;
    this.tabDrag = null;
    this.groupBounds = {};
    this.tabBarBounds = {};
    this.tabBounds = {};
    this.rootBounds = null;
    this.drafts = {};
    this.dirty.clear();
    this.expected.clear();
    this.diskTexts.clear();
    this.images.clear();
    this.imageStamps.clear();
    this.imageSizes.clear();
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
    this.restoreScroll = 0;
    this.restoreWorkspace(cx);
    this.persistState();
    if (this.root) this.loadRoot(cx);
    // 树滚动位置随 workspace 快照保存：切回某个 space 时回到它原来的位置；没缓存的
    // 目录从顶部开始。旧行为一律回到顶部，切 space 看起来像“刷新了一下”。
    const top = this.restoreScroll ?? 0;
    cx.timer.after(60, (tcx) => {
      try { this.treeScroll.scroll_to_item(rowAtOffset(top, visibleRows(this).length)); } catch {}
      tcx.notify();
    });
    cx.notify();
  }

  loadRoot(cx) {
    if (!this.root) return;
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
          listed = await io.listDir(root, "", this.on);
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
        const git = await io.gitMarks(root, this.on);
        if (this.loadGen !== gen || this.root !== root) return;
        this.marks = git.marks || {};
        this.marksAt = Date.now();
        scx.notify();
        this.startWatch(scx);
        // 根目录刚重列过；切工作区/重载时，展开的子文件夹与打开的文件也要对上磁盘现状。
        this.refreshRestored(scx);
      });
    });
  }

  toggleFolder(rel, cx) {
    if (!this.root) return;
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
        const listed = await io.listDir(root, rel, this.on);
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

  releaseGroupEditor(g) {
    if (!g) return;
    const editor = g.editor;
    const rel = g.editorRel;
    if (editor) {
      try {
        if (rel) this.cursors.set(rel, editor.selected_range().start);
        if (rel && (this.dirty.has(rel) || this.drafts[rel] !== undefined)) {
          const value = editor.value();
          this.drafts[rel] = value.length > MAX_DRAFT ? value.slice(0, MAX_DRAFT) : value;
        }
      } catch {}
      try { editor.release(); } catch {}
    }
    g.editor = null;
    g.editorRel = null;
  }

  releaseAllEditors() {
    for (const g of this.groups) this.releaseGroupEditor(g);
  }

  // 为分组 g 的当前页签创建 EditorState（会先释放 g 原有的编辑器）。
  createGroupEditor(g, rel, diskText) {
    this.releaseGroupEditor(g);
    let text = isRaster(rel) ? "" : (this.drafts[rel] ?? diskText ?? "");
    if (text.length > MAX_DRAFT) {
      text = text.slice(0, MAX_DRAFT);
      this.truncated.add(rel);
      g.status = { kind: "error", message: "文件过大，已截断，无法保存" };
    } else {
      this.truncated.delete(rel);
    }
    const editor = createEditor(text, rel);
    g.editor = editor;
    g.editorRel = rel;
    const cursor = this.cursors.get(rel);
    if (cursor != null) {
      try {
        const offset = clamp(cursor, 0, editor.value().length);
        editor.set_selected_range({ start: offset, end: offset });
      } catch {}
    }
    editor.on("change", (_event, cx) => this.onEditorChange(rel, editor, cx));
    // 键盘焦点落到哪个分栏的编辑器，哪个分栏就是 active group（Ctrl+S 等快捷键按它路由）。
    // 编辑器可能被拖到别的分组（attachTab 转移 EditorState），所以这里按对象反查当前所在分组。
    editor.on("focus", (_event, cx) => {
      this.focusArea = "editor";
      const owner = this.groupByEditor(editor);
      if (!owner) return;
      if (this.activeGroup !== owner.id) {
        if (this.find?.open) this.closeFind(cx, false);
        this.activeGroup = owner.id;
        this.schedulePersist(cx);
        cx.notify();
      }
    });
  }

  createEditorFor(rel, diskText) {
    this.createGroupEditor(this.activeGroupObj(), rel, diskText);
  }

  onEditorChange(rel, editor, cx) {
    if (isRaster(rel)) return;
    let value = null;
    try { value = editor.value(); } catch {}
    const g = this.groupByEditor(editor) ?? this.activeGroupObj();
    // 撤销/编辑回到磁盘版本时不再是未保存状态：清掉 dirty 与草稿，保存按钮随之消失。
    const base = this.expected.get(rel) ?? this.diskTexts.get(rel);
    const backToDisk = value != null && base !== undefined && value === base;
    const wasDirty = this.dirty.has(rel) || this.drafts[rel] !== undefined;
    if (backToDisk) {
      this.dirty.delete(rel);
      delete this.drafts[rel];
      if (wasDirty) {
        g.status = this.conflicts.has(rel)
          ? { kind: "conflict", message: "外部已修改，未保存；请选择重新加载或覆盖保存" }
          : { kind: "clean" };
      }
    } else {
      this.dirty.add(rel);
      if (value != null) this.drafts[rel] = value.length > MAX_DRAFT ? value.slice(0, MAX_DRAFT) : value;
      if (!wasDirty) g.status = { kind: "dirty" };
    }
    // 查找条打开时，编辑文本后同步刷新匹配列表（不改变编辑器选区）。
    if (this.find?.open && editor === this.editor) {
      try {
        const f = this.find;
        f.matches = findMatches(value ?? "", f.query, { caseSensitive: f.caseSensitive });
        f.index = f.matches.length ? findIndexFrom(f.matches, editor.selected_range().start) : -1;
      } catch {}
    }
    this.schedulePersist(cx);
    cx.notify();
  }

  statusAfterLoad(g, rel) {
    g.status = this.conflicts.has(rel)
      ? { kind: "conflict", message: "外部已修改，未保存；请选择重新加载或覆盖保存" }
      : { kind: this.dirty.has(rel) ? "dirty" : "clean" };
  }

  // 统一落盘读取结果。位图的 expected 存内容戳，文本文件仍存正文，避免二进制比较退化。
  applyRead(rel, read, forceExpected = false) {
    this.diskTexts.set(rel, read.text);
    if (read.stamp) this.imageStamps.set(rel, read.stamp);
    else this.imageStamps.delete(rel);
    if (read.image) this.images.set(rel, read.image);
    else this.images.delete(rel);
    if (read.size) this.imageSizes.set(rel, read.size);
    else this.imageSizes.delete(rel);
    if (forceExpected || !this.expected.has(rel)) this.expected.set(rel, read.stamp ?? read.text);
  }

  // 恢复分组 g 当前页签的编辑器：有已读缓存直接同步建，否则异步读盘。
  restoreActiveInGroup(g, cx) {
    const rel = g.tabs[g.active]?.path ?? null;
    if (!rel) return;
    const disk = this.diskTexts.get(rel);
    if (disk !== undefined) {
      this.createGroupEditor(g, rel, disk);
      if (!this.expected.has(rel)) this.expected.set(rel, this.imageStamps.get(rel) ?? disk);
      this.statusAfterLoad(g, rel);
      return;
    }
    const root = this.rootFor(rel);
    cx.spawn(async (scx) => {
      const read = await io.readText(root, rel, this.on, this.yieldControl);
      if (g.tabs[g.active]?.path !== rel) return;
      if (read.error) {
        g.status = { kind: "error", message: read.error };
        scx.notify();
        return;
      }
      this.applyRead(rel, read);
      this.createGroupEditor(g, rel, read.text);
      this.statusAfterLoad(g, rel);
      scx.notify();
    });
  }

  activateInGroup(g, index, cx) {
    if (index < 0 || index >= g.tabs.length) return;
    if (index === g.active && g.editor) return;
    if (this.find?.open) this.closeFind(cx, false);
    this.releaseGroupEditor(g);
    g.active = index;
    const rel = g.tabs[index].path;
    const disk = this.diskTexts.get(rel);
    if (disk !== undefined) {
      this.createGroupEditor(g, rel, disk);
      if (!this.expected.has(rel)) this.expected.set(rel, this.imageStamps.get(rel) ?? disk);
      this.statusAfterLoad(g, rel);
      this.persistState();
      this.focusGroupEditor(g);
      cx.notify();
      return;
    }
    const root = this.rootFor(rel);
    cx.spawn(async (scx) => {
      const read = await io.readText(root, rel, this.on, this.yieldControl);
      if (g.tabs[g.active]?.path !== rel) return;
      if (read.error) {
        g.status = { kind: "error", message: read.error };
        scx.notify();
        return;
      }
      this.applyRead(rel, read);
      this.createGroupEditor(g, rel, read.text);
      this.statusAfterLoad(g, rel);
      this.persistState();
      this.focusGroupEditor(g);
      scx.notify();
    });
  }

  activate(index, cx) {
    this.activateInGroup(this.activeGroupObj(), index, cx);
  }

  // 点页签：先切 active group，再切页签；点当前页签只是把焦点交回该分栏编辑器。
  // 活动文件变化后在文件树里定位（VS Code 的 autoReveal）：点同一个分栏的当前页签不算变化；
  // 跨分栏点到另一个分栏的当前页签算活动文件切换，也定位一次。
  selectTab(g, index, cx) {
    const switchingGroup = this.activeGroup !== g.id;
    this.setActiveGroup(g.id, cx);
    if (index === g.active && g.editor) {
      this.focusGroupEditor(g);
      if (switchingGroup) this.revealActive(cx);
      cx.notify();
      return;
    }
    this.activateInGroup(g, index, cx);
    this.revealActive(cx);
  }

  // opts.reveal === false：从文件树自己打开的（树行 / 树菜单）不触发 autoReveal——
  // 行本来就可见，定位只会让刚点的行闪一下高亮（VS Code 也是只在活动文件被别处改变时定位）。
  async openFile(rel, line, column, cx, opts = null) {
    const path = toPosix(rel ?? "");
    if (!path) return;
    const reveal = opts?.reveal !== false;
    if (this.find?.open) this.closeFind(cx, false);
    const existing = this.findTab(path);
    if (existing) {
      // 文件已经开在某个分组里：切到那个分组激活页签；跳到某一行时预览模式下先切回源码。
      const tab = existing.g.tabs[existing.index];
      if (line != null && tab.mode === "preview") tab.mode = "source";
      this.setActiveGroup(existing.g.id, cx);
      this.activateInGroup(existing.g, existing.index, cx);
      if (line != null) this.locate(line, column, existing.g);
      // 点的就是当前页签时 activateInGroup 会直接返回；这里补一次焦点，
      // 让点了文件树里的当前文件之后快捷键依然生效。
      else this.focusGroupEditor(existing.g);
      if (reveal) this.revealActive(cx);
      return;
    }
    const root = this.rootFor(path);
    const read = await io.readText(root, path, this.on, this.yieldControl);
    if (read.error) {
      this.status = { kind: "error", message: read.error };
      notify({ title: "无法打开文件", body: `${path}: ${read.error}`, level: "error" });
      cx.notify();
      return;
    }
    const duplicate = this.findTab(path);
    if (duplicate) {
      this.setActiveGroup(duplicate.g.id, cx);
      this.activateInGroup(duplicate.g, duplicate.index, cx);
      if (line != null) this.locate(line, column, duplicate.g);
      else this.focusGroupEditor(duplicate.g);
      if (reveal) this.revealActive(cx);
      return;
    }
    const g = this.activeGroupObj();
    this.applyRead(path, read, true);
    g.tabs.push({ path, line: line ?? null, column: column ?? null, mode: defaultFileMode(path) });
    g.active = g.tabs.length - 1;
    this.createGroupEditor(g, path, read.text);
    this.persistState();
    if (line != null) this.locate(line, column, g);
    else this.focusGroupEditor(g);
    if (reveal) this.revealActive(cx);
    cx.notify();
  }

  // 预览里右键图片：把图片放进剪贴板，反馈走 toast（与大图窗口的复制一致）。
  copyImageFor(rel, ecx) {
    const image = this.images.get(rel);
    if (!image) return;
    ecx.spawn(async (scx) => {
      const r = await io.copyImage(`${appHome()}/${image}`);
      try { notify({ title: r.ok ? "已复制图片" : "复制图片失败", body: r.ok ? (rel || image) : r.message, level: r.ok ? "success" : "error" }); } catch {}
      scx.notify();
    });
  }

  // 点预览图：用 dialog 弹窗显示整幅图。overlay 是同一 mod 的 viewer 实例
  // （init 里按 props().viewer 早退），关闭按钮走 viewer 自己的 closeOverlay。
  openImageViewer(rel) {
    const image = this.images.get(rel);
    if (!image) return;
    try { if (this.viewerOverlay) closeOverlay(this.viewerOverlay); } catch {}
    try {
      this.viewerOverlay = openOverlay({
        mod: "code-editor",
        kind: "dialog",
        width: 0.85,
        height: 0.8,
        props: { viewer: "image", image, rel },
      });
    } catch { this.viewerOverlay = null; }
  }

  locate(line, column, g = this.activeGroupObj()) {
    if (!g.editor || line == null || isRaster(g.editorRel)) return;
    const text = g.editor.value();
    let start = lineOffset(text, line);
    if (column != null && column > 0) {
      let end = text.indexOf("\n", start);
      if (end < 0) end = text.length;
      start += Math.min(column - 1, Math.max(0, end - start));
    }
    g.editor.set_selected_range({ start, end: start });
    if (g.id === this.activeGroup) g.editor.focus();
    const tab = g.tabs[g.active];
    if (tab) {
      tab.line = line;
      tab.column = column ?? null;
    }
  }

  async refreshSvgPreview(rel, text, cx) {
    const hit = this.findTab(rel);
    if (!isSvg(rel) || !hit || hit.g.tabs[hit.index]?.mode !== "preview") return;
    const root = this.root;
    const cached = await io.cacheSvg(rel, text, this.yieldControl);
    if (this.root !== root) return;
    const current = this.findTab(rel);
    if (!current || current.g.tabs[current.index]?.mode !== "preview") return;
    if (cached.error) current.g.status = { kind: "error", message: `预览刷新失败：${cached.error}` };
    else {
      this.images.set(rel, cached.image);
      this.statusAfterLoad(current.g, rel);
    }
    cx.notify();
  }

  async saveCurrent(cx) {
    const rel = this.activeRel();
    const editor = this.editor;
    if (!rel || !editor || isRaster(rel)) return;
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
    const saved = await io.saveText(this.rootFor(rel), rel, text, expected, this.on, this.yieldControl);
    if (saved.ok) {
      this.expected.set(rel, text);
      this.diskTexts.set(rel, text);
      delete this.drafts[rel];
      this.dirty.delete(rel);
      this.conflicts.delete(rel);
      this.status = { kind: "clean" };
      this.persistState();
      await this.refreshSvgPreview(rel, text, cx);
      if (Date.now() - started > 200) notify({ title: "已保存", body: rel, level: "success" });
      this.focusGroupEditor(this.activeGroupObj());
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
      if (this.root && !this.loading) this.loadRoot(cx);
      return;
    }
    const read = await io.readText(this.rootFor(rel), rel, this.on, this.yieldControl);
    if (rel !== this.activeRel()) return;
    if (read.error) {
      this.status = { kind: "error", message: read.error };
      cx.notify();
      return;
    }
    this.applyRead(rel, read, true);
    delete this.drafts[rel];
    this.dirty.delete(rel);
    this.conflicts.delete(rel);
    if (this.find?.open) this.closeFind(cx, false);
    this.createEditorFor(rel, read.text);
    this.status = { kind: "clean" };
    this.persistState();
    this.focusGroupEditor(this.activeGroupObj());
    cx.notify();
  }

  async overwriteCurrent(cx) {
    const rel = this.activeRel();
    const editor = this.editor;
    if (!rel || !editor || isRaster(rel)) return;
    const fresh = await io.readText(this.rootFor(rel), rel, null, this.yieldControl);
    if (rel !== this.activeRel()) return;
    if (fresh.error) {
      this.status = { kind: "error", message: fresh.error };
      cx.notify();
      return;
    }
    const text = editor.value();
    this.status = { kind: "saving" };
    cx.notify();
    const saved = await io.saveText(this.rootFor(rel), rel, text, fresh.text, this.on, this.yieldControl);
    if (saved.ok) {
      this.expected.set(rel, text);
      this.diskTexts.set(rel, text);
      delete this.drafts[rel];
      this.dirty.delete(rel);
      this.conflicts.delete(rel);
      this.status = { kind: "clean" };
      this.persistState();
      await this.refreshSvgPreview(rel, text, cx);
      this.focusGroupEditor(this.activeGroupObj());
    } else if (saved.reason === "conflict") {
      this.conflicts.add(rel);
      this.status = { kind: "conflict", message: "文件仍被修改，请重新加载后再试" };
    } else {
      this.status = { kind: "error", message: saved.message || "保存失败" };
    }
    cx.notify();
  }

  closeTab(index, cx) {
    this.closeTabInGroup(this.activeGroupObj(), index, cx);
  }

  closeTabInGroup(g, index, cx) {
    const tab = g.tabs[index];
    if (!tab) return;
    const rel = tab.path;
    const isDirty = this.dirty.has(rel) || this.drafts[rel] !== undefined;
    if (isDirty) {
      const now = Date.now();
      if (!this.closeConfirm || this.closeConfirm.rel !== rel || now - this.closeConfirm.at > 2000) {
        this.closeConfirm = { rel, at: now };
        g.status = { kind: "dirty", message: "再次点击关闭以丢弃未保存的修改" };
        cx.notify();
        return;
      }
    }
    this.closeConfirm = null;
    if (this.find?.open) this.closeFind(cx, false);
    if (g.editorRel === rel) this.releaseGroupEditor(g);
    const prevActive = g.tabs[g.active]?.path ?? null;
    g.tabs.splice(index, 1);
    this.forgetFile(rel);
    if (g.active > index) g.active -= 1;
    else if (g.active === index) g.active = Math.min(index, g.tabs.length - 1);
    if (!g.tabs.length) {
      g.active = -1;
      g.status = { kind: "clean" };
    } else {
      if (g.active < 0) g.active = 0;
      this.activateInGroup(g, g.active, cx);
      // 关掉当前页签后新的活动文件也定位（VS Code 行为）；活动文件没变就不动。
      if (g.id === this.activeGroup && g.tabs[g.active]?.path !== prevActive) this.revealActive(cx);
    }
    this.pruneGroups(cx);
    this.persistState();
    cx.notify();
  }

  closeOthersInGroup(g, index, cx) {
    const keep = g.tabs[index];
    if (!keep) return;
    const removed = g.tabs.filter((_, i) => i !== index);
    const dirty = removed.some((t) => this.dirty.has(t.path) || this.drafts[t.path] !== undefined);
    if (dirty) {
      const now = Date.now();
      if (!this.othersConfirm || this.othersConfirm.gid !== g.id || this.othersConfirm.index !== index || now - this.othersConfirm.at > 2000) {
        this.othersConfirm = { gid: g.id, index, at: now };
        g.status = { kind: "dirty", message: "再次执行「关闭其他」以丢弃未保存的修改" };
        cx.notify();
        return;
      }
    }
    this.othersConfirm = null;
    if (this.find?.open) this.closeFind(cx, false);
    if (g.editorRel !== keep.path) this.releaseGroupEditor(g);
    const prevActive = g.tabs[g.active]?.path ?? null;
    g.tabs = [keep];
    g.active = 0;
    for (const t of removed) {
      if (!this.findTab(t.path)) this.forgetFile(t.path);
    }
    if (g.editorRel !== keep.path) this.activateInGroup(g, 0, cx);
    if (g.id === this.activeGroup && keep.path !== prevActive) this.revealActive(cx);
    this.persistState();
    cx.notify();
  }

  tabIsDirtyInGroup(g, index) {
    const path = g.tabs[index]?.path;
    return path != null && (this.dirty.has(path) || this.drafts[path] !== undefined);
  }

  // 批量关闭：菜单的「关闭右侧/关闭已保存/全部关闭」共用。有未保存页签时要求再执行一次。
  closeManyInGroup(g, indices, cx, key, label) {
    const list = [...new Set(indices)].filter((i) => i >= 0 && i < g.tabs.length).sort((a, b) => b - a);
    if (!list.length) return;
    if (list.some((i) => this.tabIsDirtyInGroup(g, i))) {
      const now = Date.now();
      if (!this.menuConfirm || this.menuConfirm.key !== key || now - this.menuConfirm.at > 3000) {
        this.menuConfirm = { key, at: now };
        g.status = { kind: "dirty", message: `再次执行「${label}」以丢弃未保存的修改` };
        cx.notify();
        return;
      }
    }
    this.menuConfirm = null;
    if (this.find?.open) this.closeFind(cx, false);
    const activePath = g.tabs[g.active]?.path ?? null;
    const removing = new Set(list.map((i) => g.tabs[i].path));
    if (activePath && removing.has(activePath)) this.releaseGroupEditor(g);
    g.tabs = g.tabs.filter((tab) => !removing.has(tab.path));
    for (const path of removing) {
      if (!this.findTab(path)) this.forgetFile(path);
    }
    if (!g.tabs.length) {
      g.active = -1;
      g.status = { kind: "clean" };
    } else {
      const kept = activePath ? g.tabs.findIndex((tab) => tab.path === activePath) : -1;
      g.active = kept >= 0 ? kept : Math.min(g.active, g.tabs.length - 1);
      if (g.active < 0) g.active = 0;
      if (g.editorRel !== g.tabs[g.active].path) this.activateInGroup(g, g.active, cx);
      if (g.id === this.activeGroup && g.tabs[g.active].path !== activePath) this.revealActive(cx);
    }
    this.pruneGroups(cx);
    this.persistState();
    cx.notify();
  }

  closeRight(g, index, cx) {
    const indices = [];
    for (let i = index + 1; i < g.tabs.length; i++) indices.push(i);
    this.closeManyInGroup(g, indices, cx, "closeRight", "关闭右侧标签页");
  }

  closeSaved(g, cx) {
    const indices = [];
    for (let i = 0; i < g.tabs.length; i++) if (!this.tabIsDirtyInGroup(g, i)) indices.push(i);
    this.closeManyInGroup(g, indices, cx, "closeSaved", "关闭已保存");
  }

  closeAll(g, cx) {
    this.closeManyInGroup(g, g.tabs.map((_, i) => i), cx, "closeAll", "全部关闭");
  }

  // 页签的源码/预览模式：Markdown 与图片共用；SVG 切预览时用当前文本刷新缓存。
  setModeInGroup(g, index, mode, cx) {
    const tab = g.tabs[index];
    if (!tab || (!isMarkdown(tab.path) && !isImage(tab.path))) return;
    const next = mode === "preview" ? "preview" : "source";
    if ((tab.mode === "preview" ? "preview" : "source") === next) return;
    if (isImage(tab.path) && this.find?.open) this.closeFind(cx, false);
    tab.mode = next;
    if (g.id === this.activeGroup && index === g.active) {
      if (next === "preview") {
        try { g.editor?.blur(); } catch {}
        this.handle.focus();
      } else {
        this.focusGroupEditor(g);
      }
    }
    this.persistState();
    if (next === "preview" && isSvg(tab.path)) {
      const text = g.editorRel === tab.path && g.editor
        ? g.editor.value()
        : (this.drafts[tab.path] ?? this.diskTexts.get(tab.path) ?? "");
      g.status = { kind: this.dirty.has(tab.path) ? "dirty" : "clean", message: "正在生成预览…" };
      cx.spawn(async (scx) => { await this.refreshSvgPreview(tab.path, text, scx); });
    } else if (isImage(tab.path)) {
      this.statusAfterLoad(g, tab.path);
    }
    cx.notify();
  }

  // 右键页签：弹出 ce-tab-menu（默认落在指针处）。菜单是独立 mod：
  // 复制路径、在资源管理器显示由它直接完成；关闭、预览、树定位、拆分经 shared 桥回本 mod。
  openTabMenu(g, index, cx) {
    const tab = g.tabs[index];
    if (!tab) return;
    const abs = this.absOf(tab.path);
    const rel = this.relFor(abs);
    let saved = 0;
    for (let i = 0; i < g.tabs.length; i++) if (!this.tabIsDirtyInGroup(g, i)) saved += 1;
    try {
      openOverlay({
        mod: "ce-tab-menu",
        kind: "popup",
        width: 252,
        // popup 默认高度只有 260px，菜单 10~11 项会裁切：按项数给出内容高度。
        height: isMarkdown(tab.path) || isImage(tab.path) ? 400 : 360,
        props: {
          index,
          group: Math.max(0, this.groups.indexOf(g)),
          path: abs,
          rel,
          relative: !isAbsolutePath(rel),
          name: baseName(tab.path),
          count: g.tabs.length,
          rightCount: g.tabs.length - 1 - index,
          savedCount: saved,
          dirty: this.tabIsDirtyInGroup(g, index),
          markdown: isMarkdown(tab.path),
          image: isImage(tab.path),
          mode: tab.mode === "preview" ? "preview" : "source",
          revealable: Boolean(this.root) && !isAbsolutePath(rel),
          canSplit: g.tabs.length > 1 || this.groups.length > 1,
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
    const gi = Number.isInteger(req.group) ? clamp(req.group, 0, this.groups.length - 1) : this.groups.indexOf(this.activeGroupObj());
    const g = this.groups[gi] ?? this.activeGroupObj();
    const index = Number(req.index);
    if (!Number.isInteger(index) || index < 0 || index >= g.tabs.length) return;
    switch (String(req.action ?? "")) {
      case "close": this.closeTabInGroup(g, index, cx); break;
      case "closeOthers": this.closeOthersInGroup(g, index, cx); break;
      case "closeRight": this.closeRight(g, index, cx); break;
      case "closeSaved": this.closeSaved(g, cx); break;
      case "closeAll": this.closeAll(g, cx); break;
      case "mode": this.setModeInGroup(g, index, req.mode, cx); break;
      case "splitRight": this.splitTabRight(g, index, cx); break;
      case "reveal": {
        const rel = g.tabs[index]?.path;
        if (rel && !isAbsolutePath(rel)) cx.spawn(async (scx) => { await this.revealPath(rel, scx); });
        break;
      }
    }
  }

  // 右键文件树：弹出 ce-tree-menu。复制路径、资源管理器由菜单直接做；新建/重命名/
  // 删除/粘贴/终端/预览/搜索经 shared("code-editor.treeMenu") 桥回本 mod 执行。
  openTreeMenu(path, entry, _event, cx) {
    if (!this.root) return;
    const abs = this.absOf(path);
    const rel = this.relInside(abs);
    if (rel === null) return;
    // 空白处右键 = 工作区根（path 为空串）：只给新建/粘贴等安全动作。
    const isRoot = rel === "";
    this.treeSelected = path || null;
    this.focusArea = "tree";
    try { this.handle.focus(); } catch {}
    const tab = this.findTab(path)?.g.tabs.find((item) => item.path === path) ?? null;
    const clip = this.fileClip;
    const canPaste = Boolean(clip) && (clip.on ?? null) === (this.on ?? null);
    const openHit = this.findTab(path);
    const canSplit = openHit ? openHit.g.tabs.length > 1 : this.activeGroupObj().tabs.length > 0;
    const markdown = !entry.dir && isMarkdown(path);
    const image = !entry.dir && isImage(path);
    const previewable = markdown || image;
    const preview = previewable && tab?.mode === "preview";
    // 根菜单：新建文件/文件夹、搜索、资源管理器、终端、粘贴、复制路径（8 行，远端少一行）；
    // 普通节点：文件夹 12 行 / 可预览文件 11 行 / 其它文件 10 行，远端少一行。
    const rows = isRoot
      ? (this.on != null ? 7 : 8)
      : (entry.dir ? 12 : previewable ? 11 : 10) - (this.on != null ? 1 : 0);
    const seps = isRoot ? 4 : entry.dir ? 5 : 4;
    try {
      openOverlay({
        mod: "ce-tree-menu",
        kind: "popup",
        width: 274,
        // popup 默认高度只有 260px：按行数与分隔线算足内容高度，避免末项被裁掉。
        height: rows * 30 + seps * 9 + 22,
        props: {
          mode: "menu",
          path: abs,
          rel,
          isRoot,
          name: entry.name,
          dir: Boolean(entry.dir),
          markdown,
          image,
          preview,
          remote: this.on != null,
          canPaste,
          canSplit,
        },
      });
    } catch {}
    cx.notify();
  }

  pollTreeMenu(cx) {
    let req;
    try { req = shared("code-editor.treeMenu"); } catch { return; }
    if (!req || typeof req !== "object" || !req.at) return;
    const at = Number(req.at);
    if (!Number.isFinite(at) || at <= this.treeMenuSeen) return;
    this.treeMenuSeen = at;
    if (!this.root) return;
    const abs = toPosix(String(req.path ?? ""));
    const rel = this.relInside(abs);
    if (rel === null) return; // 树已经切走：旧菜单的动作作废
    const dir = Boolean(req.dir);
    const value = typeof req.value === "string" ? req.value : "";
    const action = String(req.action ?? "");
    // 根菜单只开放安全动作：不允许对工作区根剪切/复制/重命名/删除。
    if (rel === "" && !["createFile", "createFolder", "search", "paste", "terminal"].includes(action)) return;
    switch (action) {
      case "createFile": cx.spawn(async (scx) => { await this.createNodeAt(rel, dir, value, "file", scx); }); break;
      case "createFolder": cx.spawn(async (scx) => { await this.createNodeAt(rel, dir, value, "folder", scx); }); break;
      case "rename": cx.spawn(async (scx) => { await this.renameNodeAt(rel, value, scx); }); break;
      case "delete": cx.spawn(async (scx) => { await this.deleteNodeAt(rel, scx); }); break;
      case "cut": this.setFileClip({ op: "cut", path: abs, rel, dir, on: this.on ?? null, at: Date.now() }, cx); break;
      case "copy": this.setFileClip({ op: "copy", path: abs, rel, dir, on: this.on ?? null, at: Date.now() }, cx); break;
      case "paste": cx.spawn(async (scx) => { await this.pasteInto(rel, dir, scx); }); break;
      case "terminal": {
        // herdr 的 run() 才是执行 app 命令（tab.new）的通道；hc 只跑程序。
        const target = dir ? abs : this.absOf(parentRel(rel));
        try { run("tab.new", { folder: toNative(target) }); }
        catch (error) {
          notify({ title: "无法在集成终端中打开", body: String(error?.message ?? error), level: "error" });
        }
        break;
      }
      case "search": this.openQuick(cx, rel || null); break;
      case "preview": cx.spawn(async (scx) => { await this.togglePreview(rel, scx); }); break;
      case "openSide": cx.spawn(async (scx) => { await this.openAside(rel, scx); }); break;
    }
  }

  // 右键菜单「新建」：rel 是右键的节点（文件夹，或文件的父文件夹），name 允许带子路径。
  async createNodeAt(rel, isDir, name, kind, cx) {
    const clean = cleanChildPath(name);
    if (!clean) {
      notify({ title: "名称无效", body: "不能为空，也不能包含 / \\ : * ? \" < > |", level: "error" });
      return;
    }
    const targetDir = isDir ? rel : parentRel(rel);
    const target = targetDir ? `${targetDir}/${clean}` : clean;
    const res = kind === "file"
      ? await io.createTextFile(this.root, target, this.on)
      : await io.createFolder(this.root, target, this.on);
    if (!res.ok) {
      notify({
        title: kind === "file" ? "新建文件失败" : "新建文件夹失败",
        body: res.reason === "exists" ? "同名目标已存在" : String(res.message ?? ""),
        level: "error",
      });
      return;
    }
    await this.refreshDirs([targetDir], cx);
    await this.refreshMarks(cx, true);
    await this.revealPath(target, cx);
    if (kind === "file") await this.openFile(target, null, null, cx);
    cx.notify();
  }

  async renameNodeAt(rel, name, cx) {
    const clean = cleanChildPath(name);
    if (!clean || clean.includes("/")) {
      notify({ title: "名称无效", body: "只支持同一文件夹内改名，不能包含 / 或非法字符", level: "error" });
      return;
    }
    const parent = parentRel(rel);
    const target = parent ? `${parent}/${clean}` : clean;
    if (target === rel) return;
    const res = await io.renamePath(this.root, rel, target, this.on);
    if (!res.ok) {
      notify({
        title: "重命名失败",
        body: res.reason === "exists" ? "同名目标已存在" : String(res.message ?? ""),
        level: "error",
      });
      return;
    }
    this.rekeyPath(rel, target);
    await this.refreshDirs([parent], cx);
    await this.refreshMarks(cx, true);
    this.persistState();
    cx.notify();
  }

  async deleteNodeAt(rel, cx) {
    const parent = parentRel(rel);
    const res = await io.deletePath(this.root, rel, this.on);
    if (!res.ok) {
      notify({ title: "删除失败", body: String(res.message ?? ""), level: "error" });
      return;
    }
    // 删除成功后再关页签：失败时（被占用等）保留打开的页签与草稿。
    this.closeTabsUnder(rel, cx);
    for (const key of [...this.dirty]) {
      if (key === rel || key.startsWith(`${rel}/`)) this.forgetFile(key);
    }
    for (const key of [...Object.keys(this.drafts)]) {
      if (key === rel || key.startsWith(`${rel}/`)) delete this.drafts[key];
    }
    this.folders = new Set([...this.folders].filter((folder) => folder !== rel && !folder.startsWith(`${rel}/`)));
    for (const key of [...this.entries.keys()]) {
      if (key === rel || key.startsWith(`${rel}/`)) this.entries.delete(key);
    }
    if (this.treeSelected && (this.treeSelected === rel || this.treeSelected.startsWith(`${rel}/`))) this.treeSelected = null;
    await this.refreshDirs([parent], cx);
    await this.refreshMarks(cx, true);
    this.persistState();
    cx.notify();
  }

  // 关闭路径（或该文件夹下所有文件）的页签。删除/移动前调用；草稿一并丢弃。
  closeTabsUnder(rel, cx) {
    const match = (path) => path === rel || path.startsWith(`${rel}/`);
    for (const g of this.groups) {
      if (!g.tabs.some((tab) => match(tab.path))) continue;
      if (g.editorRel && match(g.editorRel)) this.releaseGroupEditor(g);
      const kept = [];
      let active = -1;
      g.tabs.forEach((tab, i) => {
        if (match(tab.path)) return;
        if (i === g.active) active = kept.length;
        kept.push(tab);
      });
      g.tabs = kept;
      g.active = kept.length ? (active >= 0 ? active : clamp(g.active, 0, kept.length - 1)) : -1;
    }
    this.pruneGroups(cx);
    for (const g of this.groups) {
      if (g.tabs.length && g.active >= 0 && !g.editor) this.activateInGroup(g, g.active, cx);
    }
    this.persistState();
  }

  // 重命名/移动后，把页签与所有按路径索引的状态一起换到新路径。
  rekeyPath(from, to) {
    const mapKey = (key) => key === from || key.startsWith(`${from}/`) ? `${to}${key.slice(from.length)}` : key;
    for (const g of this.groups) {
      for (const tab of g.tabs) tab.path = mapKey(tab.path);
      if (g.editorRel) g.editorRel = mapKey(g.editorRel);
    }
    this.folders = new Set([...this.folders].map(mapKey));
    const entries = new Map();
    for (const [key, value] of this.entries) entries.set(mapKey(key), value);
    this.entries = entries;
    for (const map of [this.expected, this.diskTexts, this.images, this.imageStamps, this.cursors]) {
      const next = new Map();
      for (const [key, value] of map) next.set(mapKey(key), value);
      map.clear();
      for (const [key, value] of next) map.set(key, value);
    }
    for (const set of [this.dirty, this.conflicts, this.truncated]) {
      const next = [...set].map(mapKey);
      set.clear();
      for (const key of next) set.add(key);
    }
    const drafts = {};
    for (const [key, value] of Object.entries(this.drafts)) drafts[mapKey(key)] = value;
    this.drafts = drafts;
    this.treeSelected = this.treeSelected ? mapKey(this.treeSelected) : null;
    if (this.find?.autoPreview?.path) this.find.autoPreview.path = mapKey(this.find.autoPreview.path);
    if (this.reveal?.path) this.reveal.path = mapKey(this.reveal.path);
  }

  setFileClip(clip, cx) {
    this.fileClip = clip;
    try { setShared("code-editor.fileClip", clip); } catch {}
    if (cx) cx.notify();
  }

  // 粘贴：文件夹节点粘到其内部，文件节点粘到所在文件夹。剪切=移动，复制=复制。
  async pasteInto(rel, isDir, cx) {
    const clip = this.fileClip;
    if (!clip) return;
    if ((clip.on ?? null) !== (this.on ?? null)) {
      notify({ title: "无法粘贴", body: "剪贴板来自另一台机器", level: "error" });
      return;
    }
    const targetDirAbs = isDir ? this.absOf(rel) : this.absOf(parentRel(rel));
    const name = baseName(clip.path);
    const dst = `${targetDirAbs.replace(/\/+$/, "")}/${name}`;
    if (dst.toLowerCase() === String(clip.path).toLowerCase()) return;
    const move = clip.op === "cut";
    const res = await io.transferPath(clip.path, dst, move, this.on);
    if (!res.ok) {
      notify({
        title: move ? "移动失败" : "复制失败",
        body: res.reason === "exists" ? "目标文件夹里已有同名项目" : String(res.message ?? ""),
        level: "error",
      });
      return;
    }
    if (move) {
      const oldRel = this.relInside(clip.path);
      const newRel = this.relInside(dst);
      if (oldRel !== null && newRel !== null) this.rekeyPath(oldRel, newRel);
      this.setFileClip(null, cx);
    }
    const dirs = [];
    const targetRel = this.relInside(targetDirAbs);
    if (targetRel !== null) dirs.push(targetRel);
    const srcParentAbs = toPosix(clip.path).replace(/\/+$/, "").replace(/\/[^/]*$/, "");
    const sourceRel = this.relInside(srcParentAbs);
    if (sourceRel !== null) dirs.push(sourceRel);
    await this.refreshDirs(dirs, cx);
    await this.refreshMarks(cx, true);
    cx.notify();
  }

  // 树菜单「打开预览 / 返回源码」：没打开就先打开再切模式。
  async togglePreview(rel, cx) {
    if (!isMarkdown(rel) && !isImage(rel)) return;
    const hit = this.findTab(rel);
    if (hit) {
      const next = hit.g.tabs[hit.index]?.mode === "preview" ? "source" : "preview";
      this.setActiveGroup(hit.g.id, cx);
      this.setModeInGroup(hit.g, hit.index, next, cx);
      return;
    }
    await this.openFile(rel, null, null, cx, { reveal: false });
    const fresh = this.findTab(rel);
    if (fresh) this.setModeInGroup(fresh.g, fresh.index, "preview", cx);
  }

  // 树菜单「在侧边打开」：打开后把该页签拆到右侧新分栏（只有一个页签时拆不出来，菜单里置灰）。
  async openAside(rel, cx) {
    await this.openFile(rel, null, null, cx, { reveal: false });
    const hit = this.findTab(rel);
    if (!hit || hit.g.tabs.length <= 1) return;
    this.setActiveGroup(hit.g.id, cx);
    this.splitTabRight(hit.g, hit.index, cx);
  }

  // —— 分栏操作：向右拆分 / 跨分栏移动 / 同分栏重排 ——
  splitTabRight(g, index, cx) {
    const tab = g.tabs[index];
    if (!tab) return;
    if (g.tabs.length <= 1 && this.groups.length <= 1) return;
    this.setActiveGroup(g.id, cx);
    this.splitTabToNewGroup(g, tab.path, g, "right", cx);
  }

  // 把页签从所在分组取出，放进一个新分组（插在 target 分组的 side 一侧，默认右侧）。
  splitTabToNewGroup(src, path, target, side, cx) {
    const fromIndex = src.tabs.findIndex((t) => t.path === path);
    if (fromIndex < 0) return;
    if (src === target && src.tabs.length <= 1) return;
    const moved = this.detachTab(src, fromIndex);
    const ng = this.makeGroup();
    ng.tabs = [moved.tab];
    ng.active = 0;
    if (moved.editor) {
      ng.editor = moved.editor;
      ng.editorRel = moved.tab.path;
      this.statusAfterLoad(ng, moved.tab.path);
    }
    const ti = this.groups.indexOf(target);
    this.groups.splice(side === "left" ? ti : ti + 1, 0, ng);
    if (!src.tabs.length) {
      if (src !== target) this.pruneGroups(cx);
    } else if (!src.editor) {
      this.activateInGroup(src, src.active, cx);
    }
    if (!ng.editor) this.activateInGroup(ng, 0, cx);
    this.activeGroup = ng.id;
    this.focusGroupEditor(ng);
    this.persistState();
    cx.notify();
  }

  // 把页签插到分组 g 的第 index 位并设为 g 的当前页签。
  // 从别处取出的页签带着自己的 EditorState（editor）时直接挂上，保留撤销栈与光标。
  attachTab(g, index, tab, editor, cx) {
    const at = clamp(index, 0, g.tabs.length);
    if (g.editor && g.editor !== editor) this.releaseGroupEditor(g);
    g.tabs.splice(at, 0, tab);
    g.active = at;
    if (editor) {
      g.editor = editor;
      g.editorRel = tab.path;
      this.statusAfterLoad(g, tab.path);
    } else {
      g.editor = null;
      g.editorRel = null;
      this.activateInGroup(g, at, cx);
    }
  }

  // 从分组 g 取出第 index 个页签（连同它的 EditorState），并修正 active。
  detachTab(g, index) {
    const tab = g.tabs[index];
    let editor = null;
    if (g.editorRel === tab.path) {
      editor = g.editor;
      g.editor = null;
      g.editorRel = null;
    }
    g.tabs.splice(index, 1);
    if (!g.tabs.length) g.active = -1;
    else if (g.active > index) g.active -= 1;
    else if (g.active === index) g.active = Math.min(index, g.tabs.length - 1);
    if (g.tabs.length && g.active < 0) g.active = 0;
    return { tab, editor };
  }

  // 同组内重排：fromIndex 移到 toIndex（toIndex 按移动前的下标，插到该位置之前）。
  reorderTab(g, fromIndex, toIndex, cx) {
    const tab = g.tabs[fromIndex];
    if (!tab) return;
    const at = clamp(toIndex, 0, g.tabs.length);
    const finalIndex = clamp(at > fromIndex ? at - 1 : at, 0, g.tabs.length - 1);
    if (finalIndex === fromIndex) return;
    const moved = this.detachTab(g, fromIndex);
    if (g.active >= finalIndex && g.active >= 0) g.active += 1;
    g.tabs.splice(finalIndex, 0, moved.tab);
    if (moved.editor) {
      // 被拖的是当前页签：编辑器跟着走，保持撤销栈。
      g.editor = moved.editor;
      g.editorRel = moved.tab.path;
      g.active = finalIndex;
    } else if (!g.editor && g.active >= 0) {
      this.activateInGroup(g, g.active, cx);
    }
    this.persistState();
    cx.notify();
  }

  // 跨分组移动：源分组取走页签，插进目标分组的第 toIndex 位并激活它。
  moveTabBetweenGroups(src, dst, path, toIndex, cx) {
    const fromIndex = src.tabs.findIndex((t) => t.path === path);
    if (fromIndex < 0) return;
    if (src === dst) {
      this.reorderTab(src, fromIndex, toIndex, cx);
      return;
    }
    const moved = this.detachTab(src, fromIndex);
    const at = clamp(toIndex, 0, dst.tabs.length);
    this.attachTab(dst, at, moved.tab, moved.editor, cx);
    if (!src.tabs.length) this.pruneGroups(cx);
    else if (!src.editor) this.activateInGroup(src, src.active, cx);
    this.setActiveGroup(dst.id, cx);
    this.focusGroupEditor(dst);
    this.persistState();
    cx.notify();
  }

  // —— 页签拖拽：拖到其他分组页签条 = 移动/重排；拖到分组编辑区 = 在该分组右侧拆分 ——
  tabDragStart(g, index, event, cx) {
    const tab = g.tabs[index];
    if (!tab) return;
    const x = event.position?.x ?? 0;
    const y = event.position?.y ?? 0;
    this.tabDrag = {
      fromGroupId: g.id, fromIndex: index, path: tab.path,
      startX: x, startY: y, x, y, active: false, target: null,
    };
  }

  updateTabDrag(event, cx) {
    const d = this.tabDrag;
    if (!d) return;
    if (event.pressed_button && event.pressed_button !== "left") {
      this.finishTabDrag(cx);
      return;
    }
    const x = event.position?.x ?? d.x;
    const y = event.position?.y ?? d.y;
    if (!d.active) {
      if (Math.hypot(x - d.startX, y - d.startY) < 6) return;
      d.active = true;
    }
    d.x = x;
    d.y = y;
    d.target = this.dropTargetAt(x, y, d);
    cx.notify();
  }

  dropTargetAt(x, y, drag) {
    return dropTarget(
      this.groups.map((g) => ({ id: g.id, tabs: g.tabs.map((t) => t.path) })),
      { groups: this.groupBounds, tabBar: this.tabBarBounds, tabs: this.tabBounds },
      x, y, drag,
    );
  }

  finishTabDrag(cx) {
    const d = this.tabDrag;
    this.tabDrag = null;
    if (!d) return;
    const target = d.active ? (d.target ?? this.dropTargetAt(d.x, d.y, d)) : null;
    if (target) {
      if (this.find?.open) this.closeFind(cx, false);
      const src = this.groupById(d.fromGroupId);
      const dst = this.groupById(target.groupId);
      if (src && dst) {
        if (target.mode === "tab") this.moveTabBetweenGroups(src, dst, d.path, target.index, cx);
        else this.splitTabToNewGroup(src, d.path, dst, target.side ?? "right", cx);
      }
    }
    cx.notify();
  }

  // VS Code 的 autoReveal：活动文件变化后在文件树里展开父目录、滚动到该行并短暂高亮。
  // 触发点：切换/关闭页签、Ctrl+Tab、快速打开、链接跳转、工作区外打开后回退；侧栏收起时
  // 不展开（树不可见），重新展开时由 syncPanel 补一次。绝对路径（工作区外）没有可定位的行。
  revealActive(cx) {
    const rel = this.tabs[this.active]?.path;
    if (!rel || isAbsolutePath(rel)) return;
    if (!this.root || !this.treeVisible()) return;
    cx.spawn(async (scx) => { await this.revealPath(rel, scx); });
  }

  // 文件树是否可见：抽屉窗口里恒为可见；常驻实例看布局里 panel 是否被隐藏。
  treeVisible() {
    if (props()?.overlay) return true;
    const tree = layout();
    const target = tree ? findLayoutBlock(tree, "code-editor") : null;
    if (!target || !target.ancestors.includes("panel")) return false;
    return findLayoutNode(tree, "panel")?.hidden !== true;
  }

  // 展开目标路径上的文件夹，让行可见；树行随后短暂高亮。
  async revealPath(rel, cx) {
    if (!this.root) return;
    const root = this.root;
    // 连续切页签时只让最后一次定位生效：较慢的目录读取回来时不能把高亮/滚动拉回旧文件。
    const seq = (this.revealSeq = (this.revealSeq ?? 0) + 1);
    const parts = toPosix(rel).split("/").filter(Boolean);
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join("/");
      this.folders.add(dir);
      if (!this.entries.has(dir)) {
        let listed;
        try { listed = await io.listDir(root, dir, this.on); }
        catch (error) { listed = { entries: [], error: String(error?.message ?? error) }; }
        if (this.root !== root || seq !== this.revealSeq) return;
        this.entries.set(dir, listed.entries ?? []);
        if (listed.error) this.error = listed.error;
      }
    }
    if (this.root !== root || seq !== this.revealSeq) return;
    this.reveal = { path: rel, at: Date.now() };
    cx.notify();
    // 行直接挂在滚动区域下，按可见行下标滚动到目标。展开后的行要等这一帧布局完成
    // 才存在（ScrollHandle 用的是上一帧的子元素数量），所以延迟一帧再请求滚动。
    cx.timer.after(80, (tcx) => {
      if (seq !== this.revealSeq) return;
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
          // Windows 的 watch 路径带 \\?\ 长路径前缀，先归一化再比较（否则永远对不上）。
          const changed = paths.map((p) => watchPathPosix(p).toLowerCase());
          const rootLower = watch.root.toLowerCase();
          for (const rel of this.allTabs().map((t) => t.path)) {
            const abs = this.absOf(rel).toLowerCase();
            if (changed.includes(abs) || changed.includes(rootLower)) await this.checkExternal(rel, cx);
          }
          // 目录列表：新增/删除/重命名立刻反映到树里（只重列已加载的目录，
          // 目录里只有内容变化时 sameEntries 会跳过，不闪树也不丢滚动位置）。
          const dirs = dirsToRefresh(paths, watch.root, [...this.entries.keys()]);
          if (dirs.length) await this.refreshDirs(dirs, cx);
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
    const root = this.root;
    const read = await io.readText(this.rootFor(rel), rel, this.on, this.yieldControl);
    // 读盘期间切了工作区：结果属于旧空间，丢弃。
    if (this.root !== root) return;
    if (read.error) return;
    const expected = this.expected.get(rel);
    const incoming = read.stamp ?? read.text;
    if (expected === undefined) {
      this.applyRead(rel, read);
      return;
    }
    // 已打开的编辑器所在的 group（同一文件只开在一个分组里）。
    const showing = this.groupShowing(rel);
    if (incoming === expected) {
      if (this.conflicts.delete(rel) && showing && showing.status.kind === "conflict") {
        showing.status = { kind: this.dirty.has(rel) ? "dirty" : "clean" };
        cx.notify();
      }
      return;
    }
    if (this.dirty.has(rel)) {
      this.conflicts.add(rel);
      if (showing) {
        showing.status = { kind: "conflict", message: "外部已修改，未保存；请选择重新加载或覆盖保存" };
        cx.notify();
      }
      return;
    }
    const pos = showing && showing.editor && !isRaster(rel) ? lineColumn(showing.editor.value(), showing.editor.selected_range().start) : null;
    this.applyRead(rel, read, true);
    this.conflicts.delete(rel);
    if (showing) {
      this.createGroupEditor(showing, rel, read.text);
      if (pos) this.locate(pos.line, null, showing);
      showing.status = { kind: "clean" };
      cx.notify();
    }
  }

  async pollOpenFiles(cx) {
    const activeWindow = window()?.active !== false;
    const refocused = activeWindow && this.windowActive === false;
    this.windowActive = activeWindow;
    if (!activeWindow) return;
    if (!this.root) return;
    // 窗口重新回到前台：后台期间 watch 事件可能漏掉（或根本没有 watch），整体校正一次。
    if (refocused) { this.refreshRestored(cx); return; }
    if (this.on != null) return;
    if (this.watch && this.watchRoot === this.root) return;
    const tabs = this.allTabs();
    if (!tabs.length) return;
    for (const tab of tabs.slice()) await this.checkExternal(tab.path, cx);
  }

  // 重新列举一组已加载目录；内容真的变了才更新并重绘（保存只改内容时不闪树）。
  async refreshDirs(dirs, cx) {
    if (!this.root) return;
    const root = this.root;
    const list = [...new Set((dirs ?? []).filter((dir) => typeof dir === "string"))];
    // 一批事件最多补 24 个目录；剩下的留给后续事件。
    let changed = false;
    for (const dir of list.slice(0, 24)) {
      if (this.root !== root) return;
      const listed = await io.listDir(root, dir, this.on);
      if (this.root !== root) return;
      if (listed.error) {
        if (!dir && listed.error !== this.error) { this.error = listed.error; changed = true; }
        continue;
      }
      const prev = this.entries.get(dir);
      if (prev === undefined || !sameEntries(prev, listed.entries)) {
        this.entries.set(dir, listed.entries);
        changed = true;
      }
      if (!dir) {
        this.limited = listed.truncated;
        if (this.error) { this.error = null; changed = true; }
      }
    }
    if (changed) {
      this.pruneLoaded();
      await this.refreshMarks(cx);
      cx.notify();
    }
  }

  // 清掉父目录里已经不存在的展开项，避免删除文件夹后留下看不见的缓存。
  pruneLoaded() {
    if (!this.entries.has("")) return;
    const reachable = new Set();
    const walk = (prefix) => {
      for (const entry of this.entries.get(prefix) ?? []) {
        if (!entry.dir) continue;
        const path = prefix ? `${prefix}/${entry.name}` : entry.name;
        reachable.add(path);
        if (this.folders.has(path)) walk(path);
      }
    };
    walk("");
    for (const folder of [...this.folders]) {
      if (reachable.has(folder)) continue;
      this.folders.delete(folder);
      this.entries.delete(folder);
    }
    for (const key of [...this.entries.keys()]) {
      if (key && !this.folders.has(key)) this.entries.delete(key);
    }
  }

  // git 标记跟着目录刷新走：至多 3 秒一次；文件操作后强制刷新。
  async refreshMarks(cx, force = false) {
    if (!this.root) return;
    const now = Date.now();
    if (!force && now - (this.marksAt || 0) < 3000) return;
    const root = this.root;
    this.marksAt = now;
    const git = await io.gitMarks(root, this.on);
    if (this.root !== root) return;
    this.marks = git.marks || {};
    if (cx) cx.notify();
  }

  // 切换工作区/窗口重新聚焦后：把恢复出的展开目录与打开的文件校正到磁盘现状。
  // 根目录由 loadRoot 自己重列，这里只补子目录与文件内容。
  refreshRestored(cx) {
    if (!this.root) return;
    const root = this.root;
    const dirs = [...this.folders].slice(0, 24);
    cx.spawn(async (scx) => {
      if (dirs.length) await this.refreshDirs(dirs, scx);
      for (const tab of this.allTabs().slice()) {
        if (!this.root || this.root !== root) return;
        await this.checkExternal(tab.path, scx);
      }
      scx.notify();
    });
  }

  // 绝对路径在当前 root 内的相对形式；不在 root 内返回 null（root 本身为 ""）。
  relInside(abs) {
    if (!this.root) return null;
    const root = toPosix(this.root).replace(/\/+$/, "");
    const a = toPosix(abs);
    const rl = root.toLowerCase(), al = a.toLowerCase();
    if (al === rl) return "";
    if (al.startsWith(`${rl}/`)) return a.slice(root.length + 1);
    return null;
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
      const hit = this.findTab(rel);
      if (hit) {
        this.setActiveGroup(hit.g.id, cx);
        this.activateInGroup(hit.g, hit.index, cx);
        this.locate(request.line ?? null, request.column ?? null, hit.g);
        // 终端 Ctrl+点击跳转（Go to Definition 式导航）：文件树定位到目标文件。
        this.revealActive(cx);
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

  // scope：只搜某个子目录（文件树菜单的「在此文件夹中搜索文件…」），null = 整个工作区。
  openQuick(cx, scope = null) {
    if (!this.root) {
      this.status = { kind: "error", message: "未定位到文件夹" };
      cx.notify();
      return;
    }
    if (this.find?.open) this.closeFind(cx, false);
    this.quickScope = scope ? toPosix(scope).replace(/\/+$/, "") : null;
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
        const files = await io.repoFiles(root, this.on);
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
    const all = this.quickFiles || [];
    const scope = this.quickScope;
    const files = scope ? all.filter((path) => path === scope || path.startsWith(`${scope}/`)) : all;
    const scored = files
      .map((path) => ({ path, score: query ? fuzzyScore(query, path) : 1 }))
      .filter((item) => item.score > 0);
    scored.sort((a, b) => b.score - a.score || a.path.length - b.path.length || a.path.localeCompare(b.path));
    this.quickResults = scored.slice(0, 50).map((item) => item.path);
    this.quickIndex = clamp(this.quickIndex, 0, Math.max(0, this.quickResults.length - 1));
    if (this.quickOpen) this.scrollQuick(cx);
    cx.notify();
  }

  // 让快速打开的当前项保持在列表可见范围内：列表是普通 overflow 滚动区，
  // ScrollHandle.scroll_to_item 按子项下标滚动，等这一帧布局完成再请求。
  scrollQuick(cx) {
    const index = Math.max(0, this.quickIndex);
    cx.timer.after(30, (tcx) => {
      if (!this.quickOpen) return;
      try { this.quickScroll.scroll_to_item(index); } catch {}
      tcx.notify();
    });
  }

  chooseQuick(cx) {
    const path = this.quickResults[this.quickIndex];
    this.closeQuick(cx);
    if (!path) return;
    // 打开后在文件树里展开父目录并定位（VS Code 的 autoReveal），由 openFile 统一处理。
    cx.spawn(async (scx) => {
      await this.openFile(path, null, null, scx);
    });
  }

  closeQuick(cx) {
    this.quickOpen = false;
    try { this.quickInput?.blur(); } catch {}
    this.focusArea = "editor";
    this.focusGroupEditor(this.activeGroupObj());
    cx.notify();
  }

  // ---------- 文件内查找/替换（Ctrl+F / Ctrl+H，交互对齐 VS Code） ----------
  ensureFindInputs() {
    if (this.findInput) return;
    const input = InputState.new({ placeholder: "查找" });
    input.on("change", (_event, cx) => {
      this.find.query = input.value();
      this.refreshFind(cx, true);
    });
    input.on("submit", (event, cx) => { this.findNext(event?.shift ? -1 : 1, cx); });
    input.on("focus", () => { this.focusArea = "find"; });
    const replace = InputState.new({ placeholder: "替换" });
    replace.on("change", () => { this.find.replacement = replace.value(); });
    replace.on("focus", () => { this.focusArea = "find"; });
    this.findInput = input;
    this.replaceInput = replace;
    this.find.input = input;
    this.find.replaceInput = replace;
  }

  openFind(cx, withReplace = false) {
    const g = this.activeGroupObj();
    if (!g?.editor) return;
    const activeTab = g.tabs[g.active];
    const activeRel = g.editorRel ?? activeTab?.path ?? "";
    if (isRaster(activeRel) || (isImage(activeRel) && activeTab?.mode === "preview")) return;
    if (this.quickOpen) {
      this.quickOpen = false;
      try { this.quickInput?.blur(); } catch {}
    }
    this.ensureFindInputs();
    const f = this.find;
    const wasOpen = f.open;
    if (withReplace) f.replaceOpen = true;
    // Markdown 源码模式下打开查找：自动切到「预览」。编辑器控件没有范围高亮 API，
    // 而预览用的 TextView 能把每一处匹配都铺色（VS Code 的 findMatchHighlight 效果）；
    // 关闭查找时再切回源码（closeFind 里还原）。
    if (!wasOpen) {
      const tab = g.tabs[g.active];
      const rel = g.editorRel ?? tab?.path ?? "";
      if (tab && isMarkdown(rel) && tab.mode !== "preview") {
        tab.mode = "preview";
        f.autoPreview = { path: rel };
        this.schedulePersist(cx);
      }
    }
    f.open = true;
    // 首次打开时若编辑器里有单行选区，拿它当查找词（VS Code 行为）；已打开则全选查找框内容。
    try {
      if (!wasOpen) {
        const sel = g.editor.selected_range();
        if (sel && sel.end > sel.start) {
          const text = g.editor.value().slice(sel.start, sel.end);
          if (text && !text.includes("\n") && text.length <= 200) {
            f.query = text;
            try { this.findInput.set_value(text); } catch {}
          }
        }
        this.refreshFind(cx, true);
      } else {
        const len = String(f.query ?? "").length;
        try { this.findInput.set_selected_range({ start: 0, end: len }); } catch {}
      }
    } catch {}
    this.focusArea = "find";
    try { this.findInput.focus(); } catch {}
    cx.timer.after(60, () => {
      if (this.find.open && this.focusArea === "find") this.findInput?.focus();
    });
    cx.notify();
  }

  closeFind(cx, refocus = true) {
    const f = this.find;
    if (!f?.open) return;
    // 因查找自动切到预览的 Markdown：关闭查找时切回源码。
    const auto = f.autoPreview;
    f.autoPreview = null;
    if (auto) {
      const hit = this.findTab(auto.path);
      const tab = hit?.g.tabs[hit.index];
      if (tab && tab.mode === "preview") tab.mode = "source";
      if (cx) this.schedulePersist(cx);
    }
    f.open = false;
    f.matches = [];
    f.index = -1;
    try { this.findInput?.blur(); } catch {}
    try { this.replaceInput?.blur(); } catch {}
    if (refocus) {
      this.focusGroupEditor(this.activeGroupObj());
      this.focusArea = "editor";
    }
    if (cx) cx.notify();
  }

  // 查找浮层里列出的匹配行：取当前匹配前后各 30 条，随 Enter / 点击自动跟随。
  findWindowFrom(f) {
    const total = f.matches.length;
    const span = 60;
    const current = f.index >= 0 ? f.index : 0;
    return Math.max(0, Math.min(current - Math.floor(span / 2), Math.max(0, total - span)));
  }

  findRows(text, f) {
    if (!f.query || !f.matches.length) return [];
    const span = 60;
    const from = this.findWindowFrom(f);
    return matchRows(text, f.matches.slice(from, from + span), span)
      .map((r) => ({ ...r, index: from + r.index }));
  }

  // 匹配列表是普通 overflow 滚动区：把当前匹配那一行滚到可见范围。
  // ScrollHandle 按直接子项下标定位，行下标 = 当前匹配在窗口内的偏移。
  scrollFindList(cx) {
    const f = this.find;
    if (!f?.open || !f.matches.length || !cx) return;
    const row = Math.max(0, (f.index >= 0 ? f.index : 0) - this.findWindowFrom(f));
    cx.timer.after(30, (tcx) => {
      if (!this.find.open) return;
      try { this.findScroll.scroll_to_item(row); } catch {}
      tcx.notify();
    });
  }

  refreshFind(cx, select) {
    const f = this.find;
    const g = this.activeGroupObj();
    const editor = g?.editor;
    const text = editor ? editor.value() : "";
    f.matches = findMatches(text, f.query, { caseSensitive: f.caseSensitive });
    if (!f.matches.length) {
      f.index = -1;
      if (cx) cx.notify();
      return;
    }
    let cur = 0;
    try { cur = editor?.selected_range()?.start ?? 0; } catch {}
    f.index = findIndexFrom(f.matches, cur);
    if (select && editor) this.selectMatch(f.index);
    this.scrollFindList(cx);
    if (cx) cx.notify();
  }

  selectMatch(index) {
    const g = this.activeGroupObj();
    const m = this.find.matches[index];
    if (!g?.editor || !m) return;
    try { g.editor.set_selected_range({ start: m.start, end: m.end }); } catch {}
  }

  findNext(dir, cx) {
    const f = this.find;
    if (!f.open) return;
    if (!f.matches.length) this.refreshFind(cx, false);
    if (!f.matches.length) { if (cx) cx.notify(); return; }
    const n = f.matches.length;
    f.index = ((f.index + dir) % n + n) % n;
    // 编辑器只在“自己持有键盘焦点”时才把选区滚进视野；查找时焦点在查找框里，
    // 先短暂把焦点交给编辑器让它滚动，下一拍再把焦点还给查找框，继续回车/输入不受影响。
    const g = this.activeGroupObj();
    try { g?.editor?.focus(); } catch {}
    this.selectMatch(f.index);
    this.scrollFindList(cx);
    if (cx) cx.timer.after(16, (tcx) => {
      if (!this.find.open) return;
      try { this.findInput?.focus(); } catch {}
      tcx.notify();
    });
    if (cx) cx.notify();
  }

  toggleFindCase(cx) {
    this.find.caseSensitive = !this.find.caseSensitive;
    this.refreshFind(cx, true);
    this.findInput?.focus();
    cx.notify();
  }

  // 替换当前匹配：选区正好是匹配就换它，否则换选区处/之后的第一个匹配。
  replaceOne(cx) {
    const f = this.find;
    const g = this.activeGroupObj();
    const editor = g?.editor;
    if (!f.open || !editor) return;
    const text = editor.value();
    const matches = findMatches(text, f.query, { caseSensitive: f.caseSensitive });
    if (!matches.length) { f.matches = []; f.index = -1; cx.notify(); return; }
    let sel = null;
    try { sel = editor.selected_range(); } catch {}
    let index = -1;
    if (sel) index = matches.findIndex((m) => m.start === sel.start && m.end === sel.end);
    if (index < 0) index = findIndexFrom(matches, sel?.start ?? 0);
    const m = matches[index];
    const rep = String(f.replacement ?? "");
    try { editor.set_selected_range({ start: m.start, end: m.end }); } catch {}
    try { editor.replace(rep); } catch {}
    const after = editor.value();
    f.matches = findMatches(after, f.query, { caseSensitive: f.caseSensitive });
    if (!f.matches.length) {
      f.index = -1;
    } else {
      f.index = findIndexFrom(f.matches, m.start + rep.length);
      this.selectMatch(f.index);
    }
    if (g.editorRel) this.onEditorChange(g.editorRel, editor, cx);
    this.focusArea = "find";
    try { this.replaceInput?.focus(); } catch {}
    cx.notify();
  }

  replaceAll(cx) {
    const f = this.find;
    const g = this.activeGroupObj();
    const editor = g?.editor;
    if (!f.open || !editor) return;
    const text = editor.value();
    const matches = findMatches(text, f.query, { caseSensitive: f.caseSensitive });
    if (!matches.length) return;
    const rep = String(f.replacement ?? "");
    let out = "";
    let last = 0;
    for (const m of matches) { out += text.slice(last, m.start) + rep; last = m.end; }
    out += text.slice(last);
    let cursor = 0;
    try { cursor = editor.selected_range().start; } catch {}
    try {
      editor.set_selected_range({ start: 0, end: text.length });
      editor.replace(out);
    } catch {
      try { editor.set_value(out); } catch {}
    }
    const pos = Math.min(cursor, out.length);
    try { editor.set_selected_range({ start: pos, end: pos }); } catch {}
    f.matches = findMatches(editor.value(), f.query, { caseSensitive: f.caseSensitive });
    f.index = f.matches.length ? 0 : -1;
    if (g.editorRel) this.onEditorChange(g.editorRel, editor, cx);
    this.focusArea = "find";
    try { this.replaceInput?.focus(); } catch {}
    cx.notify();
  }

  cycleTab(delta, cx) {
    if (!this.tabs.length) return;
    const next = (this.active + delta + this.tabs.length) % this.tabs.length;
    if (next === this.active) return;
    this.activate(next, cx);
    // 键盘切页签同样定位（Ctrl+Tab 循环）。
    this.revealActive(cx);
  }

  // Ctrl+F / Ctrl+H：指针或焦点在文件树里 → 文件搜索（快速打开）；在文件区里 → 文件内查找/替换。
  // 同时被 key binding 的 on_action 和根 on_key_down 调用（前者接住编辑器吞掉的按键，后者兜底）。
  shortcutFind(withReplace, cx) {
    if (this.quickOpen) return;
    const area = this.focusArea === "find" ? "find" : (this.hoverArea ?? this.focusArea);
    if (withReplace) {
      if (area !== "tree") this.openFind(cx, true);
      return;
    }
    if (area === "tree") {
      if (this.find.open) this.closeFind(cx, false);
      this.openQuick(cx);
    } else {
      this.openFind(cx, false);
    }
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
        this.scrollQuick(cx);
        cx.stop_propagation();
        cx.notify();
        return;
      }
      if (key === "arrowup" || key === "up") {
        this.quickIndex = clamp(this.quickIndex - 1, 0, Math.max(0, this.quickResults.length - 1));
        this.scrollQuick(cx);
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
    if (this.find.open && key === "escape") {
      this.closeFind(cx);
      cx.stop_propagation();
      return;
    }
    // Ctrl+F：指针/焦点在文件树里触发文件搜索（快速打开）；在文件区（编辑器/查找框）里打开文件内查找替换。
    if (ctrl && !event.modifiers?.shift && key === "f") {
      this.shortcutFind(false, cx);
      cx.stop_propagation();
      return;
    }
    if (ctrl && !event.modifiers?.shift && key === "h") {
      this.shortcutFind(true, cx);
      cx.stop_propagation();
      return;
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
    // 抽屉窗口边缘拖动：按方向更新目标尺寸，松手才真正应用（窗口只能关掉重开）。
    if (this.drawerResize) {
      const r = this.drawerResize;
      const dx = (event.position?.x ?? r.x) - r.x;
      const dy = (event.position?.y ?? r.y) - r.y;
      const dir = r.dir ?? "se";
      const width = r.width + (dir.includes("e") ? dx : dir.includes("w") ? -dx : 0);
      const height = r.height + (dir.includes("s") ? dy : dir.includes("n") ? -dy : 0);
      this.drawerSize = { width: clamp(width, 420, 1600), height: clamp(height, 320, 1200) };
      cx.notify();
      return;
    }
    if (this.drag) {
      if (event.pressed_button !== "left") {
        this.drag = null;
        this.persistState();
        cx.notify();
        return;
      }
      const dx = (event.position?.x ?? this.drag.x) - this.drag.x;
      this.treeWidth = clamp(this.drag.width + dx, 160, 520);
      cx.notify();
      return;
    }
    if (this.tabDrag) this.updateTabDrag(event, cx);
  }

  onWindowUp(cx) {
    if (this.drawerResize) {
      this.applyDrawerSize(cx);
      return;
    }
    if (this.drag) {
      this.drag = null;
      this.persistState();
      cx.notify();
    }
    if (this.tabDrag) this.finishTabDrag(cx);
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
    if (id && (!tree || id !== tree.id)) {
      // 全屏（终端区 main 被隐藏）时先还原终端区，否则收起侧栏会让工作区整片空白。
      this.leaveMaximize(tree);
      run("layout.hide", { id });
    }
    this.persistState();
  }

  // 全屏态：布局里的终端区 main 被隐藏（layout() 含 saved clicks，能读到）。
  maximized() {
    return findLayoutNode(layout(), "main")?.hidden === true;
  }

  // 退出全屏编辑：还原终端区，并把编辑器宽度从 weight 1 改回它原来的 px。
  // 只还原终端区、不改 size 的话，之后再次 layout.show panel 会用 weight 1 占满整行。
  // tree 传调用方刚读到的布局，省一次 layout()；返回是否真的做了还原。
  leaveMaximize(tree = layout()) {
    if (findLayoutNode(tree, "main")?.hidden !== true) return false;
    const panel = findLayoutNode(tree, "panel");
    if (panel) {
      const px = Number(this.panelWidth) || Number(panel.size?.px) || 520;
      run("layout.resize", { id: "panel", px });
    }
    run("layout.show", { id: "main" });
    return true;
  }

  // 全屏 / 还原：隐藏终端区并把 panel 设成 weight 1 占满工作区；还原时恢复原 px。
  // 布局里 panel 的 max 须足够大（main-equalize 已放宽），否则 weight 会被 max 夹住。
  toggleMaximize(cx) {
    const tree = layout();
    const main = findLayoutNode(tree, "main");
    const panel = findLayoutNode(tree, "panel");
    if (!main || !panel) return;
    if (main.hidden === true) {
      this.leaveMaximize(tree);
    } else {
      this.panelWidth = Number(panel.size?.px) || 520;
      run("layout.hide", { id: "main" });
      run("layout.resize", { id: "panel", weight: 1 });
    }
    cx.notify();
  }

  // 图标按钮：14px svg，hover 高亮；tooltip 说明用途。
  iconButton(id, icon, tip, action) {
    const t = theme();
    return div().id(id).p(4).flex_none().flex().items_center().rounded(5).cursor_pointer()
      .text_color(t.dim)
      .tooltip(tip)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
      .on_click((_event, cx) => { cx.stop_propagation(); action(cx); })
      .child(svg(icon).size(14));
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
    const overlay = Boolean(props()?.overlay);
    const maximized = !overlay && this.maximized();
    return h_flex().id("ce-title").h(36).flex_none().px(12).gap(8).items_center()
      .border_b(1).border_color(t.border)
      .on_mouse_down("left", (_event, _cx) => this.handle.focus())
      .child(div().text_size(13).font_semibold().child("文件"))
      .child(div().flex_1())
      // 抽屉窗口副本：右上角保留常驻标题栏的操作，顺序与常驻一致：
      // 状态切换（停靠回侧栏）、全屏、收起侧栏。三个动作都=关闭窗口，
      // 由 close() 钩子按 drawerCloseAction 执行具体布局。
      .when(overlay, (el) => el.child(this.drawerWindow
        ? h_flex().id("ce-drawer-actions").flex_none().gap(2).items_center()
          .child(this.iconButton("ce-dock", ICON_DOCK, "停靠回侧栏", (ecx) => this.drawerAction(ecx, "dock")))
          .child(this.iconButton("ce-drawer-full", ICON_EXPAND, "全屏编辑器", (ecx) => this.drawerAction(ecx, "full")))
          .child(this.iconButton("ce-drawer-hide", ICON_COLLAPSE, "收起侧栏", (ecx) => this.drawerAction(ecx, "hide")))
        : this.button("ce-close-window", "关闭", false, (_cx) => this.closeWindow())))
      .when(!overlay, (el) => el
        .child(this.iconButton("ce-drawer", ICON_DRAWER, "弹出为抽屉", (ecx) => this.openDrawer(ecx)))
        .child(this.iconButton("ce-maximize", maximized ? ICON_RESTORE : ICON_EXPAND,
          maximized ? "还原编辑器" : "全屏编辑器", (ecx) => this.toggleMaximize(ecx)))
        .child(this.iconButton("ce-collapse", ICON_COLLAPSE, "收起侧栏", (_cx) => this.hidePanel())));
  }

  // 抽屉窗口右上角按钮：记下动作再关窗口，close() 钩子执行（停靠 / 全屏 / 收起）。
  drawerAction(cx, action) {
    if (!this.drawerWindow) return;
    this.drawerCloseAction = action;
    try { closeOverlay(props().overlay); } catch {}
  }

  // 工作区路径：Windows 盘符路径显示成反斜杠（远端 Linux 路径保持原样）。
  displayRoot() {
    const root = this.root ?? "";
    return /^[A-Za-z]:\//.test(root) ? toNative(root) : root;
  }

  // 打开文件：系统文件选择器，可选工作区之外的文件（绝对路径 rel 由 io 层直接支持）。
  openFileDialog(cx) {
    if (this.on != null) {
      this.status = { kind: "error", message: "远端空间请从文件树打开文件" };
      cx.notify();
      return;
    }
    cx.spawn(async (scx) => {
      let picked = null;
      try { picked = await pickFiles({ prompt: "打开文件" }); } catch { picked = null; }
      if (!picked || !picked.length) return;
      const rel = this.relFor(picked[0]);
      if (!rel) return;
      await this.openFile(rel, null, null, scx);
    });
  }

  renderToolbar(cx, t) {
    const path = this.displayRoot();
    return h_flex().id("ce-toolbar").h(32).flex_none().px(12).gap(8).items_center()
      .border_b(1).border_color(t.border)
      .when(Boolean(path), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim)
        .tooltip(path).child(path)))
      .when(!path, (el) => el.child(div().flex_1()))
      .child(this.iconButton("ce-reload-file", ICON_REFRESH, "刷新", (ecx) => this.reloadCurrent(ecx)))
      .child(this.iconButton("ce-search", ICON_SEARCH, "搜索文件（Ctrl+P）", (ecx) => this.openQuick(ecx)))
      .child(this.iconButton("ce-open", ICON_OPEN, "打开文件…", (ecx) => this.openFileDialog(ecx)));
  }

  renderMain(g, cx, t) {
    const k = `-${g.id}`;
    if (!g.tabs.length) return this.empty(`ce-empty-main${k}`, "从左侧选择一个文件", t.dim);
    if (!g.editor) {
      const error = g.status?.kind === "error";
      return this.empty(`ce-empty-loading${k}`, error ? g.status.message : "正在加载…", error ? t.ansi1 : t.dim);
    }
    const rel = g.editorRel ?? g.tabs[g.active]?.path ?? "";
    const markdown = isMarkdown(rel);
    const image = isImage(rel);
    const raster = isRaster(rel);
    const tab = g.tabs[g.active];
    const mode = (markdown || image) && tab?.mode === "preview" ? "preview" : "source";
    const pos = raster || (image && mode === "preview") ? null : lineColumn(g.editor.value(), g.editor.selected_range().start);
    const previewText = markdown ? (g.editor ? g.editor.value() : this.diskTexts.get(rel) ?? "") : "";
    const f = this.find;
    const findCtx = !raster && !(image && mode === "preview") && g.id === this.activeGroup && f.open && this.findInput ? {
      open: true,
      replaceOpen: f.replaceOpen,
      input: f.input,
      replaceInput: f.replaceInput,
      count: f.matches.length,
      index: f.index,
      query: f.query,
      replacement: f.replacement,
      caseSensitive: f.caseSensitive,
      onToggleCase: (ecx) => this.toggleFindCase(ecx),
      onToggleReplace: (ecx) => { f.replaceOpen = !f.replaceOpen; ecx.notify(); },
      onNext: (ecx) => this.findNext(1, ecx),
      onPrev: (ecx) => this.findNext(-1, ecx),
      // 匹配列表：只取当前匹配附近的一段（前后各 30 条），按 Enter 翻到很后面的匹配时
      // 列表始终跟着当前项，不需要额外滚动。
      rows: this.findRows(g.editor.value(), f),
      // Markdown 预览里给全部匹配铺底色（TextView.highlight_range 仅预览可用）。
      previewRanges: f.query && f.matches.length
        ? f.matches.slice(0, 300).map((m, i) => ({ start: m.start, end: m.end, current: i === f.index }))
        : [],
      onJump: (index, ecx) => { f.index = index; this.selectMatch(index); this.scrollFindList(ecx); ecx.notify(); },
      onClose: (ecx) => this.closeFind(ecx),
      // 匹配列表的滚动句柄：当前匹配那行保持在可见范围。
      scrollHandle: this.findScroll,
      onReplace: (ecx) => this.replaceOne(ecx),
      onReplaceAll: (ecx) => this.replaceAll(ecx),
    } : null;
    return renderEditor({
      key: g.id,
      state: g.editor,
      rel,
      status: g.status,
      dirty: this.dirty.has(rel) || this.drafts[rel] !== undefined,
      line: pos?.line ?? null,
      column: pos?.column ?? null,
      markdown,
      image,
      imagePath: this.images.get(rel) ?? null,
      mode,
      previewText,
      remote: this.on != null,
      find: findCtx,
      // 临时探针：编辑器外层元素是否还能收到按键（编辑器吞键时这里不会有日志）。
      // 每个分栏里的按钮都先把它所在的分组设为 active group，再走原有按 active group 操作的方法。
      onOpenImage: () => this.openImageViewer(rel),
      onCopyImage: (ecx) => this.copyImageFor(rel, ecx),
      imageSize: this.imageSizes.get(rel) ?? null,
      previewSize: this.previewSizes.get(g.id) ?? null,
      onPreviewSize: (size, ecx) => {
        const prev = this.previewSizes.get(g.id);
        if (prev && Math.abs(prev.width - size.width) <= 1 && Math.abs(prev.height - size.height) <= 1) return;
        this.previewSizes.set(g.id, { width: size.width, height: size.height });
        ecx.notify();
      },
      onSetMode: (next, ecx) => { this.setActiveGroup(g.id, ecx); this.setModeInGroup(g, g.active, next, ecx); },
      onSave: (ecx) => { this.setActiveGroup(g.id, ecx); this.saveCurrent(ecx); },
      onReload: (ecx) => { this.setActiveGroup(g.id, ecx); this.reloadCurrent(ecx); },
      onOverwrite: (ecx) => { this.setActiveGroup(g.id, ecx); this.overwriteCurrent(ecx); },
      onDismissConflict: (ecx) => {
        const rel = g.editorRel;
        if (rel) this.conflicts.delete(rel);
        g.status = { kind: rel && this.dirty.has(rel) ? "dirty" : "clean" };
        ecx.notify();
      },
    });
  }

  // 单个分栏：页签条 + 编辑区；拖拽中高亮落点（页签条 = 移动/重排，编辑区 = 在右侧拆分）。
  renderGroup(g, gi, cx, t) {
    const drag = this.tabDrag;
    const drop = drag?.active && drag.target && drag.target.groupId === g.id ? drag.target : null;
    const draggingPath = drag?.active && drag.fromGroupId === g.id ? drag.path : null;
    return v_flex().id(`ce-group-${g.id}`).flex_1().min_w(0).min_h(0).h_full().relative()
      .when(gi > 0, (el) => el.border_l(1).border_color(t.border))
      .on_window_mouse_move((e) => {
        if (!e.bounds) return;
        this.groupBounds[g.id] = { x: e.bounds.x, y: e.bounds.y, w: e.bounds.width, h: e.bounds.height };
      })
      .on_hover((over) => { if (over) this.hoverArea = "editor"; })
      .on_mouse_down("left", (_e, ecx) => {
        // 点进某个分栏（含其空白区/标题栏）即把它设为 active group，并把焦点交给它的编辑器。
        this.focusArea = "editor";
        if (this.activeGroup !== g.id) this.setActiveGroup(g.id, ecx);
        this.focusGroupEditor(g);
      })
      .when(g.tabs.length > 0, (el) => el.child(renderTabs({
        key: g.id,
        tabs: g.tabs.map((tab) => ({
          path: tab.path,
          name: baseName(tab.path),
          dirty: this.dirty.has(tab.path) || this.drafts[tab.path] !== undefined,
        })),
        active: g.active,
        draggingPath,
        onMove: (e) => {
          if (!e.bounds) return;
          this.tabBarBounds[g.id] = { x: e.bounds.x, y: e.bounds.y, w: e.bounds.width, h: e.bounds.height };
        },
        onTabMove: (path, e) => {
          if (!e.bounds) return;
          this.tabBounds[path] = { x: e.bounds.x, y: e.bounds.y, w: e.bounds.width, h: e.bounds.height };
        },
        onSelect: (index, ecx) => this.selectTab(g, index, ecx),
        onClose: (index, ecx) => this.closeTabInGroup(g, index, ecx),
        onCloseOthers: (index, ecx) => this.closeOthersInGroup(g, index, ecx),
        onContext: (index, ecx) => this.openTabMenu(g, index, ecx),
        onDragStart: (index, ev, ecx) => this.tabDragStart(g, index, ev, ecx),
      })))
      .child(this.renderMain(g, cx, t))
      // VS Code 风格落点提示：
      // - 拖到页签条：在插入位置画一条竖向强调线；
      // - 拖到编辑区：在左半或右半铺一个半透明高亮框，松手就在那一侧拆出新分组。
      .when(drop?.mode === "tab" && drop.lineX != null, (el) => {
        const gb = this.groupBounds[g.id];
        const x = gb ? Math.max(0, (drop.lineX - gb.x) / zoomOf()) : 6;
        return el.child(div().id(`ce-tab-drop-line-${g.id}`).absolute().left(x).top(5).h(24).w(2).rounded(1).bg(t.accent));
      })
      .when(drop?.mode === "split", (el) => {
        // VS Code 风格的蓝色半区高亮块：铺满编辑区被指向的左/右半，半透明强调色填充 + 1px 边框。
        // 注意空的 flex 子项在横向容器里默认高度为 0，需要 items_stretch 才撑满整块高度。
        const half = (on) => div().flex_1()
          .when(on, (d) => d.border_1().border_color(t.accent).bg(withAlpha(t.accent, "55")));
        return el.child(h_flex().id(`ce-drop-zone-${g.id}`)
          .absolute().top(34).left(0).right(0).bottom(0).items_stretch()
          .child(half(drop.side === "left"))
          .child(half(drop.side === "right")));
      });
  }

  // 拖拽时跟着指针走的小标签（VS Code 拖动页签时的半透明预览）。
  renderDragGhost(t) {
    const d = this.tabDrag;
    if (!d?.active) return null;
    const rb = this.rootBounds;
    const z = zoomOf();
    let left = 8, top = 8;
    if (rb) {
      left = (d.x - rb.x) / z + 10;
      top = (d.y - rb.y) / z + 10;
      left = clamp(left, 0, Math.max(0, rb.w / z - 160));
      top = clamp(top, 0, Math.max(0, rb.h / z - 40));
    }
    return h_flex().id("ce-drag-layer").absolute().top(0).left(0).right(0).bottom(0).items_start()
      .child(div().id("ce-drag-ghost").ml(left).mt(top)
        .h(26).px(9).flex().flex_none().items_center().rounded(6)
        .border_1().border_color(t.accent).bg(t.raised).opacity(0.85)
        .child(div().text_size(12.5).text_color(t.foreground).child(baseName(d.path))));
  }

  // 快速打开结果的路径：命中查询的字符用强调色加粗（VS Code 风格），其余保持原样。
  quickLabel(path, t) {
    const hits = new Set(fuzzyPositions(this.quickQuery.trim(), path));
    if (!hits.size) return div().truncate().text_size(12).child(path);
    // 按「命中 / 未命中」切成连续的段，每段是一个文本子元素；整串只有一两种段，
    // 用 flex 行横向排布，避免逐字符建节点。
    const segments = [];
    for (let i = 0; i < path.length; i++) {
      const hit = hits.has(i);
      const last = segments[segments.length - 1];
      if (last && last.hit === hit) last.text += path[i];
      else segments.push({ text: path[i], hit });
    }
    let row = div().flex().flex_1().items_center().min_w(0).overflow_hidden().text_size(12);
    for (const seg of segments) {
      const part = div().flex_none().child(seg.text);
      row = row.child(seg.hit ? part.text_color(t.accent).font_semibold() : part);
    }
    return row;
  }

  renderQuick(cx, t) {
    if (!this.quickInput) return this.empty("ce-empty-quick", "", t.dim);
    return h_flex().absolute().top(74).left(0).right(0).justify_center()
      .child(v_flex().id("ce-quick").key_context("CodeEditor").w(520).max_h(380).min_h(0).rounded(10).border_1().border_color(t.border)
        .bg(t.popover)
        .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
        // 点击弹窗外的任意区域关闭快速打开（VS Code 的 quick open 行为）。
        .on_mouse_down_out((_event, cx) => { if (this.quickOpen) this.closeQuick(cx); })
        .child(h_flex().p(8).gap(6).items_center()
          .child(Input.new(this.quickInput).h(30).flex_1().px(8).rounded(6).border_1().border_color(t.input)
            .bg(t.background).text_size(12.5).text_color(t.foreground))
          .child(div().text_size(10).text_color(t.dim).child("Esc")))
        .child(v_flex().flex_1().min_h(0).max_h(320).overflow_y_scrollbar().p(4).gap(1)
          .track_scroll(this.quickScroll)
          .when(this.quickLoading, (el) => el.child(div().p(6).text_size(11).text_color(t.dim).child("Loading files…")))
          .when(!this.quickLoading && !this.quickResults.length, (el) => el.child(div().p(6).text_size(11).text_color(t.dim).child("No files")))
          .children(this.quickResults.map((path, index) => h_flex().id(`ce-q-${index}`).h(26).px(8).items_center().rounded(5)
            .when(index === this.quickIndex, (el) => el.bg(t.selected))
            .hover((s) => s.bg(t.hover))
            .on_click((_event, cx) => { cx.stop_propagation(); this.quickIndex = index; this.chooseQuick(cx); })
            .child(this.quickLabel(path, t))))));
  }

  render(cx) {
    if (this.viewer) {
      const v = this.viewer;
      // 缩放是相对“适应窗口”的倍数；改图片尺寸而不是 transform（GPUI 没有旋转/变换）。
      const setZoom = (next, ecx) => { v.zoom = clamp(Math.round(next * 100) / 100, 0.25, 8); ecx.notify(); };
      return renderImageViewer({
        title: !v.rel ? "图片" : v.rel.includes("/") ? `${baseName(v.rel)}  ·  ${v.rel}` : v.rel,
        image: v.image,
        zoom: v.zoom,
        pan: v.pan,
        size: v.size,
        note: v.note,
        onZoomIn: (ecx) => setZoom(v.zoom * 1.25, ecx),
        onZoomOut: (ecx) => setZoom(v.zoom / 1.25, ecx),
        onFit: (ecx) => { v.zoom = 1; v.pan = { x: 0, y: 0 }; ecx.notify(); },
        onWheel: (event, ecx) => {
          // GPUI 的 delta.y 向上为正：向上滚放大、向下滚缩小。
          const dy = Number(event.delta?.y) || 0;
          if (dy) setZoom(v.zoom * (dy > 0 ? 1.1 : 0.9), ecx);
        },
        onPinch: (event, ecx) => {
          const d = Number(event.delta) || 0;
          if (d) setZoom(v.zoom * (1 + d), ecx);
        },
        onSize: (size, ecx) => {
          if (v.size && Math.abs(v.size.width - size.width) <= 1 && Math.abs(v.size.height - size.height) <= 1) return;
          v.size = { width: size.width, height: size.height };
          ecx.notify();
        },
        onDoubleClick: (ecx) => {
          if (v.zoom === 1) v.zoom = 2;
          else { v.zoom = 1; v.pan = { x: 0, y: 0 }; }
          ecx.notify();
        },
        onDragStart: (event) => { v.drag = { x: event.position.x, y: event.position.y, pan: { ...v.pan } }; },
        onDragMove: (event, ecx) => {
          if (!v.drag) return;
          v.pan = { x: v.drag.pan.x + event.position.x - v.drag.x, y: v.drag.pan.y + event.position.y - v.drag.y };
          ecx.notify();
        },
        onDragEnd: () => { v.drag = null; },
        onCopy: (ecx) => {
          v.note = "复制中…";
          ecx.notify();
          ecx.spawn(async (scx) => {
            const r = await io.copyImage(`${appHome()}/${v.image}`);
            v.note = r.message;
            // 标题栏的 note 太小，复制结果再用 toast 说一次，右键后能立刻看到反馈。
            try { notify({ title: r.ok ? "已复制图片" : "复制图片失败", body: r.ok ? (v.rel || v.image) : r.message, level: r.ok ? "success" : "error" }); } catch {}
            scx.notify();
          });
        },
        onClose: () => { try { closeOverlay(v.overlay); } catch {} },
      });
    }
    // render 阶段禁止调用 cx.notify()（Herdr 会拒绝整次重渲染）；refreshIfDue 由 400ms
    // 定时器驱动（与内置 files mod 相同），不在这里调用。
    if (checking()) {
      // check 只验证元素构建；不跑 IO、不写 shared。
      return v_flex().id("code-editor-check").size_full()
        .child(renderTabs({ tabs: [], active: -1, onSelect() {}, onClose() {}, onCloseOthers() {}, onContext() {} }))
        .child(renderTree({
          root: null, entries: new Map(), folders: new Set(), marks: {}, activePath: null,
          loading: false, limited: false, error: null, scrollHandle: this.treeScroll,
          selectedPath: null,
          onToggleFolder() {}, onOpenFile() {}, onContextMenu() {},
        }));
    }
    // space 切换会重渲染本 mod：在这里立即应用该 space 的侧栏选择，不用等 400ms 定时器。
    this.syncPanel();
    // 工作区切换同理：置位后由 60ms 快拍立刻处理，树不再先停在旧 space 的内容上。
    if ((spaces().find((s) => s.active)?.id ?? null) !== this.space) this.needRefresh = true;
    const t = theme();
    if (this.drawerWindow && this.dragMode) return this.renderDragShell(t);
    const body = h_flex().id("ce-body").flex_1().min_h(0).items_stretch()
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
      .child(v_flex().id("ce-tree-side").w(this.treeWidth).flex_none().min_w(160).max_w(520).min_h(0)
        .border_r(1).border_color(t.border)
        // 记录焦点区域：在文件树里按 Ctrl+F 触发快速打开，在文件区按 Ctrl+F 是文件内查找。
        // 点击文件树同时把键盘焦点拿进来：侧栏是靠按钮/Alt+E 打开的，不点进来焦点还在终端上，
        // 快捷键（Ctrl+P / Ctrl+F）会被终端吃掉，看起来像“没反应”。
        .on_hover((over) => { if (over) this.hoverArea = "tree"; })
        .on_mouse_down("left", (_event, _cx) => { this.focusArea = "tree"; try { this.handle.focus(); } catch {} })
        .child(renderTree({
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
          selectedPath: this.treeSelected,
          onToggleFolder: (path, ecx) => { this.treeSelected = path; this.toggleFolder(path, ecx); },
          onOpenFile: (path, ecx) => {
            this.treeSelected = path;
            // 从文件树打开不触发 autoReveal（行本来就在眼前，别闪高亮）。
            ecx.spawn(async (scx) => { await this.openFile(path, null, null, scx, { reveal: false }); });
          },
          onContextMenu: (path, entry, event, ecx) => this.openTreeMenu(path, entry, event, ecx),
        })))
      .child(div().id("ce-divider").w(4).flex_none().h_full().cursor_col_resize().bg(t.border)
        .hover((s) => s.bg(t.accent))
        .on_mouse_down("left", (event, cx) => {
          this.drag = { x: event.position?.x ?? 0, width: this.treeWidth };
          cx.stop_propagation();
        }))
      .child(h_flex().id("ce-right").flex_1().min_w(0).min_h(0).items_stretch()
        .children(this.groups.map((g, gi) => this.renderGroup(g, gi, cx, t))));

    const bare = props()?.bare === true;
    // bare：和终端卡片完全同构——布局里 pane.background 打底，主题 background 以
    // terminal_opacity 盖在上面；边框、圆角、裁剪也都取自 content.pane。样式只在布局一处维护。
    const lyt = bare ? layout() : null;
    const pane = findPaneStyle(lyt);
    const termOpacity = Number(lyt?.terminal_opacity);
    const surface = parseHex(t.background);
    if (surface) surface.a = clamp(Number.isFinite(termOpacity) ? termOpacity : 1, 0, 1);
    const surfaceBg = toHex(surface);
    const paneBg = pane?.background ?? t.background;
    const cardBorder = pane?.border ?? null;
    const cardWidth = Number.isFinite(cardBorder?.width) ? cardBorder.width : 1;
    const cardColor = cardBorder?.color ?? t.border;
    const cardRadius = Number.isFinite(pane?.radius) ? pane.radius : 10;
    const root = v_flex().id("code-editor").size_full().min_h(0).relative()
      .text_color(t.foreground)
      .when(bare, (el) => el.bg(paneBg).border(cardWidth).border_color(cardColor).rounded(cardRadius).overflow_hidden())
      .when(!bare, (el) => el.bg(t.background).border_1().border_color(t.border).rounded(10))
      .track_focus(this.handle)
      .key_context("CodeEditor")
      .on_key_down((event, cx) => this.onKey(event, cx))
      .on_action("code-editor-find", (_e, cx) => this.shortcutFind(false, cx))
      .on_action("code-editor-replace", (_e, cx) => this.shortcutFind(true, cx))
      .on_action("code-editor-quick-open", (_e, cx) => { if (!this.quickOpen) this.openQuick(cx); })
      .on_action("code-editor-save", (_e, cx) => { this.saveCurrent(cx); })
      .on_action("code-editor-close-tab", (_e, cx) => { this.closeTab(this.active, cx); })
      // 根节点尺寸：on_size_change 是权威来源（布局后触发，不依赖鼠标）；
      // mousemove 的 event.bounds 只用来补 x/y（拖页签 ghost 定位）。
      .on_size_change((size) => {
        if (!size) return;
        const rb = this.rootBounds ?? { x: 0, y: 0, w: 0, h: 0 };
        this.rootBounds = { x: rb.x, y: rb.y, w: size.width, h: size.height };
      })
      .on_window_mouse_move((event, cx) => {
        if (event.bounds) {
          const rb = this.rootBounds ?? { x: 0, y: 0, w: 0, h: 0 };
          this.rootBounds = { x: event.bounds.x, y: event.bounds.y, w: rb.w, h: rb.h };
        }
        this.onWindowMove(event, cx);
      })
      .on_window_mouse_up("left", (_event, cx) => this.onWindowUp(cx));
    const layers = [
      this.renderTitle(cx, t),
      this.renderToolbar(cx, t),
      body,
    ];
    const overlays = [
      ...(this.tabDrag?.active ? [this.renderDragGhost(t)] : []),
      ...(this.quickOpen ? [this.renderQuick(cx, t)] : []),
      // 抽屉窗口：四边/四角手柄（mousedown 立即转拖动外壳，窗口本身跟手变）。
      ...(this.drawerWindow ? this.renderDrawerGrips(t) : []),
    ];
    // 第二层背景只包内容；浮层仍是绝对定位，参照根节点。
    // 叠两层主题背景：终端卡片里主题背景也出现两次（终端默认背景 + 程序内容层各一层），
    // 所以终端透出只有约 10%；侧栏同步叠两次，观感和终端一致。
    if (bare && surfaceBg) {
      return root.child(v_flex().id("ce-surface").flex_1().min_h(0).w_full().bg(surfaceBg)
        .child(v_flex().id("ce-surface2").flex_1().min_h(0).w_full().bg(surfaceBg)
          .children(layers).children(overlays)));
    }
    return root.children(layers).children(overlays);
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
