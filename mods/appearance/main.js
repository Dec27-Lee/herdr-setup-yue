// Appearance settings: theme, background image, terminal text/zoom and layout
// metrics, all from one panel. Edits settings.json and the shown layout file;
// the theme goes through app.theme. An image only reloads on a layout load, so
// background changes switch to another layout and back.
import { View, div, image } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import {
  appHome, exec, pickFiles, readTextFile, writeTextFile, run, shared, setShared, theme,
  settings, layout, notify, checking, props, closeOverlay,
} from "herdr";
import * as fs from "fs/promises";

const ALPHA_KEYS = ["chrome", "surface", "background", "popover", "raised"];
// 只有侧栏/顶底栏（chrome）跟随"背景透图"滑块；surface/popover/raised 是弹窗、
// 菜单和卡片的底色，必须保持不透明，否则 Settings、外观面板等会看不清。
const TRANSPARENT_KEYS = ["chrome"];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round2 = (v) => Math.round(v * 100) / 100;

function withAlpha(color, a) {
  const base = /^#[0-9a-f]{6}/i.test(color) ? color.slice(0, 7) : "#000000";
  const aa = Math.round(clamp(a, 0, 1) * 255).toString(16).padStart(2, "0");
  return base + aa;
}

function paneFrame(node) {
  if (!node || typeof node !== "object") return null;
  if (node.content?.pane) return node.content.pane;
  for (const child of node.children ?? []) {
    const found = paneFrame(child);
    if (found) return found;
  }
  return null;
}

function nodeById(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = nodeById(child, id);
    if (found) return found;
  }
  return null;
}

function currentImage(tree) {
  const bg = tree?.background;
  return bg && typeof bg === "object" ? bg.image ?? null : null;
}

// A #rrggbbaa color's alpha as 0..1; anything else counts as no mask.
function maskOf(node) {
  const bg = node?.background;
  if (typeof bg === "string" && /^#[0-9a-f]{8}$/i.test(bg)) return parseInt(bg.slice(7, 9), 16) / 255;
  return 0;
}

// The pane card's own opacity: 8-digit hex gives its alpha, theme names are opaque.
function cardAlphaOf(pane) {
  const bg = pane?.background;
  if (typeof bg === "string" && /^#[0-9a-f]{8}$/i.test(bg)) return parseInt(bg.slice(7, 9), 16) / 255;
  return 1;
}

function themeName() {
  const s = settings() ?? {};
  const pick = (v) => (typeof v === "string" ? v : v && typeof v === "object" ? v.dark ?? v.light : null);
  return pick(s.theme) ?? pick(layout()?.theme) ?? "未设置";
}

function cardBox(t, body) {
  return v_flex()
    .gap(6)
    .p(12)
    .rounded(10)
    .bg(t.popover)
    .border(1)
    .border_color(t.border)
    .child(body);
}

function groupTitle(t, title) {
  return div().text_size(13).font_semibold().text_color(t.foreground).child(title);
}

function navItem(t, id, label, active, onClick) {
  return div()
    .id(id)
    .h(32)
    .px(10)
    .rounded(6)
    .flex()
    .items_center()
    .text_size(12)
    .text_color(active ? t.accent_foreground : t.foreground)
    .bg(active ? t.accent : t.raised)
    .hover((s) => s.bg(active ? t.accent : t.hover))
    .on_click(onClick)
    .child(label);
}

function button(t, id, label, onClick, primary) {
  return div()
    .id(id)
    .px(12)
    .py(6)
    .rounded(6)
    .bg(primary ? t.accent : t.raised)
    .text_color(primary ? t.accent_foreground : t.foreground)
    .hover((s) => s.bg(primary ? t.accent : t.hover))
    .on_click(onClick)
    .child(label);
}

function iconButton(t, id, label, onClick, primary) {
  return div()
    .id(id)
    .h(24)
    .px(8)
    .rounded(6)
    .bg(primary ? t.accent : t.raised)
    .text_color(primary ? t.accent_foreground : t.foreground)
    .flex()
    .items_center()
    .justify_center()
    .text_size(12)
    .hover((s) => s.bg(primary ? t.accent : t.hover))
    .on_click(onClick)
    .child(label);
}

function stepper(t, id, label, value, onBump) {
  const step = (bid, sign, text) =>
    div()
      .id(bid)
      .size(24)
      .rounded(6)
      .bg(t.raised)
      .flex()
      .items_center()
      .justify_center()
      .text_size(14)
      .text_color(t.foreground)
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => onBump(sign, cx))
      .child(text);
  return h_flex()
    .h(32)
    .gap(6)
    .items_center()
    .child(div().flex_1().truncate().text_size(12).text_color(t.foreground).child(label))
    .child(step(`${id}-m`, -1, "−"))
    .child(div().w(46).text_size(12).text_right().text_color(t.muted).child(String(value)))
    .child(step(`${id}-p`, 1, "+"));
}

function themeGrid(t, themes, current, onPick) {
  const rows = [];
  for (let i = 0; i < themes.length; i += 2) {
    rows.push(
      h_flex().gap(6).children(
        themes.slice(i, i + 2).map((name) => {
          const active = name === current;
          return div()
            .id(`th-${name}`)
            .flex_1()
            .h(26)
            .px(8)
            .rounded(6)
            .bg(active ? t.accent : t.raised)
            .text_color(active ? t.accent_foreground : t.foreground)
            .text_size(12)
            .flex()
            .items_center()
            .truncate()
            .when(!active, (el) => el.hover((s) => s.bg(t.hover)))
            .on_click((_e, cx) => onPick(cx, name))
            .child(name);
        }),
      ),
    );
  }
  return v_flex().gap(4).children(rows);
}

export default class Appearance extends View {
  init(_p, cx) {
    this.ready = false;
    this.busy = false;
    this.cfg = null;
    this.tree = null;
    this.themes = [];
    this.error = null;
    this.refreshAt = 0;
    this.section = 0;
    this.scroll = ScrollHandle.new();
    if (checking()) return;
    setShared("focusLookPinned", Date.now()); // the pane look previews live while this panel is open
    this.load(cx);
    cx.timer.every(300, (cx) => {
      if (this.refreshAt && Date.now() >= this.refreshAt) {
        this.refreshAt = 0;
        void this.refreshBgColors(cx);
      }
      if (this.pending) {
        this.pending = false; // a write finished: repaint with a live cx
        cx.notify();
      }
    });
  }

  layoutName() {
    return shared("layout");
  }

  async load(cx) {
    try {
      const sraw = await readTextFile(`${appHome()}/settings.json`);
      this.cfg = sraw ? JSON.parse(sraw) : {};
      const name = this.layoutName();
      const lraw = name ? await readTextFile(`${appHome()}/layouts/${name}.json`) : null;
      this.tree = lraw ? JSON.parse(lraw) : null;
      const files = await fs.readdir(`${appHome()}/themes`);
      this.themes = files.filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort((a, b) => a.localeCompare(b, "zh"));
    } catch (err) {
      this.error = String(err?.message ?? err);
    }
    this.ready = true;
    cx.notify();
  }

  async close(_cx) {
    if (checking()) return;
    setShared("focusLookPinned", 0); // stop previewing the pane look
  }

  async setCfg(cx, patch) {
    try {
      const path = `${appHome()}/settings.json`;
      const raw = (await readTextFile(path)) ?? "{}";
      let cur;
      try {
        cur = JSON.parse(raw);
      } catch {
        cur = {};
      }
      const next = Object.assign({}, cur, patch);
      await writeTextFile(path, JSON.stringify(next, null, 2) + "\n", raw);
      this.cfg = next;
    } catch (err) {
      notify({ title: "外观设置", body: String(err?.message ?? err) });
    }
    cx.notify();
  }

  async setTree(cx, fn, reload) {
    try {
      const name = this.layoutName();
      const path = `${appHome()}/layouts/${name}.json`;
      const raw = await readTextFile(path);
      if (!raw) {
        notify({ title: "外观设置", body: `布局 ${name} 不是用户布局文件；先克隆一个再改` });
        return;
      }
      const tree = JSON.parse(raw);
      fn(tree);
      await writeTextFile(path, JSON.stringify(tree, null, 2) + "\n", raw);
      this.tree = tree;
      if (reload) this.reload(name);
    } catch (err) {
      notify({ title: "外观设置", body: String(err?.message ?? err) });
    }
    this.pending = true; // the timer repaints; a cx after await may be stale
    cx.notify();
  }

  reload(name) {
    const other = name === "main" ? "main-equalize" : "main";
    run("layout.switch", { name: other });
    run("layout.switch", { name });
  }

  bumpCfg(cx, key, sign, step, lo, hi) {
    const cur = Number(this.cfg?.[key] ?? 0);
    this.setCfg(cx, { [key]: round2(clamp(cur + sign * step, lo, hi)) });
  }

  bumpPane(cx, key, sign, step, lo, hi, nested, fallback) {
    this.setTree(cx, (tree) => {
      const pane = paneFrame(tree);
      if (!pane) return;
      const holder = nested ? (pane[nested] ?? (pane[nested] = {})) : pane;
      holder[key] = round2(clamp(Number(holder[key] ?? fallback) + sign * step, lo, hi));
    });
  }

  setPadding(cx, axis, sign, step) {
    this.setTree(cx, (tree) => {
      const cur = tree.terminal_padding ?? [14, 12];
      const pad = Array.isArray(cur) ? [...cur] : [14, 12];
      pad[axis] = clamp(Number(pad[axis] ?? 0) + sign * step, 0, 40);
      tree.terminal_padding = pad;
    });
  }

  bumpSidebar(cx, sign, step) {
    this.setTree(cx, (tree) => {
      const side = nodeById(tree, "sidebar");
      if (!side) return;
      side.size = side.size ?? { px: 268 };
      side.size.px = clamp(Number(side.size.px ?? 268) + sign * step, 120, 480);
    });
  }

  applyTheme(cx, name) {
    run("app.theme", { name });
    // The new palette arrives a moment later: re-derive the background alphas then.
    this.refreshAt = Date.now() + 800;
    notify({ title: "外观设置", body: `主题：${name}` });
    cx.notify();
  }

  async refreshBgColors(cx) {
    if (!currentImage(this.tree)) return;
    const a = clamp(Number(this.tree?.terminal_opacity ?? 0.65), 0.05, 0.95);
    await this.setTree(cx, (tree) => {
      const t = theme();
      tree.colors = Object.assign({}, tree.colors);
      for (const key of ALPHA_KEYS) {
        tree.colors[key] = TRANSPARENT_KEYS.includes(key) ? withAlpha(t[key], a) : withAlpha(t[key], 1);
      }
      tree.colors.canvas = "#00000000";
    });
  }

  async applyBg(cx, imagePath, opacity) {
    if (this.busy) return;
    if (!imagePath) {
      notify({ title: "外观设置", body: "先选择一张背景图" });
      return;
    }
    this.busy = true;
    const sameImage = currentImage(this.tree) === imagePath;
    try {
      await this.setTree(
        cx,
        (tree) => {
          const pane = paneFrame(tree);
          const a = clamp(opacity, 0.05, 0.95);
          tree.background = { image: imagePath, fit: "cover" };
          tree.terminal_opacity = a;
          const t = theme();
          tree.colors = Object.assign({}, tree.colors);
          for (const key of ALPHA_KEYS) {
            tree.colors[key] = TRANSPARENT_KEYS.includes(key) ? withAlpha(t[key], a) : withAlpha(t[key], 1);
          }
          tree.colors.canvas = "#00000000";
          // The card keeps its own opacity: keep a tuned alpha, default 0.5 on a fresh background.
          if (pane) {
            const cur = pane.background;
            const tuned = typeof cur === "string" && /^#[0-9a-f]{8}$/i.test(cur);
            pane.background = withAlpha(t.background, tuned ? cardAlphaOf(pane) : 0.5);
          }
        },
        !sameImage, // a new image needs a layout load; opacity alone applies live
      );
    } finally {
      this.busy = false;
      cx.notify();
    }
  }

  bumpFollowDelay(cx, sign) {
    const cur = Number(shared("focusFollowsDelayMs") ?? 100);
    setShared("focusFollowsDelayMs", Math.round(clamp(cur + sign * 10, 30, 400) / 10) * 10);
    cx.notify();
  }

  // The desired pane look lives in shared("focusLook"); pane-equalize applies it
  // to the shown layout (live while this panel is open) and hides it elsewhere.
  // Nothing here reads or writes the layout file, so a click always takes.
  lookNow() {
    const l = shared("focusLook") ?? {};
    const pane = paneFrame(this.tree) ?? {};
    return {
      veil: Number(l.veil ?? pane.veil ?? 0),
      color: String(l.color ?? pane.focus?.color ?? "accent"),
    };
  }

  bumpVeil(cx, sign) {
    const cur = this.lookNow();
    setShared("focusLook", { veil: round2(clamp(cur.veil + sign * 0.05, 0, 0.6)), color: cur.color });
    cx.notify();
  }

  bumpFocusWidth(cx, sign) {
    this.setTree(cx, (tree) => {
      const pane = paneFrame(tree);
      if (!pane) return;
      // Keep both widths equal: a border is part of the layout, so a wider
      // focused border would resize that terminal (the window jitters).
      const next = clamp(Number(pane.focus?.width ?? pane.border?.width ?? 1) + sign, 0, 6);
      pane.border = Object.assign({}, pane.border, { width: next });
      pane.focus = Object.assign({}, pane.focus, { width: next });
    });
  }

  setFocusColor(cx, color) {
    const cur = this.lookNow();
    setShared("focusLook", { veil: cur.veil, color });
    cx.notify();
  }

  bumpCardAlpha(cx, sign) {
    this.setTree(cx, (tree) => {
      const pane = paneFrame(tree);
      if (!pane) return;
      const next = round2(clamp(cardAlphaOf(pane) + sign * 0.05, 0, 1));
      pane.background = withAlpha(theme().background, next);
    });
  }

  bumpCanvasMask(cx, sign) {
    this.setTree(cx, (tree) => {
      const wb = nodeById(tree, "work-body");
      if (!wb) return;
      const next = round2(clamp(maskOf(wb) + sign * 0.05, 0, 0.95));
      wb.background = withAlpha("#000000", next);
    });
  }

  bumpOpacity(cx, sign) {
    const image = currentImage(this.tree);
    if (!image) {
      notify({ title: "外观设置", body: "先选择一张背景图" });
      return;
    }
    const cur = Number(this.tree?.terminal_opacity ?? 0.65);
    const next = round2(clamp(cur - sign * 0.05, 0.05, 0.95)); // "+" means more transparent
    this.applyBg(cx, image, next);
  }

  async clearBg(cx) {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.setTree(
        cx,
        (tree) => {
          const pane = paneFrame(tree);
          tree.background = "canvas";
          delete tree.terminal_opacity;
          if (tree.colors) {
            for (const key of [...ALPHA_KEYS, "canvas"]) delete tree.colors[key];
            if (!Object.keys(tree.colors).length) delete tree.colors;
          }
          if (pane) pane.background = "background";
        },
        true,
      );
    } finally {
      this.busy = false;
      cx.notify();
    }
  }

  async pick(cx) {
    if (this.busy) return;
    const files = await pickFiles({ prompt: "选择背景图", multiple: false });
    if (!files?.length) return;
    const src = files[0];
    const ext = (src.match(/\.([A-Za-z0-9]+)$/)?.[1] || "").toLowerCase();
    if (!["png", "jpg", "jpeg", "webp", "gif", "bmp"].includes(ext)) {
      notify({ title: "外观设置", body: "不支持的图片格式" });
      return;
    }
    const dir = `${appHome()}/backgrounds`;
    const base = `wallpaper-${Date.now()}.${ext}`;
    const dest = `${dir}/${base}`;
    const quoted = src.replace(/'/g, "''");
    const r = await exec("powershell.exe", [
      "-NoProfile",
      "-Command",
      `New-Item -ItemType Directory -Force -Path '${dir}' | Out-Null; Copy-Item -LiteralPath '${quoted}' -Destination '${dest}' -Force`,
    ]);
    if (r.code !== 0) {
      notify({ title: "外观设置", body: `复制失败：${(r.stderr || r.stdout || "").slice(0, 300)}` });
      return;
    }
    await this.applyBg(cx, `backgrounds/${base}`, this.tree?.terminal_opacity ?? 0.5);
  }

  render(cx) {
    const t = theme();
    if (!this.ready) {
      return v_flex().size_full().p(16).bg(t.surface).child(div().text_color(t.dim).child("加载中…"));
    }
    if (this.error) {
      return v_flex().size_full().p(16).bg(t.surface).child(div().text_color(t.blocked).child(this.error));
    }
    const cfg = this.cfg ?? {};
    const tree = this.tree ?? {};
    const pane = paneFrame(tree) ?? {};
    const bg = currentImage(tree);
    const op = Number(tree.terminal_opacity ?? 1);
    const pad = Array.isArray(tree.terminal_padding) ? tree.terminal_padding : [14, 12];
    const side = nodeById(tree, "sidebar");
    const sidePx = Number(side?.size?.px ?? 268);
    const current = themeName();
    const overlay = props()?.overlay;

    const header = h_flex()
      .h(36)
      .items_center()
      .justify_between()
      .child(div().text_size(15).font_semibold().text_color(t.foreground).child("外观设置"))
      .child(iconButton(t, "close", "关闭", (_e, cx) => {
        if (overlay) closeOverlay(overlay);
        else cx.notify();
      }));

    const themeGroup = v_flex()
      .gap(8)
      .child(groupTitle(t, "主题"))
      .child(
        cardBox(
          t,
          v_flex()
            .gap(6)
            .child(div().text_size(12).text_color(t.muted).truncate().child(`当前：${current}`))
            .child(themeGrid(t, this.themes, current, (cx2, name) => this.applyTheme(cx2, name))),
        ),
      );

    const bgGroup = v_flex()
      .gap(8)
      .child(groupTitle(t, "背景"))
      .child(
        cardBox(
          t,
          v_flex()
            .gap(8)
            .child(
              bg
                ? image(bg).h(180).w_full().rounded(8)
                : div().h(180).w_full().rounded(8).bg(t.raised).flex().items_center().justify_center().text_color(t.dim).child("无背景图"),
            )
            .child(
              stepper(t, "opacity", "透明度（5% 一档）", `${Math.round((1 - op) * 100)}% 透`, (s, cx2) => this.bumpOpacity(cx2, s)),
            )
            .child(
              stepper(t, "card-alpha", "卡片不透明度（0% 全透图）", `${Math.round(cardAlphaOf(pane) * 100)}%`, (s, cx2) => this.bumpCardAlpha(cx2, s)),
            )
            .child(
              stepper(t, "canvas-mask", "画布遮罩（压暗工作区）", `${Math.round(maskOf(nodeById(tree, "work-body")) * 100)}%`, (s, cx2) => this.bumpCanvasMask(cx2, s)),
            )
            .child(
              h_flex().gap(8)
                .child(button(t, "pick", "选择图片…", (_e, cx2) => this.pick(cx2), true))
                .when(Boolean(bg), (el) => el.child(button(t, "clear", "移除背景", (_e, cx2) => this.clearBg(cx2)))),
            )
            .child(
              div().text_size(11).text_color(t.dim).whitespace_normal().max_w(660)
                .child("卡片不透明度决定终端区域透出图片的多少（0% 最透）；画布遮罩垫在所有 pane 下面压暗整个工作区，间隙里最明显；透明度项控制终端文字背后的主题底色。三者叠加。"),
            ),
        ),
      );

    const terminalGroup = v_flex()
      .gap(8)
      .child(groupTitle(t, "终端"))
      .child(
        cardBox(
          t,
          v_flex().gap(2).children([
            stepper(t, "font", "字号", cfg.font_size ?? 14, (s, cx2) => this.bumpCfg(cx2, "font_size", s, 1, 9, 28)),
            stepper(t, "lh", "行高", cfg.terminal_line_height ?? 1, (s, cx2) => this.bumpCfg(cx2, "terminal_line_height", s, 0.05, 0.8, 2)),
            stepper(t, "cw", "字宽", cfg.terminal_cell_width ?? 1, (s, cx2) => this.bumpCfg(cx2, "terminal_cell_width", s, 0.05, 0.8, 2)),
            stepper(t, "ss", "滚动速度", cfg.terminal_scroll_speed ?? 1, (s, cx2) => this.bumpCfg(cx2, "terminal_scroll_speed", s, 0.1, 0.1, 5)),
            stepper(t, "mc", "最小对比度", cfg.minimum_contrast ?? 1, (s, cx2) => this.bumpCfg(cx2, "minimum_contrast", s, 0.1, 1, 21)),
            stepper(t, "zoom", "界面缩放", cfg.zoom ?? 1, (s, cx2) => this.bumpCfg(cx2, "zoom", s, 0.1, 0.5, 3)),
            h_flex().h(32).gap(8).items_center()
              .child(div().flex_1().text_size(12).text_color(t.foreground).child("字体连字"))
              .child(iconButton(t, "liga", cfg.font_ligatures ? "开" : "关", (_e, cx2) => this.setCfg(cx2, { font_ligatures: !cfg.font_ligatures }), Boolean(cfg.font_ligatures))),
            h_flex().h(32).gap(8).items_center()
              .child(div().flex_1().text_size(12).text_color(t.foreground).child("明暗模式"))
              .child(iconButton(t, "app-dark", "暗", (_e, cx2) => this.setCfg(cx2, { appearance: "dark" }), cfg.appearance !== "light"))
              .child(iconButton(t, "app-light", "亮", (_e, cx2) => this.setCfg(cx2, { appearance: "light" }), cfg.appearance === "light")),
          ]),
        ),
      );

    const layoutGroup = v_flex()
      .gap(8)
      .child(groupTitle(t, "布局"))
      .child(
        cardBox(
          t,
          v_flex().gap(2).children([
            stepper(t, "gap", "pane 间距", pane.gap ?? 8, (s, cx2) => this.bumpPane(cx2, "gap", s, 1, 0, 24)),
            stepper(t, "rad", "圆角", pane.radius ?? 10, (s, cx2) => this.bumpPane(cx2, "radius", s, 1, 0, 20)),
            stepper(t, "bw", "边框宽度", pane.border?.width ?? 1, (s, cx2) => this.bumpPane(cx2, "width", s, 1, 0, 4, "border", 1)),
            stepper(t, "hh", "标题栏高度", pane.header?.height ?? 30, (s, cx2) => this.bumpPane(cx2, "height", s, 2, 22, 50, "header", 30)),
            stepper(t, "pv", "内边距·上下", pad[0] ?? 14, (s, cx2) => this.setPadding(cx2, 0, s, 1)),
            stepper(t, "ph", "内边距·左右", pad[1] ?? 12, (s, cx2) => this.setPadding(cx2, 1, s, 1)),
            stepper(t, "side", "侧栏宽度", sidePx, (s, cx2) => this.bumpSidebar(cx2, s, 8)),
          ]),
        ),
      );

    const followOn = shared("focusFollows") !== false;
    const followDelay = Number(shared("focusFollowsDelayMs") ?? 100);
    const focusW = Number(pane.focus?.width ?? pane.border?.width ?? 1);
    const look = shared("focusLook") ?? {};
    const focusColor = String(look.color ?? pane.focus?.color ?? "accent");
    const veilPct = Number(look.veil ?? pane.veil ?? 0);
    const focusChoices = [
      ["蓝白", "#a8dcff"],
      ["纯白", "#ffffff"],
      ["冰蓝", "#4db8ff"],
      ["强调", "accent"],
    ];
    const interactGroup = v_flex()
      .gap(8)
      .child(groupTitle(t, "交互"))
      .child(
        cardBox(
          t,
          v_flex()
            .gap(2)
            .child(
              h_flex().h(32).gap(8).items_center()
                .child(div().flex_1().text_size(12).text_color(t.foreground).child("焦点跟随鼠标（悬停即聚焦）"))
                .child(iconButton(t, "follow", followOn ? "开" : "关", (_e, cx2) => {
                  setShared("focusFollows", !followOn);
                  cx2.notify();
                }, followOn)),
            )
            .when(followOn, (el) => el
              .child(stepper(t, "follow-delay", "停留时长", `${followDelay}ms`, (s, cx2) => this.bumpFollowDelay(cx2, s)))
              .child(stepper(t, "veil", "未选中蒙层", `${Math.round(veilPct * 100)}%`, (s, cx2) => this.bumpVeil(cx2, s)))
              .child(stepper(t, "focus-width", "选中边框宽度", `${focusW}px`, (s, cx2) => this.bumpFocusWidth(cx2, s)))
              .child(
                h_flex().h(32).gap(6).items_center()
                  .child(div().flex_1().text_size(12).text_color(t.foreground).child("选中边框颜色"))
                  .children(focusChoices.map(([label, color]) => {
                    const active = focusColor === color;
                    return div()
                      .id(`focus-color-${label}`)
                      .h(24)
                      .px(10)
                      .rounded(6)
                      .flex()
                      .items_center()
                      .bg(active ? t.selected : t.raised)
                      .text_color(color === "accent" ? t.accent : color)
                      .text_size(12)
                      .hover((s) => s.bg(active ? t.selected : t.hover))
                      .on_click((_e, cx2) => this.setFocusColor(cx2, color))
                      .child(label);
                  })),
              ),
            )
            .child(
              div().text_size(11).text_color(t.dim).whitespace_normal().max_w(660)
                .child("蒙层与边框写在当前布局的 pane 帧上，鼠标不在终端上时自动隐藏；关闭本功能会一并撤下蒙层与高亮边框。边框宽度会同步普通边框，避免切焦点时终端重排抖动。"),
            ),
        ),
      );

    const groups = [themeGroup, bgGroup, terminalGroup, layoutGroup, interactGroup];
    const pick = (index) => (_e, cx2) => {
      this.section = index;
      // Reveals the group with the smallest scroll; the page itself stays fully scrollable.
      this.scroll.scroll_to_item(index);
      cx2.notify();
    };

    const nav = v_flex()
      .w(150)
      .gap(4)
      .child(div().px(8).text_size(11).text_color(t.dim).child("设置"))
      .child(navItem(t, "nav-theme", "主题", this.section === 0, pick(0)))
      .child(navItem(t, "nav-bg", "背景", this.section === 1, pick(1)))
      .child(navItem(t, "nav-terminal", "终端", this.section === 2, pick(2)))
      .child(navItem(t, "nav-layout", "布局", this.section === 3, pick(3)))
      .child(navItem(t, "nav-interact", "交互", this.section === 4, pick(4)));

    return v_flex()
      .size_full()
      .p(16)
      .gap(10)
      .bg(t.surface)
      .text_size(13)
      .child(header)
      .child(
        h_flex().flex_1().min_h(0).gap(16).items_start()
          .child(nav)
          .child(
            v_flex()
              .id("appearance-body")
              .flex_1()
              .min_h(0)
              .gap(18)
              .overflow_y_scrollbar()
              .track_scroll(this.scroll)
              .children(groups),
          ),
      )
      .child(
        div().text_size(11).text_color(t.dim)
          .child("背景图保存后会自动切换一次布局以重新加载。"),
      );
  }
}
