# 本机当前配置（发布快照）

> 记录发布时本机 `~/.config/herdr-app` 的实际取值，供对照和排错。
> 运行时状态（`shared.json`、`layouts/.state/`、`view.json` 等）不入库，换机后以实际安装结果为准。

## 版本

- Herdr App `0.1.21` / herdr-core `0.1.23`，Windows 11。
- 七个 mod 在发布时都通过 `herdr-app check`，`herdr-app status` 的 `errors` 为 `[]`。

## 布局与外观

- 布局：`main-equalize`（`main-equalize-style-only` 是纯样式模板，本机未启用）。
- 主题：`vercel-soft`；`settings.json` 的 `appearance` 为 `dark`。
- 侧栏：布局声明 `268px`；本机点击状态 `sidebar.collapsed=true`，实际折叠为 `44px`（`shared.json` 的 `sidebar.width=268`）。
- 编辑器 panel：布局声明 `520px`（`min 280` / `max 100000`，放宽容纳全屏）；本机点击状态为 `1010px`。
- 背景图：本机为 `backgrounds/wallpaper-1795671230290.jpg`；仓库用 `backgrounds/wallpaper.jpg` 占位。
- 三层透图：`terminal_opacity=0.65`；pane 卡片 `#1111111a`（约 10%）；`work-body` 遮罩 `#000000a6`（65%）。
- 弹窗底色不透明：`surface=#161616`、`popover=#1a1a1a`、`raised=#1f1f1f`；只有 `chrome=#0c0c0ca6` 跟随透图。

## 焦点跟随鼠标

- 当前**关闭**：`shared.json` 的 `focusFollows=false`；在外观设置「交互」里开启后生效。
- 有效停留时长：`focusFollowsDelayMs=30`（代码默认 100ms，面板范围 30–400ms）。
- `shared.json` 里另有旧键 `focusFollowsDelay=75`，当前代码不读取，可忽略。
- 期望外观：未选中蒙层 `veil=0.48`，选中边框 `#a8dcff`（`shared.json` 的 `focusLook`）。
- 指针离开终端时，`pane-equalize` 会把当前布局的 `pane.veil` 置 0、`focus.color` 用普通边框色，形成「未选中」观感。

## `settings.json` 受管值

| 键 | 值 |
| --- | --- |
| `zoom` | `1` |
| `font_size` | `14` |
| `font_ligatures` | `false` |
| `terminal_line_height` | `1` |
| `terminal_cell_width` | `1` |
| `terminal_scroll_speed` | `1` |
| `minimum_contrast` | `1` |
| `appearance` | `dark` |

本机另有 `copy_on_select: false`（**建议必须保持关闭**：开启后选中即写系统剪贴板，拖选或调整选区会反复覆盖剪贴板；关闭后按 `Ctrl+C` 复制）和 `sounds.enabled: true`。`copy_on_select` 不随片段发布，但安装后应确认它是 `false`；`sounds.enabled` 属个人习惯。

`copy_on_select` 只管 Herdr 自己的选区。Claude Code 全屏 TUI 自己接管鼠标、自带选中复制，本机已在全局 `~/.claude.json` 写 `"copyOnSelect": false` 关掉（热加载生效）；它默认开启，不经终端直接写系统剪贴板，Herdr 侧任何开关都拦不住。换机器或升级后要单独确认这一项。

## `keys.json` 受管值

| 键 | 动作 |
| --- | --- |
| `global.alt-e` | `layout.toggle`，`id: panel` |
| `terminal.ctrl-c` | `terminal.copy`（有选区复制，无选区中断） |
| `terminal.ctrl-v` | `terminal.paste_image`（统一粘贴：文本由 Herdr 粘；本机图片交给程序；远程图片复制文件 + 粘路径） |

其余按键（`alt-1..9`、`alt-h/j/k/l`、`ctrl-shift-*` 等）是 Herdr 的默认绑定，不随仓库片段发布。

## Mods

| mod | 说明 |
| --- | --- |
| `appearance` | 外观设置面板；选图依赖 PowerShell |
| `code-editor` | 文件树 + 多页签编辑器 + Markdown / 图片预览 + 链接跳转 |
| `ce-tab-menu` | 页签右键菜单（code-editor 必需） |
| `ce-tree-menu` | 文件树右键菜单（code-editor 必需） |
| `pane-equalize` | 自动均分、终端标题优先、焦点跟随（当前关闭） |
| `tabs-plus` | 标签栏 + 文件树按钮 |
| `win-toast` | Herdr 通知转发到 Windows 通知中心；文案 = 工作区 · 标签 + 状态 · 终端标题，转发状态默认 blocked + done（`shared("win-toast.kinds")` 可改）；Herdr 窗口在前台时不发，只留应用内 toast |

## 不入库的本机内容

- `~/.claude/keybindings.json`：Chat 上下文把 `alt+v`、`ctrl+l`、`ctrl+v` 都绑到 `chat:imagePaste`。Windows 上 Claude Code 图片粘贴默认是 `alt+v`，必须加 `ctrl+v` 才能在 Herdr 里用 `Ctrl+V` 粘本机图片（见安装指南 §6.5.7）。这是 Claude Code 用户配置，不属于 Herdr 仓库。

- `backgrounds/` 下的壁纸。
- `themes/` 顶层 16 套：`vercel-soft`、`win98`、`One Dark`、`卡布奇诺-Catppuccin`、`东京之夜-Tokyo Night`、`德古拉-Dracula`、`AMOLED`、`Flexoki`、`GitHub`、`Gruvbox`、`Monokai`、`opencode`、`Solarized`、`北极-Nord`、`常青森林-Everforest`、`大阪翡翠-Osaka Jade`；`dsh-opencode-palette` 转换出的其余 24 套按色系合并后归档在 `themes/archive/`（顶层主题过多会让设置面板渲染中断，见安装指南 §6.5.3）。
- `mods/code-editor/VERIFY.md`（含本机路径）。
- `data/`（含 code-editor 图片缓存）、`shared.json`、`view.json`、`window.json`、`windows.json`、`seen.json`、`installed.json`、`update-notes*`、`layouts/.state/`、`frame/`。
- Herdr 自动生成的 `gpui-kit.d.ts`、`jsconfig.json`。
