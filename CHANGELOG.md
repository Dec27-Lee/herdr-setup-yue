# 变更记录

> 本文件只在准备提交、发布到 GitHub 前更新，不随日常开发逐条追加。
> 格式：`## vX.Y.Z — YYYY-MM-DD`，条目用中文，版本按从新到旧排列。

## v0.1.17 — 2026-12-23

- `code-editor`：页签与文件树联动（参考 VS Code 的 autoReveal）。活动文件变化后在树里展开父目录、滚动到该行并短暂高亮：点击/切换页签（含跨分栏点到另一分栏的当前页签）、`Ctrl+Tab` 循环、关闭页签后新的活动页签（活动文件未变则不动）、快速打开、终端 Ctrl+点击跳转、系统对话框打开工作区内文件都会触发。
- `code-editor`：从文件树自己打开的（树行点击、树菜单「打开预览」/「在侧边打开」）不重复定位——行本来就在眼前，只看得到高亮闪一下；与 VS Code 一致，只在活动文件被别处改变时定位。
- `code-editor`：侧栏收起期间不展开（树不可见）；重新展开时补一次定位到当前文件（`syncPanel` 只记标记、由 400ms 定时器消费——render 也会调用 syncPanel 且没有 cx，直接在那里补会被抢先消费、定时器永远看不到跳变）。切换工作区不补，保留各工作区自己的树滚动位置；工作区外的绝对路径页签跳过。
- `code-editor`：快速连续切页签时 `revealSeq` 只让最后一次定位生效，较慢的目录读取回来不会把高亮/滚动拉回旧文件；未列出的父目录经 `io.listDir` 现列（home 外走 PowerShell，深路径会慢一拍）。
- 文档：README、`mods/code-editor/README.md`、`RECIPE.md`、`docs/install-guide.md` 更新「在树中定位」为自动定位说明，RECIPE 记录触发点、跳过规则与 syncPanel/render 的消费顺序坑。

## v0.1.16 — 2026-12-22

- `code-editor`：新增抽屉（浮动侧栏）形态。标题栏「弹出」图标把常驻侧栏换成浮在终端上的窗口（`layout.hide panel` + `openOverlay` 的 window 副本，不切布局），终端恢复全宽；窗口右上角「停靠回侧栏」放回常驻。抽屉期间常驻实例休眠（停 watch、跳过轮询与持久化），文件树、保存与状态由窗口副本接管，关闭后自动恢复页签、草稿与工作区。
- `code-editor`：抽屉窗口可调大小（四边 + 四角 8 个手柄）。拖动时窗口立刻换成 `frame: none` 的上限尺寸透明外壳，壳里按目标尺寸 1:1 画窗口卡片并跟手伸缩，和桌面窗口拖边缘一致；松手重开成最终尺寸。窗口没有 resize API，尺寸变化只能同 key 关掉重开，位置由 key 保持、开壳时用 `at` 不跳位。
- `code-editor`：抽屉的位置、大小与「是否悬浮」都按工作区（space）各自记忆。窗口 key 带 space（Herdr 按 key 记位置）；尺寸存 `drawerSize.bySpace`（旧版全局值迁移给首次打开的工作区，不再当所有工作区默认）；`drawerSpaces` 记录悬浮形态——切到别的工作区时悬浮窗自动关闭并按该工作区自己的侧栏记忆显示，切回自动恢复，重启 Herdr 也恢复；窗口副本固定服务打开时的工作区，切 space 时窗口内容不再跟着换。
- `code-editor`：悬浮窗口标题栏保留与常驻一致的三个操作，从左到右：停靠回侧栏、全屏、收起侧栏。三个动作统一走「记下动作 → 关闭窗口 → `close()` 钩子恢复布局」；全屏的展开宽度写入 `shared`，常驻实例退出全屏时用它还原。
- `code-editor`：调大小/重开前把已读内容写入一次性快照（文本单文件 ≤128K、总量 ≤256K，图片路径与内容戳、图片像素尺寸、根目录列表、展开项与 git 标记），新实例首帧即有内容，预览区不再先空白再加载。
- `code-editor`：单位实测校准——`openOverlay` 的 `at` 与鼠标事件的 `bounds` 同为窗口坐标，`on_size_change` 报的是布局 px 的 1.2 倍；跨单位换算用「实测宽 / 请求宽」现场校准。浮层内容会被根节点裁剪，比窗口大的预览要等比缩小或把窗口本身放大。
- `code-editor`：新增 `drawer.svg`（弹出）与 `dock.svg`（停靠）图标。
- 文档：README、`mods/code-editor/README.md`、`RECIPE.md`、`docs/install-guide.md` 补充抽屉的使用方式、工作区记忆、拖动跟手、`openOverlay` 尺寸与坐标单位、验证陷阱。

## v0.1.15 — 2026-12-21

- `code-editor`：图片预览。png / jpg / jpeg / gif / webp / bmp / svg 新打开时默认预览，标题栏与页签/文件树右键菜单都可切「源码 / 预览」；SVG 源码是可编辑 XML，切预览使用当前内容（含草稿），位图不进文本编辑器、只显示二进制说明。图片先写入 appHome 的内容寻址缓存再交给 `image()`（它只接受 appHome 相对路径）。
- `code-editor`：点击图片本身弹出大图窗口（点留白不触发）：`±` / 滚轮 / 触控板捏合缩放（上限 800%）、放大后拖动平移、双击在适应与 2× 间切换、右键或「复制」把图片放进剪贴板；预览里右键图片同样可复制。绑定逻辑挂在预览容器上并用图片矩形判定命中（直接挂在 `image()` 元素上的 handler 实测不触发）。
- `code-editor`：修复大图点击后「没报错也没反应」。根因是 Herdr 会取消约 500 ms 未让出执行权的 spawn 任务，且取消后 Promise 永远 pending；base64 解码、内容哈希和 SVG UTF-8 转换改为分块执行 `AsyncContext.sleep(0)`（间隔 64K），微任务不能让出。
- `code-editor`：大图读取走 Windows PowerShell 快路径，一次完成大小检查、SHA256 与缓存写入，1.49 MB PNG 从约 3.1 s 降到约 0.5 s；其它平台与远端仍回传 base64，失败自动回退。图片像素尺寸随读取结果返回（PNG/GIF/BMP/JPEG/WebP 文件头、SVG 根标签），用于限定点击命中区。
- `code-editor`：链接跳转的相对路径先按终端 cwd 解析，首选不存在时再依次尝试当前工作区根目录与当前 Markdown 文档目录；`io.pathKind` 在 home 外用 hc exec 判断，E:/ 工作区也不会再把相对路径拼错。
- 文档：README、`mods/code-editor/README.md`、`RECIPE.md`、`docs/install-guide.md`、`docs/current-setup.md`、`docs/updating.md`、AGENTS/CLAUDE 同步图片预览、大图交互、任务让出预算与读取路径；`docs/install-guide.md` 补充「主题数量与设置面板」：Herdr 0.1.21 的 Look 页对每个主题调用一次 `layouts()`，`themes/` 顶层超过约 20 个文件会让整页渲染被中断，处理方式与排错项一并记录。
- 测试：新增图片头部/ SVG 尺寸解析、`containRect` / `inRect`、分块解码与哈希让出等用例（共 225 项）。

## v0.1.14 — 2026-12-20

- `code-editor`：文件树与打开的文件实时刷新。修复 Windows 上 `watchFolder` 返回 `\\?\` 长路径（网络共享为 `\\?\UNC\`）导致路径永远匹配不上——之前连「外部修改已打开文件」也不会刷新。事件到达后只重列受影响的已加载目录（根 + 已展开的子目录），内容未变化时（`sameEntries`）不重绘，保存文件不闪树、不丢滚动位置；删除文件夹后自动清理展开缓存；git 标记跟随刷新（至多 3 秒一次）。
- `code-editor`：切换 space 时在根目录重列之外，再核对该工作区已展开的子目录与所有打开的文件；窗口重新聚焦（`window().active` 由 false 变 true）也整体校正一次，离开期间的新增/改动会补上。
- 新增 mod `ce-tree-menu`：文件树右键菜单。文件夹：新建文件 / 新建文件夹 / 在此文件夹中搜索文件 / 在文件资源管理器中显示 / 在集成终端中打开 / 剪切 / 复制 / 粘贴 / 复制路径 / 复制相对路径 / 重命名 / 删除；文件另有「在侧边打开」，Markdown 另有「打开预览 / 返回源码」；在树空白处右键是工作区根菜单（仅新建、搜索、终端、粘贴、复制路径）。新建/重命名为输入框（可输入 `src/a.txt` 子路径），删除有确认框；同名目标拒绝覆盖；重命名同步页签、编辑器路径与草稿/光标等按路径索引的状态；远端 space 隐藏「在资源管理器中显示」。
- `code-editor`：快速打开支持限定目录（树菜单「在此文件夹中搜索文件…」）。
- `code-editor`：删除成功后才关闭该路径的页签（失败时保留页签与草稿）；外部变更检查在读盘期间切了工作区时丢弃过期结果，避免写错空间。
- `code-editor`：新增 `io.js` 的新建文件/文件夹、重命名、删除、复制/移动接口（本机走 `writeTextFile`/`fs`，Windows 经 PowerShell，POSIX 用 `sh`）；「在集成终端中打开」走 herdr 的 `run("tab.new", { folder })`（app 命令不是 `hc` 子命令）。
- 脚本与文档：`manifest.json`、`sync.mjs`、`install/verify` 脚本、AGENTS/CLAUDE、README、`docs/install-guide.md`、`docs/updating.md`、`docs/current-setup.md` 加入 `ce-tree-menu`；修复 `sync-agents.mjs` 在 CRLF 正文边界上的解析。
- 测试：纯函数新增 `parentRel`、`sameEntries`、`watchPathPosix`、`dirsToRefresh`、`cleanChildPath` 及用例（共 162 项）。


## v0.1.13 — 2026-12-18

- `code-editor`：编辑器正文的 `Ctrl+F` / `Ctrl+H` / `Ctrl+P` 改由纯 `Input` 上下文的键绑定接住——0.1.21 实测 `EditorState` 的键盘上下文链只有 `Input`，不继承外层 `key_context("CodeEditor")`，之前这些键被编辑器内置的 Emacs 键吞掉；焦点在文件树时 `Ctrl+F` 仍是文件搜索。
- `code-editor`：快速打开结果里命中的字符用强调色加粗；选中文件后文件树自动展开上级文件夹、滚动并短暂高亮（VS Code 的 auto reveal）。
- `code-editor`：查找框下方新增匹配列表：`行号:列` + 关键词片段（强调色加粗），只取当前匹配前后各 30 条并随 Enter/点击跟随（ScrollHandle）；点击任一行跳到该处。
- `code-editor`：跳转匹配时先把焦点临时交给编辑器触发滚动、下一拍再还给查找框（查找框有焦点时编辑器不会滚动；源码正文的选区在失焦后也不可见，这是 Herdr 的限制）。
- `code-editor`：Markdown 源码模式下按 `Ctrl+F` 自动切到「预览」：每处匹配铺琥珀色底、当前匹配强调色底（`TextView.highlight_range`），关闭查找后自动切回源码；普通代码文件没有范围高亮 API，用匹配列表 + 滚动定位。
- `code-editor`：快速打开用上下键移动时列表跟随当前项滚动；点击文件树会把键盘焦点拿进侧栏，点击已打开的当前文件也补一次编辑器聚焦。
- `win-toast`：Herdr 窗口在前台（`window().active`）时不再发 Windows 系统通知，只保留应用内 toast。
- 文档：README / RECIPE / AGENTS / CLAUDE / `docs/current-setup.md` 同步上述行为与限制。
- 测试：纯函数新增 `fuzzyPositions`、`matchRows`、`rowAtOffset` 及对应用例。

## v0.1.12 — 2026-12-18

- `code-editor`：编辑器侧栏按 space 记住三种状态——收起 / 展开 / 全屏，切换 space 时恢复各自的记忆，不再把全屏带到别的 space；旧版布尔记忆（开 / 关）自动迁移。
- `code-editor`：修复全屏编辑时切到「侧栏收起」的 space 后工作区整片空白——终端区（`main`）与侧栏（`panel`）同时隐藏。现在收起侧栏、切 space、全屏中点「文件」按钮都会先还原终端区；侧栏与终端区同时隐藏时也会自动恢复。
- `code-editor`：切换 space 时不再等 400ms 定时器：render 发现 space 变化后置位，由 60ms 快拍立即切换工作区，树与终端同时切过去，不再先停在旧 space 的内容上。
- `code-editor`：文件树的滚动位置随 workspace 快照保存，切回某个 space 时回到原来的位置；之前每次切 space 都强制回到顶部。新增 `rowAtOffset()` 纯函数与测试。
- `code-editor`：移除依赖 `tab.terminals` 的 `stableCwd`（0.1.21 的 `TabInfo` 无此字段，始终为 null），改用 `focused().space` 判断焦点是否还停在旧 space，避免先按旧目录重置一次。
- 测试：`panelStep` 覆盖三态恢复、旧布尔迁移、pending 落地；`rowAtOffset` 覆盖偏移换算与边界。

## v0.1.11 — 2026-12-17

- `install.ps1` / `verify.ps1`：修复 `herdr-app check` 通过却被判为失败。`herdr-app.exe` 是 GUI 子系统程序，裸调用时 PowerShell 不等待进程结束、`$LASTEXITCODE` 为 `$null`，`$null -ne 0` 恒成立；改用 `cmd /c` 包装（输出合并、同步等待、退出码可靠），并以输出里的 `check passed` 兜底。同时避免 `$ErrorActionPreference = 'Stop'` 下 check 的 stderr 报错变成提前终止的 `NativeCommandError`。
- `install.ps1` / `verify.ps1`：脚本注释改为 ASCII。文件是 UTF-8 无 BOM，Windows PowerShell 5.1 按 ANSI 解码，中文注释会打乱后续行（实测把下一行吞进注释，变量未赋值），注释里已写明原因。

## v0.1.10 — 2026-12-17

- `win-toast`：agent 状态通知文案中文化。标题「工作区 · 标签」（space 名 + tab 名），正文「状态 · 终端标题」（「需要你处理」/「已完成」+ agent 报告的终端标题）；状态从 Herdr 通知标题判断（`needs you` → 需要你处理，`finished` → 已完成），不依赖实时 `agent.status`；详情依次从 `agents()`、`panes()`/`spaces()`、原文 body 的 `space / tab` 解析。应用错误等其他通知保持 Herdr 原文。
- `win-toast`：转发到 Windows 的 agent 状态由 `shared("win-toast.kinds")` 控制，默认 `["blocked", "done"]`，可改成 `["blocked"]` 只收需要你处理的。
- `win-toast`：应用内卡片的登录提示与复制按钮改中文。
- 文档：补充 `copy_on_select` 只管 Herdr 自己的选区，Claude Code 全屏 TUI 的选中复制需在 `~/.claude.json` 写 `"copyOnSelect": false`（或 `/config` 里关）；README、`docs/install-guide.md`、`docs/current-setup.md` 同步。
- 文档：AGENTS/CLAUDE 文件地图补充 `docs/install-guide.md`、`docs/theme-style.md`；关键约束精简并指向各 mod 的 `RECIPE.md` 与文档细节。

## v0.1.9 — 2026-12-17

- `code-editor`：支持远端 space 浏览文件。列目录与 git 标记经 `hc exec --on <machine>` 在远程执行（PowerShell 优先、POSIX `sh` 回退，按机器缓存探测结果），读文件走 Herdr 的 `readTextFile(path, { on })` 远程通道；文件树、打开文件、快速打开、页签「在文件树中定位」、切换 space 恢复页签都可用。
- `code-editor`：支持远端保存。Herdr 的 `writeTextFile` 只支持本机，保存改为分块写入远程临时文件再原子替换：UTF-8 文本 base64 分块（每块 12 KB，避开 Windows 命令行长度上限）经 `hc exec` 执行 PowerShell（POSIX 用 `printf | base64 -d` 追加），完成后 `Move-Item` / `mv -f` 替换；冲突检测照旧（写前比对远程当前内容），失败清理临时文件。远程保存上限 128 KB；远程目录不自动 watch，用工具栏「刷新」手动更新。
- `code-editor`：远端文件编辑器不再只读，标题栏显示「远端」标记；`Ctrl+S`/保存按钮走远程保存。
- 文档：README、RECIPE、安装指南、AGENTS/CLAUDE 更新远端空间说明。

## v0.1.8 — 2026-12-17

- `tabs-plus`：切换侧栏的按钮从 `+` 左侧移到 `+` 右侧，文案「文件树」改为「文件」。
- `tabs-plus`：布局挂载 `code-editor` 时隐藏 Herdr 自带的 Files / Changes 两个面板按钮（它们依赖 `panel-body` stack，被 code-editor 占用后点击只会报错），并跳过自带的 `syncPanel`，面板显隐和按 space 记忆全部交给 code-editor；没有 code-editor 时两个按钮照常显示。
- `code-editor`：作为 panel（`bare: true`）时卡片外观直接复用布局里终端 tab 的 `content.pane`——背景、边框、圆角都跟随终端卡片，并按该圆角裁剪内部页签条和状态栏；样式只在布局一处（`content.pane` / `terminal_opacity`）维护。
- `code-editor`：背景按终端的叠层结构还原（`pane.background` + 两层主题背景 @ `terminal_opacity`），实测与终端卡片一样透出约 9% 的背景图；内部编辑器不再画自己的不透明底色。
- 文档：README / RECIPE / AGENTS / CLAUDE / 安装指南 / 更新指南同步按钮位置、名称与侧栏外观机制。

## v0.1.7 — 2026-12-16

- `code-editor`：多文件分栏（VS Code 风格）。右键页签「向右拆分」，或拖拽页签到某分栏编辑区左/右半侧拆分；拖到页签条则移动/重排。拖拽中显示跟随指针的页签预览、半区高亮和插入竖线落点；分栏等宽、空分栏自动移除、随会话保存。
- `code-editor`：文件标题栏固定显示路径，未保存时出现「保存」按钮；编辑器标题栏新增全屏/还原图标（全屏 = 隐藏终端区、编辑器占满工作区）；`main-equalize` 的编辑器 panel `max` 放宽到 `100000`，避免全屏被夹住。
- `code-editor`：顶部第二行改为「完整工作区路径 + 刷新 / 搜索 / 打开文件」三个图标；刷新在有页签时重载当前文件，无页签时刷新文件树。
- `code-editor`：文件内查找 / 替换改为 VS Code 风格的右上角浮层（`Ctrl+F` / `Ctrl+H`），不再把正文往下推；含匹配计数、区分大小写、上一个/下一个、替换 / 全部替换，查找词取当前单行选区。
- `code-editor`：快速打开（`Ctrl+P`、放大镜图标、文件树区域按 `Ctrl+F`），支持点击弹窗外区域关闭。
- `code-editor`：编辑器内置的 `ctrl-f` / `ctrl-h` 会抢先消费按键，快捷键改用 `cx.bind_keys` + `CodeEditor && Editor/TextInput/Input` 多级 `key_context` 注册 `code-editor-find/replace/quick-open/save/close-tab` action，确保焦点在编辑器里也能命中。
- `code-editor`：语法高亮语义色对齐 VS Code Dark+（关键字/布尔/常量=蓝、字符串=琥珀、数字=绿、函数=黄、类型=青、注释=灰、标点=近白）；`langFor` 补充 mdx/scss/sass/psm1/psd1/zsh/ksh/ini/cfg/conf/env/editorconfig/gitconfig/cpp 等扩展名映射，以及 Makefile、.env 等按文件名识别。
- `code-editor`：页签三态区分（未选中=边框、悬停=边框 + hover 底色、选中=raised 底色 + 亮字），拖拽中的页签半透明。
- `ce-tab-menu`：页签右键菜单新增「向右拆分」；非 active 分栏的页签也带上所属分栏，修复非 active 分栏右键菜单动作错位。
- 文档：README / RECIPE / 安装指南更新上述交互；`docs/current-setup.md` 记录 panel `max` 取值。

## v0.1.6 — 2026-12-16

- 修正 v0.1.5 的 `alt-v` 绑定：Herdr 不接管该组合键，远程终端仍无图片；撤回 `terminal.alt-v`，保留 `terminal.ctrl-v: terminal.paste_image`。
- 方案：在 Claude Code 的 `~/.claude/keybindings.json` 把 `chat:imagePaste` 重绑到 `ctrl+v`（Windows 默认是 `Alt+V`），实测本机 `Ctrl+V` 可粘贴图片；文本仍由 Herdr 粘贴，远程图片仍由 Herdr 复制文件并粘路径。
- 文档：§6.5.7 重写为「用 Ctrl+V 统一粘贴文本与图片（本机 + 远程）」，补充三场景行为、两处配置、平台差异（macOS/Linux 默认 Ctrl+V、WSL 双支持、Windows 必须改键）、路径识别条件与注意事项。
- 文档：§3.6 远程操作章节新增「远程终端粘贴图片」前置说明与排查入口。
- 排错表新增两行：远程 `Alt+V` 提示没有图片、本机 `Ctrl+V` 粘图片没反应。
- `docs/current-setup.md`：更新按键表，并登记 `keybindings.json` 的本机配置（不属于仓库分发内容）。

## v0.1.5 — 2026-12-16

- 文档：新增 §6.5.7「跨机粘贴图片」——远程终端用 `Ctrl+V` 或 `Alt+V` 走 `terminal.paste_image`，Herdr 把发起端图片复制到目标机并粘贴路径；程序自身的快捷键读被控端剪贴板，拿不到发起端截图。排错表补一行。
- keys：`terminal.alt-v` 绑定 `terminal.paste_image`（与 `Ctrl+V` 一致）；`fragments/keys-fragment.json` 补充 `ctrl-v` / `alt-v`，`npm run sync` 的 keys 片段提取同步扩展。
- `docs/current-setup.md` 的按键表补充这两项。

## v0.1.4 — 2026-12-16

- `code-editor`：侧栏显隐按 space 记忆。切换 space 时恢复该 space 上次的开关状态；首次进入某 space 保持当前状态并记下，之后各 space 的开关互不影响。记忆写入 `shared("code-editor.panels")`（localStorage 镜像），重启保留。
- `code-editor`：新增 `panelStep()` 纯函数与对应测试，覆盖首次进入、切换恢复、手动开关记录与布局落地窗口。

## v0.1.3 — 2026-12-16

- 文档：强调 `copy_on_select` 建议必须保持 `false`（关闭选中复制），避免拖选反复覆盖系统剪贴板、带出粘贴和剪贴板管理相关的连带问题；同步更新安装指南、主题样式说明、当前配置、README 与 AGENTS/CLAUDE。

## v0.1.2 — 2026-12-16

- 文档：README 全面中文化，补充主要特性、更新流程与版本规范入口。

## v0.1.1 — 2026-12-16

- 同步 `mods/code-editor`：列目录时处理符号链接目录；移除 `main.js` 里的临时诊断代码。
- 新增 `docs/updating.md`：现场 → 仓库的更新流程、衍生 mod 迁移、Herdr 升级检查清单。
- 新增 `scripts/sync.mjs`（`npm run sync`）：把现场 6 个 mod、`main-equalize` 布局、`vercel-soft` 主题和 settings/keys 片段回同步到仓库；自动脱敏，不复制运行时状态。
- 新增 `scripts/sync-agents.mjs`（`npm run sync-agents` / `npm run check-agents`）：保持 `AGENTS.md` 与 `CLAUDE.md` 正文一致，CI 会校验。
- 新增 `docs/current-setup.md`：记录本机当前实际取值（焦点跟随关闭、延迟 30ms、侧栏/panel 点击尺寸、受管 settings/keys）。
- 文档：移除仓库内“打包版 zip”的表述，明确以源码 + 安装脚本为准。

## v0.1.0 — 2026-12-16

- 首次发布 Yue 的 Herdr 配置与 mod 参考仓库。
- 布局：`main-equalize`（完整版）与 `main-equalize-style-only`（纯样式版）。
- Mod：`appearance`、`code-editor`、`ce-tab-menu`、`pane-equalize`、`tabs-plus`、`win-toast`，每个带 `RECIPE.md`。
- 主题：`vercel-soft`。
- `settings.json` / `keys.json` 合并片段，以及 PowerShell / bash 的安装与验证脚本。
- 文档：完整安装与使用指南（手机/电脑 SSH、Tailscale、Herdr 安装、排错）、主题与样式说明。
- Apache-2.0 许可证与衍生 mod 归属说明（`NOTICE`）。
- 验证环境：Herdr App 0.1.21 / herdr-core 0.1.23，Windows 11。
