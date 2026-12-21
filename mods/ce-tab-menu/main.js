// 页签右键菜单：由 code-editor 以 popup 打开（默认落在指针处）。
// 菜单只直接做本地动作（复制路径、在资源管理器显示）；关闭、源码/预览、树定位
// 通过 shared("code-editor.menu") 桥回 code-editor，由它 120ms 轮询执行。
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { closeOverlay, hc, props, setShared, theme } from "herdr";

// 菜单项按固定顺序排列；sep 是分隔线。禁用项仍然显示，但置灰且没有 hover/点击处理。
// props 缺失时（herdr-app check 会这样渲染一次）返回空列表，不产生任何副作用。
function menuEntries(p) {
  if (!p || !Number.isInteger(p.index)) return [];
  const out = [];
  const bridge = (action, mode) => (cx) => {
    setShared("code-editor.menu", {
      action,
      index: p.index,
      ...(Number.isInteger(p.group) ? { group: p.group } : {}),
      ...(mode ? { mode } : {}),
      at: Date.now(),
    });
    closeOverlay(props().overlay);
  };
  out.push({ label: "关闭", enabled: true, run: bridge("close") });
  out.push({ label: "关闭其他", enabled: Number(p.count) > 1, run: bridge("closeOthers") });
  out.push({ label: "关闭右侧标签页", enabled: Number(p.rightCount) > 0, run: bridge("closeRight") });
  out.push({ label: "关闭已保存", enabled: Number(p.savedCount) > 0, run: bridge("closeSaved") });
  out.push({ label: "全部关闭", enabled: true, run: bridge("closeAll") });
  out.push({ sep: true });
  out.push({ label: "复制路径", enabled: true, run: (cx) => {
    try { cx.write_to_clipboard(String(p.path ?? "")); } catch {}
    closeOverlay(props().overlay);
  } });
  out.push({ label: "复制相对路径", enabled: Boolean(p.relative), run: (cx) => {
    try { cx.write_to_clipboard(String(p.rel ?? "")); } catch {}
    closeOverlay(props().overlay);
  } });
  if (p.markdown || p.image) {
    const toPreview = p.mode !== "preview";
    out.push({ sep: true });
    out.push({ label: toPreview ? "打开预览" : "返回源码", enabled: true, run: bridge("mode", toPreview ? "preview" : "source") });
  }
  out.push({ sep: true });
  out.push({ label: "在文件资源管理器中显示", enabled: true, run: () => {
    // p.path 是 POSIX 形式的 Windows 盘符路径；explorer 只认反斜杠。
    const nativePath = String(p.path ?? "").replace(/\//g, "\\");
    hc(["exec", "--timeout", "8", "cmd.exe", "/c", 'explorer.exe /select,"' + nativePath + '"']).catch(() => {});
    closeOverlay(props().overlay);
  } });
  out.push({ label: "在文件树中定位", enabled: Boolean(p.revealable), run: bridge("reveal") });
  out.push({ sep: true });
  out.push({ label: "向右拆分", enabled: Boolean(p.canSplit), run: bridge("splitRight") });
  return out;
}

export default class CodeTabMenu extends View {
  init(_props, cx) {
    this.list = menuEntries(props() ?? {});
    // 选中索引在 init 里落到第一个可用项，之后 ↑/↓ 只在可用项之间移动。
    this.at = this.list.findIndex((item) => !item.sep && item.enabled);
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  enabledIndices() {
    const out = [];
    for (let i = 0; i < this.list.length; i++) if (!this.list[i].sep && this.list[i].enabled) out.push(i);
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
    if (!item || item.sep || !item.enabled) return;
    item.run(cx);
  }

  render() {
    const t = theme();
    return v_flex().id("ce-tab-menu").w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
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
        ? div().id(`ce-tab-menu-sep-${i}`).mx(7).my(4).h(1).bg(t.border)
        : h_flex().id(`ce-tab-menu-${i}`).h(30).px(8).rounded(7).items_center()
          .when(item.enabled, el => el
            .when(i === this.at, row => row.bg(t.selected))
            .hover(s => s.bg(t.hover))
            .on_click((_e, cx) => { cx.stop_propagation(); this.choose(i, cx); }))
          .when(!item.enabled, el => el.text_color(t.dim))
          .child(div().flex_1().min_w(0).truncate().child(item.label))));
  }
}
