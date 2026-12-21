// 编辑区：EditorState 的唯一创建点 + 编辑器、冲突条、底部状态行的渲染。
// 注意：d.ts 与 files/main.js 都表明 Editor/EditorState 属于 gpui-base，gpui-kit 不导出它们。
import { div, image as imageElement, svg } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, Input, TextView } from "gpui-base";
import { theme, settings } from "herdr";
import { containRect, inRect, isMarkdown, isRaster, langFor } from "./pure.js";
import { normalizeMode, previewTextOf } from "./mdpreview.js";

// 语法配色对齐 VS Code Dark+ 的角色分配，颜色取自当前主题的 ANSI 调色板：
// 关键字/常量/布尔=蓝，字符串与内联代码=琥珀，数字=浅绿，函数=黄，类型=青，变量=浅蓝，
// 注释=灰，运算符/标点=近白，转义=黄；Markdown 标题/列表/链接=蓝、引用=灰。
// 注意：Herdr 给 JSON 的键和字符串值都归类为 string（没有 property-name 语义键），
// 两者同色；但布尔/常量、数字、标点现在与字符串明显区分。
function syntaxColors(t) {
  return {
    keyword: t.ansi4,
    string: t.ansi3,
    comment: t.dim,
    function: t.ansi11,
    type: t.ansi2,
    number: t.ansi10,
    constant: t.ansi4,
    variable: t.ansi12,
    boolean: t.ansi4,
    operator: t.foreground,
    punctuation: t.foreground,
    "string.escape": t.ansi11,
    heading: t.ansi4,
    strong: t.foreground,
    emphasis: t.foreground,
    code: t.ansi3,
    quote: t.dim,
    list: t.ansi4,
    link: t.ansi4,
  };
}

// §6.5：只在 createEditor 里创建 EditorState；renderEditor 永远不新建状态。
export function createEditor(text, rel) {
  const t = theme(), font = settings();
  return EditorState.new({
    language: langFor(rel),
    value: text,
    font_family: font.font_family,
    font_size: font.font_size,
    readonly: isRaster(rel),
    line_numbers: true,
    folding: true,
    // markdown 默认按窗口宽度换行，其他文件保持横向滚动。
    soft_wrap: isMarkdown(rel),
    tab_size: 2,
    hard_tabs: false,
    syntax: syntaxColors(t),
  });
}

const STATUS = { clean: "", dirty: "未保存", saving: "保存中…", conflict: "外部已修改", error: "打开失败" };
const statusColor = (t, kind) => kind === "conflict" || kind === "error" ? t.ansi1 : kind === "dirty" ? t.accent : t.dim;

// 冲突条按钮：带 id 的 div，颜色全部取自 theme()。
// onClick 接收事件回调的 cx：render 捕获的 cx 渲染后即失效，不能用于异步操作。
function action(id, label, t, onClick, solid, k) {
  return div().id(`${id}${k}`).h(24).px(10).flex().flex_none().items_center().rounded(6).text_size(12).cursor_pointer()
    .bg(solid ? t.solid : t.raised).text_color(solid ? t.solid_foreground : t.foreground)
    .when(!solid, el => el.border_1().border_color(t.border))
    .hover(s => s.bg(t.hover))
    .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
    .child(label);
}

// 模式栏的分段按钮：id 固定，避免 GPUI 按位置识别；点击用事件自带的 cx。
function modeButton(id, label, active, mode, ctx, t, k) {
  return div().id(`${id}${k}`).h(22).px(8).flex().items_center().rounded(5).text_size(11.5).cursor_pointer()
    .when(active, el => el.bg(t.selected).text_color(t.foreground))
    .when(!active, el => el.text_color(t.muted).hover(s => s.bg(t.hover)))
    .on_click((_e, cx) => { cx.stop_propagation(); ctx.onSetMode(mode, cx); })
    .child(label);
}

// 文件标题栏：所有文件都显示（左侧路径）；有未保存改动时右侧出现保存图标；
// Markdown 和图片额外带「源码 / 预览」分段。始终挂载、id 固定，避免条件插入导致相邻 Editor 的位置配对变化。
// k 是分栏后缀：同一窗口并排多个编辑区时，各分栏的元素 id 必须互不相同。
function saveButton(ctx, t, k) {
  return div().id(`ce-save-file${k}`).h(22).px(7).flex().flex_none().items_center().gap(4).rounded(5).cursor_pointer()
    .bg(t.solid).text_color(t.solid_foreground)
    .hover(s => s.opacity(0.88))
    .on_click((_e, cx) => { cx.stop_propagation(); ctx.onSave(cx); })
    .child(svg("mods/code-editor/save.svg").size(12))
    .child(div().text_size(11).child("保存"));
}

function fileBar(ctx, t, mode, k) {
  const previewable = Boolean(ctx.markdown || ctx.image);
  return h_flex().id(`ce-md-bar${k}`).h(30).flex_none().px(8).items_center().gap(8)
    .border_b(1).border_color(t.border)
    .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(ctx.rel ?? ""))
    // 远端空间的文件经 hc 读写（保存分块写入），在标题栏标出来。
    .when(Boolean(ctx.remote), el => el.child(div().flex_none().h(18).px(6).flex().items_center().rounded(4)
      .bg(t.raised).text_size(10.5).text_color(t.dim).child("远端")))
    .when(Boolean(ctx.dirty), el => el.child(saveButton(ctx, t, k)))
    .when(previewable, el => el.child(h_flex().id(`ce-mode-switch${k}`).flex_none().gap(2).items_center()
      .child(modeButton("ce-mode-source", "源码", mode === "source", "source", ctx, t, k))
      .child(modeButton("ce-mode-preview", "预览", mode === "preview", "preview", ctx, t, k))));
}

// 文件内查找/替换浮层（Ctrl+F / Ctrl+H）：像 VS Code 的 find widget 一样浮在编辑器右上角，
// 不挤压编辑区；查找框 + 区分大小写 + 计数 + 上一个/下一个 + 关闭，展开后多出替换行。
// 状态与 InputState 都由 main.js 持有。
function findButton(id, label, tip, t, onClick, active, k) {
  return div().id(`${id}${k}`).h(22).min_w(22).px(5).flex().flex_none().items_center().justify_center()
    .rounded(5).text_size(11.5).cursor_pointer().tooltip(tip)
    .when(active, el => el.bg(t.selected).text_color(t.foreground))
    .when(!active, el => el.text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)))
    .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
    .child(label);
}

function findBar(ctx, t, k) {
  const f = ctx.find;
  const total = f.count ?? 0;
  const countText = !f.query ? "" : total ? `${f.index >= 0 ? f.index + 1 : 0}/${total}` : "无结果";
  const input = (id, state) => div().id(id).key_context("CodeEditor").flex_none()
    .child(Input.new(state).h(24).w(190).px(6).rounded(5)
      .border_1().border_color(t.input).bg(t.background).text_size(12).text_color(t.foreground));
  // 浮层盖在内容之上：点击浮层自身（含空白）不冒泡到分栏，避免焦点被编辑器抢走。
  return v_flex().id(`ce-find${k}`).key_context("CodeEditor").absolute().top(6).right(18).w(400)
    .gap(2).p(4).rounded(6).bg(t.popover).border_1().border_color(t.border).shadow_lg()
    .on_mouse_down("left", (_e, ecx) => ecx.stop_propagation())
    .child(h_flex().id(`ce-find-row${k}`).h(32).flex_none().px(4).gap(6).items_center()
      .child(div().id(`ce-find-toggle-expand${k}`).h(22).w(18).flex().flex_none().items_center().justify_center()
        .rounded(4).cursor_pointer().text_size(10).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); f.onToggleReplace(cx); })
        .child(f.replaceOpen ? "▾" : "▸"))
      .child(f.input ? input(`ce-find-input${k}`, f.input) : div().w(200))
      .child(findButton("ce-find-case", "Aa", "区分大小写", t, (cx) => f.onToggleCase(cx), f.caseSensitive, k))
      .child(div().flex_none().min_w(44).text_size(11).text_color(total ? t.dim : t.ansi1).child(countText))
      .child(findButton("ce-find-prev", "↑", "上一个 (Shift+Enter)", t, (cx) => f.onPrev(cx), false, k))
      .child(findButton("ce-find-next", "↓", "下一个 (Enter)", t, (cx) => f.onNext(cx), false, k))
      .child(div().flex_1())
      .child(findButton("ce-find-close", "✕", "关闭 (Esc)", t, (cx) => f.onClose(cx), false, k)))
    .when(f.replaceOpen, (el) => el.child(h_flex().id(`ce-find-replace-row${k}`).h(30).flex_none().px(4).gap(6).items_center()
      .child(div().w(18).flex_none())
      .child(f.replaceInput ? input(`ce-replace-input${k}`, f.replaceInput) : div().w(200))
      .child(action("ce-replace-one", "替换", t, (cx) => f.onReplace(cx), false, k))
      .child(action("ce-replace-all", "全部替换", t, (cx) => f.onReplaceAll(cx), true, k))))
    // 匹配列表：列出每一处匹配（行号 + 片段），关键词用强调色标出；点击跳到该处。
    // 编辑器控件没有“给所有匹配范围着色”的接口，这是让每处匹配都可看见、可点击的方式。
    .when((f.rows ?? []).length > 0, (el) => el.child(v_flex().id(`ce-find-list${k}`).max_h(180).min_h(0)
      .overflow_y_scrollbar().border_t(1).border_color(t.border).p(2).gap(1)
      .when(Boolean(f.scrollHandle), (list) => list.track_scroll(f.scrollHandle))
      .children(f.rows.map((r) => h_flex().id(`ce-find-row-${r.index}${k}`).h(20).px(4).gap(6).flex_none().items_center()
        .rounded(4).cursor_pointer().text_size(11)
        .when(r.index === f.index, (row) => row.bg(t.selected))
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { cx.stop_propagation(); f.onJump(r.index, cx); })
        .child(div().flex_none().min_w(40).text_color(t.dim).child(`${r.line}:${r.column}`))
        .child(h_flex().flex_1().min_w(0).overflow_hidden().items_center()
          .child(div().flex_none().text_color(t.muted).child(r.before))
          .child(div().flex_none().text_color(t.accent).font_semibold().child(r.match))
          .child(div().flex_none().text_color(t.muted).child(r.after)))))));
}

// #rrggbb 拼 alpha 后缀；非 6 位 hex 原样返回。
function withAlpha(c, aa) {
  return typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c) ? c + aa : c;
}

// Markdown 预览：TextView 支持按源文本偏移铺底色（highlight_range），
// 所以预览模式能给查找的每一处匹配上背景色（编辑器正文做不到——EditorState 没有高亮 API）。
// 全部匹配用半透明琥珀色，当前匹配用更亮的强调色；偏移是 UTF-16，直接对应 markdown 源。
// 数据在 ctx.find.previewRanges（由 main.js 的查找上下文传入）。
function previewView(ctx, text, t, k) {
  let view = TextView.markdown(`ce-md-text${k}`, text).w_full().selectable(true);
  const ranges = ctx.find?.previewRanges ?? [];
  const len = text.length;
  for (const r of ranges) {
    if (!r) continue;
    const start = Math.max(0, Number(r.start) || 0);
    const end = Math.min(len, Number(r.end) || 0);
    if (end <= start) continue;
    view = view.highlight_range(start, end, withAlpha(r.current ? t.accent : t.ansi3, r.current ? "cc" : "73"));
  }
  return view;
}

// 「查看大图」overlay：openOverlay 以 viewer 模式再开一个本 mod 实例（见 main.js init），
// 这里画标题栏（缩放/适应/复制/关闭）+ 整幅图片；Esc / 点旁边由 Herdr 的 dialog 关闭。
// 缩放是相对“适应窗口”的倍数，靠改图片尺寸实现（GPUI 没有 transform，旋转暂不支持）；
// 放大后按住左键拖动平移，滚轮/触控板捏合缩放，双击在适应与 2× 之间切换，右键复制图片。
export function renderImageViewer(ctx) {
  const t = theme();
  const zoom = Number(ctx.zoom) || 1;
  const pan = ctx.pan ?? { x: 0, y: 0 };
  const size = ctx.size ?? null;
  // image() 只认像素尺寸（百分比 w/h 实测不放大），所以放大 = 图片区尺寸 × zoom。
  const scaled = Boolean(size) && zoom !== 1;
  const btn = (id, label, onPress) => div().id(id).flex_none().h(22).px(7).flex().items_center().rounded(4)
    .text_size(12).text_color(t.muted).hover((s) => s.bg(t.hover)).child(label)
    .on_mouse_down("left", (_event, ecx) => { ecx.stop_propagation(); onPress(ecx); });
  return v_flex().id("ce-image-viewer").size_full().min_h(0)
    .bg(t.background).text_color(t.foreground)
    .child(h_flex().id("ce-image-viewer-bar").h(34).flex_none().px(10).gap(6).items_center()
      .bg(t.chrome).border_b(1).border_color(t.border)
      .child(div().flex_1().min_w(0).truncate().text_size(12).child(ctx.title ?? ""))
      .when(Boolean(ctx.note), el => el.child(div().flex_none().text_size(11).text_color(t.dim).child(ctx.note)))
      .child(btn("ce-image-viewer-out", "−", (ecx) => ctx.onZoomOut?.(ecx)))
      .child(div().id("ce-image-viewer-pct").flex_none().min_w(38).text_size(11).text_color(t.dim).child(`${Math.round(zoom * 100)}%`))
      .child(btn("ce-image-viewer-in", "+", (ecx) => ctx.onZoomIn?.(ecx)))
      .child(btn("ce-image-viewer-fit", "适应", (ecx) => ctx.onFit?.(ecx)))
      .child(btn("ce-image-viewer-copy", "复制", (ecx) => ctx.onCopy?.(ecx)))
      .child(btn("ce-image-viewer-close", "✕", (ecx) => ctx.onClose?.())))
    .child(v_flex().id("ce-image-viewer-body").flex_1().min_h(0).w_full().overflow_hidden().items_center().justify_center()
      .on_size_change((sz, ecx) => ctx.onSize?.(sz, ecx))
      .on_scroll_wheel((event, ecx) => ctx.onWheel?.(event, ecx))
      .on_pinch((event, ecx) => ctx.onPinch?.(event, ecx))
      .on_mouse_down("left", (event, ecx) => {
        if (event.click_count === 2) ctx.onDoubleClick?.(ecx);
        else ctx.onDragStart?.(event, ecx);
      })
      .on_mouse_move((event, ecx) => ctx.onDragMove?.(event, ecx))
      .on_mouse_up("left", (_event, ecx) => ctx.onDragEnd?.(ecx))
      .on_mouse_down("right", (_event, ecx) => { ecx.stop_propagation(); ctx.onCopy?.(ecx); })
      .when(Boolean(ctx.image), el => el.child(imageElement(ctx.image)
        // flex_none 必须有：否则图片作为 flex 子项会被 shrink 回容器宽度，w/h 再大也不生效。
        .flex_none()
        // 适应（zoom=1）按自然尺寸并限制在窗口内；放大用像素尺寸，去掉 max 才能溢出窗口。
        .when(scaled, img => img.w(Math.round(size.width * zoom)).h(Math.round(size.height * zoom)))
        .when(!scaled, img => img.max_w_full().max_h_full())
        .when(Boolean(pan.x) || Boolean(pan.y), img => img.ml(pan.x).mt(pan.y))))
      .when(!ctx.image, el => el.child(div().text_color(t.dim).child("图片不可用"))));
}

export function renderEditor(ctx) {
  const t = theme(), font = settings();
  const k = ctx.key != null ? `-${ctx.key}` : "";
  const kind = ctx.status?.kind ?? "clean";
  const message = ctx.status?.message || STATUS[kind] || "";
  const pos = `${ctx.line ?? "-"}:${ctx.column ?? "-"}`;
  const markdown = Boolean(ctx.markdown);
  const image = Boolean(ctx.image);
  const mode = normalizeMode(ctx.mode, markdown || image);
  // 切换模式不重建 EditorState（由 main.js 持有）；预览使用 main.js 准备好的文本或图片缓存。
  // 背景由外层容器提供：bare 时是布局里终端 pane 的卡片底色，非 bare 时是 code-editor 自己的实心底色。
  const editor = () => v_flex().id(`ce-editor-wrap${k}`).key_context("CodeEditor").flex_1().min_h(0)
    .child(v_flex().id(`ce-editor-wrap-editor${k}`).key_context("Editor").flex_1().min_h(0)
      .child(v_flex().id(`ce-editor-wrap-input${k}`).key_context("TextInput").flex_1().min_h(0)
        .child(v_flex().id(`ce-editor-wrap-input2${k}`).key_context("Input").flex_1().min_h(0)
          .child(Editor.new(ctx.state).id(`ce-editor${k}`).font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0)))));
  // 预览区的点击命中范围：图片按 contain 居中绘制，只有落在图片矩形内才打开大图。
  // 尺寸未知（WebP 等）时 imageRect 为 null，退回整块区域，保证点击仍有效。
  const pad = 16;
  const inner = ctx.previewSize
    ? { width: ctx.previewSize.width - pad * 2, height: ctx.previewSize.height - pad * 2 }
    : null;
  const imageRect = containRect(inner, ctx.imageSize);
  const content = image && mode === "preview"
    ? v_flex().id(`ce-image-preview${k}`).flex_1().min_h(0).w_full().overflow_hidden().items_center().justify_center().p(pad)
      .on_size_change((size, ecx) => ctx.onPreviewSize?.(size, ecx))
      .on_mouse_down("left", (event, ecx) => {
        if (ctx.onOpenImage && inRect(imageRect, event.local_position, pad)) ctx.onOpenImage(ecx);
      })
      // 右键复制图片：同样只认图片矩形，并阻止冒泡到树的右键菜单。
      .on_mouse_down("right", (event, ecx) => {
        if (!ctx.onCopyImage || !inRect(imageRect, event.local_position, pad)) return;
        ecx.stop_propagation();
        ctx.onCopyImage(ecx);
      })
      .when(Boolean(ctx.imagePath), el => el.child(imageElement(ctx.imagePath).w_full().h_full()))
      .when(!ctx.imagePath, el => el.child(div().text_color(t.dim).child(ctx.status?.message || "图片预览不可用")))
    : image && isRaster(ctx.rel)
      ? v_flex().id(`ce-image-source${k}`).flex_1().min_h(0).w_full().items_center().justify_center().p(24).gap(8)
        .child(div().text_size(14).text_color(t.foreground).child("二进制图片，无文本源码"))
        .child(div().text_size(12).text_color(t.dim).child("请切回「预览」查看图片；如需修改请使用外部图片工具。"))
    : markdown && mode === "preview"
      ? v_flex().id(`ce-md-preview${k}`).flex_1().min_h(0).w_full().overflow_y_scrollbar().p(16)
        .text_color(t.foreground).text_size(13.5)
        .child(previewView(ctx, previewTextOf(ctx.previewText), t, k))
      : editor();
  // 查找浮层与编辑内容同层：stage 相对定位，浮层绝对定位在右上角，编辑器不再被查找条往下推。
  const stage = v_flex().id(`ce-editor-stage${k}`).relative().flex_1().min_h(0).w_full()
    .child(content)
    .when(Boolean(ctx.find?.open), el => el.child(findBar(ctx, t, k)));
  return v_flex().id(`code-editor-pane${k}`).key_context("CodeEditor").flex_1().min_w(0).min_h(0)
    .text_color(t.foreground).text_size(13)
    .when(kind === "conflict", el => el.child(h_flex().id(`ce-conflict${k}`).h(40).flex_none().px(10).gap(8).items_center()
      .bg(t.raised).border_b(1).border_color(t.ansi1)
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.ansi1).child("外部已修改"))
      .child(action("ce-reload", "重新加载", t, (cx) => ctx.onReload(cx), false, k))
      .child(action("ce-overwrite", "覆盖保存", t, (cx) => ctx.onOverwrite(cx), true, k))
      .child(action("ce-dismiss", "忽略", t, (cx) => ctx.onDismissConflict(cx), false, k))))
    .child(fileBar(ctx, t, mode, k))
    // 稳定 id：切工作区/冲突条增删会让元素位置变化，无 id 时 GPUI 按位置识别，
    // 会把“Editor 被无 handler 元素替换”判成 on_mouse_up handler 变化而拒绝重渲染。
    .child(stage)
    .child(h_flex().id(`ce-status${k}`).h(24).flex_none().px(10).gap(8).items_center()
      .bg(t.chrome).border_t(1).border_color(t.border)
      .child(div().min_w(0).truncate().text_size(11).text_color(t.muted).child(ctx.rel ?? ""))
      .when(Boolean(message), el => el.child(div().flex_none().text_size(11).text_color(statusColor(t, kind)).child(message)))
      .child(div().flex_1())
      .child(div().flex_none().text_size(11).text_color(t.dim).child(pos)));
}
