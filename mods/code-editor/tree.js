// The code editor's file tree. A pure view: main.js owns the data and this draws it.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme } from "herdr";

const MAX_DEPTH = 40;

// Marks are keyed by absolute path; root may or may not end with a slash.
const absolute = (root, path) => `${root.endsWith("/") ? root : `${root}/`}${path}`;
const markColor = (t, mark) => mark === "M" ? t.blocked : mark === "A" ? t.ansi2 : t.ansi1;

// 把当前展开状态拍平成可见行（深度优先）。行直接挂在滚动区域的子级，
// ScrollHandle.scroll_to_item 才能按下标滚到目标行（「在文件树中定位」）。
export function visibleRows(ctx, prefix = "", depth = 0, out = []) {
  if (depth > MAX_DEPTH) return out;
  for (const entry of ctx.entries.get(prefix) ?? []) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    const open = Boolean(entry.dir) && ctx.folders.has(path);
    out.push({ entry, path, depth, open });
    if (open) visibleRows(ctx, path, depth + 1, out);
  }
  return out;
}

// 目标路径在可见行里的下标；不在当前展开范围内时返回 -1。
export function rowIndex(ctx, path) {
  return visibleRows(ctx).findIndex((row) => row.path === path);
}

function rowElement(ctx, row, t) {
  const { entry, path, depth, open } = row;
  const mark = ctx.root ? ctx.marks[absolute(ctx.root, path)] : undefined;
  // 「在文件树中定位」的短暂高亮：整行铺强调色，文字与图标反过来用 accent_foreground；
  // 约 2.5 秒后 main.js 清掉 revealPath，行恢复原样。
  const revealed = path === ctx.revealPath;
  // id 带 epoch：换 workspace 时所有行 id 一起变化，GPUI 整批重建而不是按位置配对。
  return h_flex().id(`ce-tree-${ctx.epoch ?? 0}-${path}`)
    .h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center().rounded(7).cursor_pointer()
    .when(path === ctx.activePath, el => el.bg(t.selected))
    .when(path === ctx.selectedPath && path !== ctx.activePath, el => el.bg(t.hover))
    .when(revealed, el => el.bg(t.accent).text_color(t.accent_foreground))
    .hover(s => s.bg(t.hover))
    // 必须用事件回调自带的 cx：render 期间捕获的 cx 在渲染结束后失效
    // （"cx is no longer valid: it was captured during an earlier call"），
    // 用它发起的异步操作会永久挂起。
    .on_click((_event, cx) => entry.dir ? ctx.onToggleFolder(path, cx) : ctx.onOpenFile(path, cx))
    .on_mouse_down("right", (event, cx) => { cx.stop_propagation(); ctx.onContextMenu(path, entry, event, cx); })
    .child(entry.dir ? svg(`mods/files/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(revealed ? t.accent_foreground : t.dim) : div().w(12).flex_none())
    .child(svg(`mods/files/${entry.dir ? "folder" : "file"}.svg`).size(14).flex_none().text_color(revealed ? t.accent_foreground : t.muted))
    .child(div().flex_1().min_w(0).truncate().child(entry.name))
    .when(Boolean(mark), el => el.child(div().text_size(11).text_color(revealed ? t.accent_foreground : markColor(t, mark)).child(mark)));
}

export function renderTree(ctx) {
  const t = theme(), rootEntries = ctx.entries.get("") ?? [];
  // 空白处右键 = 工作区根菜单（VS Code 行为）：新建文件/文件夹、粘贴等。
  // 行自己的右键会 stop_propagation，不会冒泡到这里。
  const rootName = String(ctx.root ?? "").replace(/\/+$/, "").split("/").pop() || String(ctx.root ?? "");
  // 行直接作为滚动区域的子级（与内置 files mod 相同），这样 ScrollHandle.scroll_to_item
  // 可以按行下标定位。行与「加载中/空态」提示都有稳定 id（行 id 含 epoch），
  // 整行集合变化时 GPUI 按 id 识别为删除+新建，而不是把新旧行按位置配对。
  return v_flex().id("code-editor-tree").flex_1().min_h(0).overflow_y_scrollbar().p(6).text_color(t.foreground).text_size(13)
    .when(Boolean(ctx.scrollHandle), el => el.track_scroll(ctx.scrollHandle))
    .when(Boolean(ctx.root), el => el.on_mouse_down("right", (event, cx) => {
      cx.stop_propagation();
      ctx.onContextMenu("", { name: rootName, dir: true }, event, cx);
    }))
    .children(visibleRows(ctx).map((row) => rowElement(ctx, row, t)))
    .when(Boolean(ctx.error), el => el.child(div().id("ce-tree-error").p(8).text_size(12).text_color(t.ansi1).child(ctx.error)))
    .when(!ctx.error && !rootEntries.length, el => el.child(div().id("ce-tree-empty").p(8).text_size(12).text_color(t.dim)
      .child(ctx.loading ? "Loading files…" : ctx.root ? "No files" : "No folder")))
    .when(ctx.limited, el => el.child(div().id("ce-tree-limited").p(8).text_size(11).text_color(t.dim)
      .child("File list limited to 500 entries per folder and 5,000 total")));
}
