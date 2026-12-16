// 页签条：纯渲染，页签数据与回调全部由 main.js 通过 ctx 传入。
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme } from "herdr";

// renderTabs 是纯函数，没有实例可挂悬停状态；这里只记录当前悬停的页签路径，
// 用来决定 × 的显隐。多个窗口同时打开时，最多在别的窗口下一次重绘前多显示一个 ×。
let hovered = null;

function setHover(path, on, cx) {
  if (on) {
    if (hovered === path) return;
    hovered = path;
  } else if (hovered === path) {
    hovered = null;
  } else {
    return;
  }
  cx.notify();
}

// × 按钮本体：只在悬停或活动页签的关闭槽位里挂载；点它时先阻止冒泡，避免顺带切页签。
function closeButton(ctx, i, t) {
  return div().id(`ce-tab-close-${ctx.tabs[i].path}`).w(16).h(16).flex_none().flex().items_center().justify_center()
    .rounded(4).text_size(13).text_color(t.muted).cursor_pointer()
    .hover(s => s.bg(t.hover).text_color(t.foreground))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => { cx.stop_propagation(); ctx.onClose(i, cx); })
    .child("×");
}

export function renderTabs(ctx) {
  const t = theme(), tabs = ctx.tabs ?? [];
  const key = ctx.key ?? "0";
  // CONTRACT-BUG: §8.2 要求脏页签第一次点 × 变「确认」、2 秒后还原，
  // 但冻结的 ctx 没有“待确认”状态字段，× 的文案只能由 main.js 的 onClose 逻辑决定。
  return h_flex().id(`code-editor-tabs-${key}`).w_full().min_w(0).h(34).flex_none().px(6).gap(2).items_center()
    .bg(t.chrome).border_b(1).border_color(t.border).overflow_x_scrollbar()
    // 每个分栏的页签条各自上报自己的窗口坐标，拖拽时据此判断落点。
    .on_window_mouse_move((e) => ctx.onMove?.(e))
    .children(tabs.map((tab, i) => {
      const on = i === ctx.active;
      // 宽度固定：1px 边框始终存在（未选中也画全色边框，避免无边界的漂浮感），尾部三个槽位（脏标记、文件名、
      // 关闭）在任何状态下都挂载。切换选中/悬停/脏标记时元素结构与宽度不变，页签条不抖动。
      // 三态层次：未选中 = 边框；悬停 = 边框 + hover 底色；选中 = 边框 + raised 底色 + 亮字。
      return h_flex().id(`ce-tab-${tab.path}`).h(28).flex_none().min_w(90).max_w(220).px(9).gap(6).items_center()
        .rounded(6).border_1().border_color(t.border).text_size(12.5).cursor_pointer()
        .bg(on ? t.raised : t.chrome).text_color(on ? t.foreground : t.muted)
        .when(ctx.draggingPath === tab.path, el => el.opacity(0.45))
        .hover(s => s.bg(t.hover))
        .tooltip(tab.path)
        .on_hover((over, cx) => setHover(tab.path, over, cx))
        // 事件 cx：render 捕获的 cx 渲染后即失效。
        .on_click((_e, cx) => ctx.onSelect(i, cx))
        // 左键按下只记录拖拽候选；移动超过阈值后由窗口级 mouse-move 接管，松手在 main.js 里落位。
        .on_mouse_down("left", (e, cx) => ctx.onDragStart?.(i, e, cx))
        .on_window_mouse_move((e) => ctx.onTabMove?.(tab.path, e))
        .on_mouse_down("middle", (_e, cx) => { cx.stop_propagation(); ctx.onClose(i, cx); })
        // 右键把页签序号交给 main.js，由它打开 ce-tab-menu。
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); ctx.onContext(i, cx); })
        // 脏标记槽位：固定 8px，dirty 时画 ●，否则留空。
        .child(div().id(`ce-tab-dirty-${tab.path}`).w(8).h(16).flex_none().flex().items_center().justify_center()
          .text_size(10).text_color(t.accent)
          .when(Boolean(tab.dirty), el => el.child("●")))
        .child(div().flex_1().min_w(0).truncate().child(tab.name))
        // 关闭槽位：固定 16px，选中或悬停时才有 ×（带点击处理）；空槽位没有事件处理，避免误关。
        .child(div().id(`ce-tab-close-slot-${tab.path}`).w(16).h(16).flex_none().flex().items_center().justify_center()
          .when(on || hovered === tab.path, el => el.child(closeButton(ctx, i, t))));
    }));
}
