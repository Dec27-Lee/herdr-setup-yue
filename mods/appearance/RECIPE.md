# Appearance panel（外观设置）

**看到什么**：命令面板搜「外观设置」打开一个 920×820 覆盖层面板；左侧导航（主题 / 背景 / 终端 / 布局 / 交互），右侧整页滚动。

**怎么用**：

- 主题：两列主题网格，点击即 `app.theme` 切换；800ms 后按新主题重新推导布局 `colors` 的 alpha。
- 背景：选图、移除背景，以及三个 5% 一档的滑块——透明度（`terminal_opacity`）、卡片不透明度（tab 块 `pane.background` 的 alpha）、画布遮罩（`work-body.background` 的 alpha）。
- 终端 / 布局：字号、行高、字宽、滚动速度、最小对比度、界面缩放、连字、明暗；pane 间距、圆角、边框宽度、标题栏高度、内边距、侧栏宽度。
- 交互：焦点跟随鼠标开关、停留时长、未选中蒙层、选中边框宽度与颜色（脏值写 `shared.json` 的 `focusLook`，由 `pane-equalize` 应用）。

**怎么做的**：gpui-kit `View`；直接改 `settings.json` 与当前显示的布局文件；背景图用 `pickFiles()` + PowerShell 复制到 `backgrounds/`；主题走 `run("app.theme")`。

**注意**：

- `TRANSPARENT_KEYS = ["chrome"]`：只有侧栏/标签栏/状态栏跟随背景透图；`surface`/`popover`/`raised`（Settings、本面板、菜单、toast）保持不透明。改这里要同步文档。
- 背景图只在布局加载时读入，换图需要切走再切回；只调滑块是热更新。
- 写文件后的 `cx` 可能已失效，统一由 300ms 定时器用新 `cx` 重绘。
- 选图依赖 PowerShell，macOS/Linux 需改成 `exec("cp", [src, dest])`。

**完成标准**：`herdr-app check ~/.config/herdr-app/mods/appearance` 输出 `check passed`；打开面板、动三个滑块、切主题后 `herdr-app status` 的 `errors` 为 `[]`。
