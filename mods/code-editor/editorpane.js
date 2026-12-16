// 编辑区：EditorState 的唯一创建点 + 编辑器、冲突条、底部状态行的渲染。
// 注意：d.ts 与 files/main.js 都表明 Editor/EditorState 属于 gpui-base，gpui-kit 不导出它们。
import { div } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, TextView } from "gpui-base";
import { theme, settings } from "herdr";
import { isMarkdown, langFor } from "./pure.js";
import { normalizeMode, previewTextOf } from "./mdpreview.js";

// §6.5：只在 createEditor 里创建 EditorState；renderEditor 永远不新建状态。
export function createEditor(text, rel) {
  const t = theme(), font = settings();
  return EditorState.new({
    language: langFor(rel),
    value: text,
    font_family: font.font_family,
    font_size: font.font_size,
    readonly: false,
    line_numbers: true,
    folding: true,
    // markdown 默认按窗口宽度换行，其他文件保持横向滚动。
    soft_wrap: isMarkdown(rel),
    tab_size: 2,
    hard_tabs: false,
    syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 },
  });
}

const STATUS = { clean: "", dirty: "未保存", saving: "保存中…", conflict: "外部已修改", error: "打开失败" };
const statusColor = (t, kind) => kind === "conflict" || kind === "error" ? t.ansi1 : kind === "dirty" ? t.accent : t.dim;

// 冲突条按钮：带 id 的 div，颜色全部取自 theme()。
// onClick 接收事件回调的 cx：render 捕获的 cx 渲染后即失效，不能用于异步操作。
function action(id, label, t, onClick, solid) {
  return div().id(id).h(24).px(10).flex().flex_none().items_center().rounded(6).text_size(12).cursor_pointer()
    .bg(solid ? t.solid : t.raised).text_color(solid ? t.solid_foreground : t.foreground)
    .when(!solid, el => el.border_1().border_color(t.border))
    .hover(s => s.bg(t.hover))
    .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
    .child(label);
}

// 模式栏的分段按钮：id 固定，避免 GPUI 按位置识别；点击用事件自带的 cx。
function modeButton(id, label, active, mode, ctx, t) {
  return div().id(id).h(22).px(8).flex().items_center().rounded(5).text_size(11.5).cursor_pointer()
    .when(active, el => el.bg(t.selected).text_color(t.foreground))
    .when(!active, el => el.text_color(t.muted).hover(s => s.bg(t.hover)))
    .on_click((_e, cx) => { cx.stop_propagation(); ctx.onSetMode(mode, cx); })
    .child(label);
}

// 模式栏始终挂载（id 固定），非 markdown 收成 0 高、无边框、无子元素，
// 避免条件插入导致相邻 Editor 的位置配对变化。
function modeBar(ctx, t, mode) {
  const markdown = Boolean(ctx.markdown);
  return h_flex().id("ce-md-bar")
    .when(markdown, el => el.h(30).flex_none().px(8).items_center().border_b(1).border_color(t.border))
    .when(!markdown, el => el.h(0).flex_none())
    .when(markdown, el => el
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(ctx.rel ?? ""))
      .child(h_flex().id("ce-mode-switch").flex_none().gap(2).items_center()
        .child(modeButton("ce-mode-source", "源码", mode === "source", "source", ctx, t))
        .child(modeButton("ce-mode-preview", "预览", mode === "preview", "preview", ctx, t))));
}

export function renderEditor(ctx) {
  const t = theme(), font = settings();
  const kind = ctx.status?.kind ?? "clean";
  const message = ctx.status?.message || STATUS[kind] || "";
  const pos = `${ctx.line ?? "-"}:${ctx.column ?? "-"}`;
  const markdown = Boolean(ctx.markdown);
  const mode = normalizeMode(ctx.mode, markdown);
  // 切换模式不重建 EditorState（由 main.js 持有）；预览文本是编辑器里的最新内容。
  const content = markdown && mode === "preview"
    ? v_flex().id("ce-md-preview").flex_1().min_h(0).w_full().overflow_y_scrollbar().p(16)
      .bg(t.background).text_color(t.foreground).text_size(13.5)
      .child(TextView.markdown("ce-md-text", previewTextOf(ctx.previewText)).w_full().selectable(true))
    : Editor.new(ctx.state).id("ce-editor").font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0);
  return v_flex().id("code-editor-pane").flex_1().min_w(0).min_h(0)
    .bg(t.background).text_color(t.foreground).text_size(13)
    .when(kind === "conflict", el => el.child(h_flex().id("ce-conflict").h(40).flex_none().px(10).gap(8).items_center()
      .bg(t.raised).border_b(1).border_color(t.ansi1)
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.ansi1).child("外部已修改"))
      .child(action("ce-reload", "重新加载", t, (cx) => ctx.onReload(cx), false))
      .child(action("ce-overwrite", "覆盖保存", t, (cx) => ctx.onOverwrite(cx), true))
      .child(action("ce-dismiss", "忽略", t, (cx) => ctx.onDismissConflict(cx), false))))
    .child(modeBar(ctx, t, mode))
    // 稳定 id：切工作区/冲突条增删会让元素位置变化，无 id 时 GPUI 按位置识别，
    // 会把“Editor 被无 handler 元素替换”判成 on_mouse_up handler 变化而拒绝重渲染。
    .child(content)
    .child(h_flex().id("ce-status").h(24).flex_none().px(10).gap(8).items_center()
      .bg(t.chrome).border_t(1).border_color(t.border)
      .child(div().min_w(0).truncate().text_size(11).text_color(t.muted).child(ctx.rel ?? ""))
      .when(Boolean(message), el => el.child(div().flex_none().text_size(11).text_color(statusColor(t, kind)).child(message)))
      .child(div().flex_1())
      .child(div().flex_none().text_size(11).text_color(t.dim).child(pos)));
}
