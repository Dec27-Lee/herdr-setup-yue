// 文件树右键菜单：由 code-editor 以 popup 打开（默认落在指针处）。
// 三种形态：menu（动作列表）、prompt（新建/重命名的名称输入）、confirm（删除确认）。
// 菜单直接做本地动作（复制路径、在资源管理器显示）；其余动作把 {action, path, value}
// 写进 shared("code-editor.treeMenu")，由 code-editor 的 120ms 轮询执行并刷新树。
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { closeOverlay, hc, openOverlay, props, setShared, theme } from "herdr";

// 把动作写回 code-editor 并关掉当前浮层。p 是本浮层的 props 快照。
function send(action, p, extra) {
  setShared("code-editor.treeMenu", {
    action,
    path: p.path,
    rel: p.rel,
    dir: p.dir,
    ...(extra ?? {}),
    at: Date.now(),
  });
  closeOverlay(props().overlay);
}

// 关掉菜单，换成同一 mod 的输入框形态（新建文件/文件夹、重命名）。
function ask(p, action, title, value) {
  return () => {
    closeOverlay(props().overlay);
    try {
      openOverlay({
        mod: "ce-tree-menu",
        kind: "dialog",
        modal: true,
        frame: "none",
        props: { mode: "prompt", action, title, value, path: p.path, rel: p.rel, dir: p.dir, name: p.name },
      });
    } catch {}
  };
}

function askDelete(p) {
  return () => {
    closeOverlay(props().overlay);
    try {
      openOverlay({
        mod: "ce-tree-menu",
        kind: "dialog",
        modal: true,
        frame: "none",
        props: { mode: "confirm", action: "delete", path: p.path, rel: p.rel, dir: p.dir, name: p.name },
      });
    } catch {}
  };
}

function copyText(value) {
  return (cx) => {
    try { cx.write_to_clipboard(String(value ?? "")); } catch {}
    closeOverlay(props().overlay);
  };
}

// p.path 是 POSIX 形式的盘符路径；explorer 只认反斜杠，并选中该项。
function revealInExplorer(p) {
  const nativePath = String(p.path ?? "").replace(/\//g, "\\");
  hc(["exec", "--timeout", "8", "cmd.exe", "/c", 'explorer.exe /select,"' + nativePath + '"']).catch(() => {});
  closeOverlay(props().overlay);
}

// 菜单项按 VS Code 的顺序排列；sep 是分隔线。禁用项仍然显示但置灰。
// 行数与分隔线数量要和 code-editor 打开 popup 时算的高度保持一致。
function menuEntries(p) {
  if (!p || !p.path) return [];
  const out = [];
  if (p.isRoot) {
    // 工作区根（右键文件树空白处）：只给新建、搜索、粘贴等安全动作。
    out.push({ label: "新建文件…", run: ask(p, "createFile", "新建文件") });
    out.push({ label: "新建文件夹…", run: ask(p, "createFolder", "新建文件夹") });
    out.push({ sep: true });
    out.push({ label: "在此工作区中搜索文件…", run: () => send("search", p) });
    out.push({ sep: true });
    if (!p.remote) out.push({ label: "在文件资源管理器中显示", run: () => revealInExplorer(p) });
    out.push({ label: "在集成终端中打开", run: () => send("terminal", p) });
    out.push({ sep: true });
    out.push({ label: "粘贴", enabled: Boolean(p.canPaste), run: () => send("paste", p) });
    out.push({ sep: true });
    out.push({ label: "复制路径", run: copyText(p.path) });
    out.push({ label: "复制相对路径", enabled: false, run: copyText(p.rel) });
    return out;
  }
  if (p.dir) {
    out.push({ label: "新建文件…", run: ask(p, "createFile", "新建文件") });
    out.push({ label: "新建文件夹…", run: ask(p, "createFolder", "新建文件夹") });
    out.push({ sep: true });
    out.push({ label: "在此文件夹中搜索文件…", run: () => send("search", p) });
  } else {
    if (p.markdown || p.image) out.push({ label: p.preview ? "返回源码" : "打开预览", run: () => send("preview", p) });
    out.push({ label: "在侧边打开", enabled: Boolean(p.canSplit), run: () => send("openSide", p) });
    out.push({ sep: true });
  }
  if (!p.remote) out.push({ label: "在文件资源管理器中显示", run: () => revealInExplorer(p) });
  out.push({ label: "在集成终端中打开", run: () => send("terminal", p) });
  out.push({ sep: true });
  out.push({ label: "剪切", run: () => send("cut", p) });
  out.push({ label: "复制", run: () => send("copy", p) });
  out.push({ label: "粘贴", enabled: Boolean(p.canPaste), run: () => send("paste", p) });
  out.push({ sep: true });
  out.push({ label: "复制路径", run: copyText(p.path) });
  out.push({ label: "复制相对路径", enabled: Boolean(p.rel), run: copyText(p.rel) });
  out.push({ sep: true });
  out.push({ label: "重命名…", run: ask(p, "rename", "重命名", p.name) });
  out.push({ label: "删除", run: askDelete(p) });
  return out;
}

export default class CodeTreeMenu extends View {
  init(_props, cx) {
    this.p = props() ?? {};
    this.mode = this.p.mode === "prompt" || this.p.mode === "confirm" ? this.p.mode : "menu";
    this.list = this.mode === "menu" ? menuEntries(this.p) : [];
    // 选中索引落在第一个可用项，之后 ↑/↓ 只在可用项之间移动。
    this.at = this.list.findIndex((item) => !item.sep && item.enabled !== false);
    this.handle = cx.focus_handle();
    this.input = null;
    if (this.mode === "prompt") {
      this.input = InputState.new({ value: String(this.p.value ?? "") });
      this.input.on("submit", (_event, ecx) => this.submit(ecx));
      this.input.focus();
    } else {
      this.handle.focus();
    }
  }

  submit(cx) {
    if (!this.input) return;
    send(this.p.action, this.p, { value: this.input.value() });
  }

  cancel() {
    closeOverlay(props().overlay);
  }

  enabledIndices() {
    const out = [];
    for (let i = 0; i < this.list.length; i++) {
      if (!this.list[i].sep && this.list[i].enabled !== false) out.push(i);
    }
    return out;
  }

  move(delta, cx) {
    const enabled = this.enabledIndices();
    if (!enabled.length) return;
    const cur = enabled.indexOf(this.at);
    const next = cur < 0
      ? (delta > 0 ? 0 : enabled.length - 1)
      : (cur + delta + enabled.length) % enabled.length;
    this.at = enabled[next];
    cx.notify();
  }

  choose(i, cx) {
    const item = this.list[i];
    if (!item || item.sep || item.enabled === false) return;
    item.run(cx);
  }

  dialogButton(label, t, primary, danger, onClick) {
    return h_flex().id(`ce-tree-menu-btn-${label}`).h(28).px(12).rounded(6).items_center().cursor_pointer()
      .bg(danger ? t.ansi1 : primary ? t.accent : t.hover)
      .text_color(primary || danger ? t.accent_foreground : t.foreground)
      .hover((s) => s.opacity(0.88))
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
      .child(div().text_size(12.5).child(label));
  }

  renderMenu(t) {
    return v_flex().id("ce-tree-menu").w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .text_color(t.foreground)
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        const key = String(e.key ?? "").toLowerCase();
        if (key === "down" || key === "arrowdown") this.move(1, cx);
        else if (key === "up" || key === "arrowup") this.move(-1, cx);
        else if (key === "enter") this.choose(this.at, cx);
        else if (key === "escape") closeOverlay(props().overlay);
        else return;
        cx.stop_propagation();
      })
      .children(this.list.map((item, i) => item.sep
        // 分隔线不参与键盘导航，也不挂事件。
        ? div().id(`ce-tree-menu-sep-${i}`).mx(7).my(4).h(1).bg(t.border)
        : h_flex().id(`ce-tree-menu-${i}`).h(30).px(8).rounded(7).items_center()
          .when(item.enabled !== false, (el) => el
            .when(i === this.at, (row) => row.bg(t.selected))
            .hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => { cx.stop_propagation(); this.choose(i, cx); }))
          .when(item.enabled === false, (el) => el.text_color(t.dim))
          .child(div().flex_1().min_w(0).truncate().child(item.label))));
  }

  renderPrompt(t) {
    const p = this.p;
    const isRename = p.action === "rename";
    return v_flex().id("ce-tree-menu-dialog").w(430).p(14).gap(10).rounded(10)
      .border_1().border_color(t.border).bg(t.popover).text_color(t.foreground)
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (String(e.key ?? "").toLowerCase() === "escape") { this.cancel(); cx.stop_propagation(); }
      })
      .child(div().text_size(13).child(p.title ?? "名称"))
      .child(Input.new(this.input).h(30).w_full().px(8).rounded(6).border_1().border_color(t.input)
        .bg(t.background).text_size(12.5).text_color(t.foreground))
      .child(div().text_size(11).text_color(t.dim)
        .child(isRename ? "Enter 确认 · Esc 取消（只改名，不移动）" : "Enter 确认 · Esc 取消，可输入子路径如 src/a.txt"))
      .child(h_flex().justify_end().gap(8)
        .child(this.dialogButton("取消", t, false, false, () => this.cancel()))
        .child(this.dialogButton(isRename ? "重命名" : "创建", t, true, false, (cx) => this.submit(cx))));
  }

  renderConfirm(t) {
    const p = this.p;
    return v_flex().id("ce-tree-menu-dialog").w(400).p(14).gap(12).rounded(10)
      .border_1().border_color(t.border).bg(t.popover).text_color(t.foreground)
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        const key = String(e.key ?? "").toLowerCase();
        if (key === "escape") { this.cancel(); cx.stop_propagation(); }
        else if (key === "enter") { send("delete", p); cx.stop_propagation(); }
      })
      .child(div().text_size(13.5).child(`删除「${p.name ?? ""}」？`))
      .child(div().text_size(12).text_color(t.dim)
        .child(p.dir ? "文件夹及其内容会被永久删除，无法撤销。" : "文件会被永久删除，无法撤销。"))
      .child(h_flex().justify_end().gap(8)
        .child(this.dialogButton("取消", t, false, false, () => this.cancel()))
        .child(this.dialogButton("删除", t, false, true, () => send("delete", p))));
  }

  render() {
    const t = theme();
    if (this.mode === "prompt") return this.renderPrompt(t);
    if (this.mode === "confirm") return this.renderConfirm(t);
    return this.renderMenu(t);
  }
}
