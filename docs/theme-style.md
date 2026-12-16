# Herdr 主题与样式配置（vercel-soft + 四等分卡片 + 背景图）

> 导出自一台 Windows 机器上**当前生效**的 Herdr 配置，Herdr App `0.1.21` / herdr-core `0.1.23`。
> 完整可安装文件在本仓库的 `themes/`、`layouts/`、`mods/`。内容：主题、纯样式布局、settings/keys 片段，以及两个配套 mod（`pane-equalize`：自动均分 + 会话名标题 + 焦点跟随鼠标；`appearance`：外观设置面板）。
> 所有文件放到 `%USERPROFILE%\.config\herdr-app\`（macOS/Linux：`~/.config/herdr-app/`）的对应子目录下即可。
> 本机实际在用的 `main-equalize.json` 还包含代码编辑器侧栏和 tabs-plus 按钮（见 `mods/code-editor`）；样式包里的布局是**纯样式版**（`main-equalize-style-only.json`），两者按需选用。
>
> 本文的「默认值」指代码默认；**本机当前取值**（焦点跟随关闭、延迟 30ms、侧栏折叠、panel 点击尺寸等）见 [`docs/current-setup.md`](current-setup.md)。

## 0. 会得到什么

- **主题**：Vercel 风格深色皮肤，背景 `#111111`、前景 `#ededed`、强调色 `#0070f3`，ANSI 16 色为 Vercel 配色。
- **布局**：左侧栏（46px 顶栏 + spaces/agents + 69px 底栏，宽 268px）、42px 标签栏、pane 卡片（8px 间距、12px 圆角、1px 边框、30px 顶部标题栏、焦点时蓝白边框 `#a8dcff`）、底部 28px 状态栏。布局克隆自 `0.1.18` 的 `main`；`0.1.21` 自带的 `main` 已改用 `sheet-side` / `sheet-tabs` / `sheet-pane`（左右 8px 留白、底部 `work-bottom`），本配置不跟随上游，升级后需手工移植。
- **背景图**：窗口最底层铺一张图，侧栏、标签栏、状态栏和终端区域按各自的不透明度透出。透图量由三层相乘决定：终端透明度、pane 卡片不透明度、画布遮罩（垫在所有 pane 下面压暗工作区，间隙里最明显）。
- **外观面板**：命令面板「外观设置」集中调主题、背景、终端参数、布局尺寸（需要导入本仓库的 `mods/appearance`；不导入也能用背景，只是改参数要手改 JSON）。
- **pane 行为**：标题显示终端标题（Claude Code 的会话名；0.1.21 上游 `pane` 改成了程序名优先，本配置刻意保留标题优先），并在分栏/关闭 pane 时自动把所有 pane 调成等宽。
- **焦点跟随鼠标**：鼠标停在哪个 pane 默认 100ms（面板可调 30–400ms），键盘焦点就切到哪个，焦点边框跟着走；未选中的 pane 盖一层 `veil` 灰色蒙层，指针离开终端则两者一起隐藏，关掉开关时同样整体撤下。在外观面板「交互」里开关与调参（`focusFollows` / `focusFollowsDelayMs`，默认开、100ms），调蒙层或颜色时面板打开期间实时预览。

## 1. 文件内容与放置位置

| 仓库内文件 | 放到 | 说明 |
| --- | --- | --- |
| `themes/vercel-soft.json` | `themes/vercel-soft.json` | 主题；布局按名字引用，文件名必须一致 |
| `layouts/main-equalize-style-only.json` | `layouts/<你的布局名>.json` | 纯样式布局；导入后用 `layout.switch` 切换 |
| 背景图（自己提供） | `backgrounds/<你的图片文件名>` | 布局里 `background.image` 引用的图；换成自己的图并同步改路径（不想要背景见第 3 节说明） |
| `settings-fragment.json` | `settings.json` | 合并到现有文件，不要整份覆盖 |
| `mods/pane-equalize/` | `mods/pane-equalize/` | 可选的 pane header mod；不需要自动均分可跳过（见第 7 节） |
| `mods/appearance/` | `mods/appearance/` | 可选的外观设置面板；不导入时改背景参数要手改布局 JSON |
| `keys-fragment.json` | `keys.json` 的 `terminal` 段 | `ctrl-c`：有选区复制、无选区中断 |

`gpui-kit.d.ts`、`jsconfig.json` 由 Herdr 启动时给每个 mod 自动生成，不需要放置。

## 2. 主题 `themes/vercel-soft.json`

Vercel 风格深色皮肤。关键颜色：背景 `#111111`、前景 `#ededed`、选区 `#333333`、光标 `#ededed`、强调色 `#0070f3`；ANSI 16 色为 Vercel 配色（红 `#ff5f56`、绿 `#50e3c2`、黄 `#f5a623`、蓝 `#3291ff`、品红 `#ff0080`、青 `#00dfd8` 等）。完整 JSON 在本仓库 `themes/vercel-soft.json`。

> 本仓库只包含 `vercel-soft`；由 `dsh-opencode-palette` 转换出的 37 套主题未随仓库分发。

## 3. 布局 `layouts/main-equalize-style-only.json`

> 这是从 Herdr `0.1.18` 自带 `main` 布局克隆后定制的外观（`cloned_from` 记录的就是 0.1.18；`0.1.21` 的 `main` 已换成 `sheet-*` 结构，两者不通用）。根节点的 `theme` 字段是导出文件加上的，用于让布局自带主题（本机原文件通过主题选择器记录在 `layouts/.state/`，不外带）；`theme` 的 light 半边指向内置 `paper`，dark 半边是 `vercel-soft`。
>
> **背景图**：根 `background.image` 指向 `backgrounds/` 下的图片（路径相对 appHome）。换成自己的图时把图片放进 `backgrounds/` 并改这里；不要背景时，把根 `background` 改回 `"canvas"`，删掉根 `colors` 里 `chrome/surface/popover/raised` 的 8 位 alpha（或整段 `colors` 删掉），再把 `pane.background` 改回 `"background"`。
>
> **弹窗/菜单不跟随透图**：根 `colors` 里只有 `chrome`（侧栏、顶底栏）写 8 位 alpha 跟随透明度；`surface`、`popover`、`raised` 保持不透明（6 位 `#rrggbb`），否则 Settings、外观面板、菜单会看不清。外观面板的「透明度」滑块也只改 `chrome`，其余三个键固定写不透明。
>
> 三个透图参数：
> - `terminal_opacity`（0..1）：终端文字背后的主题底色透出多少（本文件 `0.65`）。
> - `pane.background` 的 8 位 hex alpha：pane 卡片的不透明度（本文件 `#1111111a` ≈ 10%，0% 时终端区全透图）。
> - `work-body` 的 `background` 8 位 hex alpha：画布遮罩，垫在所有 pane 下面压暗整个工作区；间隙没有卡片层，变化最明显，也会透过半透明卡片削弱终端区的图（本文件 `#000000a6` = 65%）。
>
> `veil` 和 `focus.color` 写的是**期望观感**（本文件 `0.48` / `#a8dcff`）；运行中 `pane-equalize` 会按指针位置改写它们（指针不在终端上时 `veil=0`、`focus.color` 用普通边框色），期望值存在 `shared.json` 的 `focusLook`，首次运行从布局当前值采纳。
>
> 如果使用代码编辑器侧栏，直接用本仓库 `layouts/main-equalize.json`（已包含 `panel` 侧栏列和 `tabs-plus`），不要同时用这份纯样式版覆盖。

## 4. `settings.json` 片段

本仓库 `fragments/settings-fragment.json` 包含外观相关字段（`zoom`、`font_size`、`font_ligatures`、`terminal_line_height`、`terminal_cell_width`、`terminal_scroll_speed`、`minimum_contrast`、`appearance`）。合并到自己的 `settings.json`，不要整份覆盖已有的 `sounds`、`core`、`worktrees` 等。

字体族未显式设置：终端用 Herdr 自带 JetBrains Mono、界面用 Geist（字号 14 显式写在 `font_size`）。`copy_on_select` 建议必须保持 `false`：开启后选中即写系统剪贴板，拖选或调整选区会反复覆盖剪贴板，影响其他程序粘贴、剪贴板管理器和跨机剪贴板，容易带出连带问题；它不属于外观，但纳入本配置的安全建议。

## 5. `mods/pane-equalize/`

> 基于 Herdr `0.1.18` 自带 `mods/pane/main.js`（`mod.json` 的 `cloned_from` 记录 0.1.18）再加三处：① 500ms 检查当前 tab 的 pane 集合，变化时对所有 pane 执行 `layout.resize {weight: 1}`；② 标题优先用终端标题（Claude Code 会话名）；③ 焦点跟随鼠标——指针停在 pane 的终端区域即聚焦，停留时长 `shared("focusFollowsDelayMs")`（缺省 100ms），开关 `shared("focusFollows")`（缺省开）。
> `0.1.21` 的自带 `pane` 把标题优先级改成了「程序名先于终端标题」，本克隆刻意保留标题优先，不要照搬上游顺序；升级后若上游再改 header，需要手工对比移植。
> 本仓库 `mods/pane-equalize/` 连同 5 个图标（`split-right.svg`、`split-down.svg`、`zoom.svg`、`unzoom.svg`、`close.svg`）一起提供，直接复制整个文件夹即可。

## 6. `mods/appearance/`（外观设置面板，可选）

> 一个覆盖层面板：左侧锚点导航 + 右侧整页滚动。能改主题（`app.theme`）、背景图与三层透明度、终端字号/行高/字宽/滚动速度/最小对比度/缩放/连字/明暗、pane 间距/圆角/边框/标题栏高度/内边距/侧栏宽度。
> 它直接改 `settings.json` 和**当前显示的布局文件**，所以布局必须是用户自己的（克隆的）；自带只读布局改不了。
> 平台相关：选图后复制文件走 PowerShell（Windows）。macOS/Linux 把 `pick()` 里的 `exec("powershell.exe", …)` 换成 `exec("cp", [src, dest])`。

## 7. 导入步骤

> 先备份现有的 `themes/`、`layouts/`、`settings.json`、`keys.json`。

1. **获取文件**：克隆本仓库。
2. **主题**：复制 `themes/vercel-soft.json` 到 `~/.config/herdr-app/themes/`。
3. **背景图**：找一张图放进 `backgrounds/`（目录不存在就新建），把布局根 `background.image` 改成它的相对路径，如 `backgrounds/my-wallpaper.jpg`。不想要背景就按第 3 节说明把背景相关字段去掉。
4. **布局**：把 `layouts/main-equalize-style-only.json` 复制为 `layouts/main-equalize.json`（或你自己的布局名）。
5. **mod（可选）**：把 `mods/pane-equalize/`、`mods/appearance/` 两个文件夹复制到 `~/.config/herdr-app/mods/`。
   - 不需要自动均分 / 会话名标题时：跳过 `pane-equalize`，并把布局里 `"mod": "pane-equalize"` 改成 `"mod": "pane"`（Herdr 自带 header）。
6. **设置**：把 `settings-fragment.json` 的字段合并进 `settings.json`。
7. **按键**：把 `keys-fragment.json` 合并进 `keys.json` 的 `terminal` 段（`"ctrl-c": "terminal.copy"`）。
   （`terminal.copy` 自带「无选区就把按键交回程序」的语义；复制会清掉选区，所以连按两次 Ctrl+C 等于「复制一次 + 中断」。`copy_on_select: false` 时选中本身不写剪贴板，必须再按 Ctrl+C。粘贴沿用已有的 `"ctrl-shift-v": "terminal.paste"`。）
8. **检查**：
   ```bash
   herdr-app check ~/.config/herdr-app/mods/pane-equalize   # 仅在导入了该 mod 时
   herdr-app check ~/.config/herdr-app/mods/appearance       # 仅在导入了该 mod 时
   herdr-app status
   ```
   `check` 应输出 `check passed`；`status` 的 `errors` 应为 `[]`。
9. **切换布局**：
   ```bash
   herdr-app do layout.switch --name main-equalize
   ```

## 8. 验证

- 界面变成深灰 `#111111` 背景、卡片式 pane、圆角 12。
- 有背景图时：侧栏、标签栏、状态栏和终端区域都能看到图；卡片之间有一条更暗的间隙（画布遮罩）。
- 打开「外观设置」→ 背景，三个滑块各动一格：
  - 「卡片不透明度」降低 → 终端区域明显看到图（0% 时终端区基本是纯图）；
  - 「画布遮罩」压低整个工作区的底图亮度：卡片间隙变化最明显，终端区也会跟着略暗（被卡片和终端背景削弱）；
  - 「透明度」改变终端文字背后的主题底色。
- 弹窗保持不透明：打开内置 Settings 或「外观设置」面板，把「透明度」调到最透，侧栏/顶底栏透出背景，但 Settings、外观面板、菜单、toast 仍是实色可读（`surface`/`popover`/`raised` 不跟随）。
- 打开多个 pane 后点分栏：约 1 秒内所有 pane 等宽；关闭一个 pane 后剩余 pane 重新均分。
- 多个 Claude Code pane 的标题显示各自会话名（而不是都叫 "Claude Code"）。
- 焦点跟随鼠标：鼠标移到另一个 pane 上停默认 100ms，焦点边框跟着过去；外观面板「交互」里可开关，并调停留时长、未选中蒙层、选中边框宽度与颜色；调蒙层和颜色时背景里的 pane 实时变化；关掉开关后蒙层和边框立即撤下。
- `herdr-app status` 的 `errors` 为空。

## 9. 说明与限制

- **主题粒度**：Herdr 的终端是 Ghostty 渲染，正文颜色由终端里的程序输出的 ANSI 颜色决定；主题只能控制 `background/foreground/cursor/selection/ansi[16]` 和 UI 色。所以本配置能做到“整体换肤”，不能像 Web 应用那样按 Markdown 语法（标题/粗体/链接）分别上色。
- **主题文件格式**：颜色必须是 6 位 `#rrggbb`，不支持 8 位 alpha。
- **Herdr 升级**：`main-equalize`、`pane-equalize` 和 `appearance` 是克隆/自建文件，升级不会覆盖；上游若改动自带 `main` 布局或 `pane` mod，本配置不会自动跟随，需要手工对比。`0.1.21` 的具体变化：自带 `main` 改用 `sheet-side` / `sheet-tabs` / `sheet-pane`（左右 8px 留白、底部 `work-bottom`），`pane` 的标题优先级改为程序名优先，pane 帧新增 `corners`、`focus_lone`、`header.program_background`。
- **自动均分的行为**：只在当前 tab 的 pane 增减时触发；手动拖动边框或交换 pane 不会被覆盖；mod 首次加载只记录现状，不会打乱已有布局。
- **会话名标题**：标题来自终端程序（Claude Code 会设为会话摘要）；程序还没生成摘要时可能短暂显示程序名或空。
- **背景图只在布局加载时读入**：换图后要切到别的布局再切回才生效（外观面板会自动做一次往返）；只调三个透明度滑块是热更新的，不需要重载。
- **透图层级**：终端区透图 ≈ (1 − 卡片不透明度) × (1 − 遮罩) × `terminal_opacity`；卡片间隙透图 ≈ (1 − 遮罩)。三层是相乘关系，不是相加。
- **弹窗与透图解耦**：`chrome` 跟随「透明度」滑块；`surface`/`popover`/`raised` 恒为不透明——Settings、外观面板、菜单、toast 不会因调背景透明度而变透明。
- **为什么用「卡片半透明」而不是「遮罩挖洞」**：遮罩是节点的一个背景色，节点没有裁剪能力，遮罩必然铺满整个 `work-body`，无法只作用于间隙。想「间隙暗、终端亮」，只能压低遮罩，再用卡片不透明度去调终端区。
- **pane 卡片外观全窗口一份**：tab 块只有一个 `pane` 配置，不能给单个 pane 单独设透明度。
- **主题与背景的联动**：切主题后布局 `colors` 里的 alpha 会暂时保留旧主题的色相，需要再动一次背景参数（外观面板会在切主题 800ms 后自动重新推导）。
- **焦点跟随鼠标**：指针停在 pane 的终端区域（标题栏以下、卡片底边以上）即切换键盘焦点；侧栏、标签栏、卡片间隙、状态栏、弹窗/菜单/toast 上不切换；只认当前显示工作区的活动 tab。停留时长 `focusFollowsDelayMs`（缺省 100ms，面板可调 30–400ms），开关 `focusFollows`（缺省开）。局限：窗口高度只有 Windows 能自动获取，其他平台最底一排没有底边限制；`herdr-app` 不在 PATH 时按无弹窗处理；布局的 pane header 必须指向 `pane-equalize`。
- **移出终端即取消选中**：指针不在任何终端上时，当前布局的 `pane.veil` 置 0、`pane.focus.color` 换成普通边框色，看起来像没有选中任何窗口；回到终端上恢复；关闭「焦点跟随鼠标」时同样恒为「未选中」外观。期望值存在 `shared.json` 的 `focusLook`，外观面板的「未选中蒙层 / 选中边框颜色」只改它、由 `pane-equalize` 写入布局；面板打开期间实时预览。离开终端后有 200ms 宽限，跨 pane 经过间隙不触发布局重写。
- **聚焦高亮的写法**：未聚焦 pane 用 `pane.veil` 蒙一层主题底色；聚焦 pane 用 `pane.focus` 换蓝白边框（`1px #a8dcff`）。**`border` 与 `focus` 宽度必须相同**——边框参与布局，宽度变化会让终端收缩、切焦点时抖动；要更粗就两者一起加宽（会永久占内边距）。`border.color` 不要用全透明，否则卡片圆角看不出来；pane 卡片的外框圆角不裁剪 header，所以 header 按 `radius − border.width` 给自己的外侧两角上圆角，否则四角会露出小方块。Herdr 的 pane 帧没有浮层/渐变/模糊，做不到「不占布局、浮在终端上向内发光」。
- **0.1.21 的 `pane.corners`**：`{ "radii": [tl, tr, br, bl], "outside": "<桌面色>" }` 能做真正的圆角裁剪，边框、聚焦线、veil 和 `program_background` 都会跟随曲线；代价是要求 tab 块为不透明纯色底、pane 帧不能同时有 `radius`。本配置的卡片是半透明叠在背景图上，因此继续用 `radius` + header 转角。`focus_lone: false` 可让「只有一个 pane / 已 zoom」的 tab 不画聚焦线。
- 本文件对应 Herdr App 0.1.21 的布局字段（`pane.header`、`pane.gap/radius`、`corners` 等，布局克隆自 0.1.18）；更老或更新版本若有字段变化，以 `herdr-app status` 的 `errors` 和官方 `AGENTS.md` 为准。
