# Code editor sidebar（code-editor）

完整的安装、使用和限制见同目录 [README.md](README.md)。

**一句话**：右侧常驻「文件树 + 多页签编辑器 + Markdown / 图片预览」侧栏；终端里 `Ctrl+点击 path:line` 直达对应行；页签右键菜单由 `ce-tab-menu` 提供、文件树右键菜单由 `ce-tree-menu` 提供；布局用 `panel` 列直接放 block（`bare: true`，不要用 `stack`）。编辑器顶部两行：第一行「文件」+ 全屏/收起图标；第二行完整工作区路径 + 刷新/搜索/打开文件三个图标。编辑器标题栏的全屏 = `layout.hide main` + `layout.resize panel weight 1`（布局 `panel.max` 要足够大），收起 / 展开 / 全屏三种状态都按 space 记忆，切回各自的 space 还原各自状态；文件标题栏对每个文件显示路径，未保存时出现保存按钮，Markdown 和图片另有「源码 / 预览」。支持多文件分栏：右键页签「向右拆分」，或拖拽页签——拖到编辑区左/右半侧 = 拆到该侧（VS Code 风格的半区高亮），拖到页签条 = 移动/重排（插入竖线），拖动中显示跟指针的页签预览；每个分栏是独立 `{ tabs, active, editor(EditorState) }`，空分栏自动移除。焦点在文件区时 `Ctrl+F` 打开文件内查找浮层（编辑器右上角，VS Code 风格，`Ctrl+H` 展开替换，`Enter`/`Shift+Enter` 上下一个，`Esc` 关闭），焦点在文件树时 `Ctrl+F` 触发快速打开（点击弹窗外区域也会关闭弹窗）；编辑器语法配色覆盖 gpui-base 全部语义键（取自主题亮色 ANSI 调色板）。

**依赖**：`mods/ce-tab-menu`（页签右键菜单）与 `mods/ce-tree-menu`（文件树右键菜单），都必需；建议配合 `mods/tabs-plus`（「文件」按钮）和 `layouts/main-equalize.json`。远端 space 通过 `hc exec --on <machine>` 列目录、算 git 标记和分块写盘，读文件用 `readTextFile(path, { on })`；远程保存上限 128 KB、不自动 watch。

**图片预览**：png / jpg / jpeg / gif / webp / bmp / svg 新打开时默认为预览，标题栏与两类右键菜单都可切「源码 / 预览」。`image()` 只接受 appHome 相对路径（实测工作区绝对路径不显示），所以 `io.js` 把图片字节写入 `data/code-editor-images/<内容戳>.<扩展名>` 后再渲染；位图返回内容戳供 `checkExternal` 比较，SVG 则保留 XML 正文，切预览时用当前编辑器文本（含草稿）刷新缓存。位图不进文本编辑器、禁止保存，源码页只显示二进制说明。单张图片上限 4 MiB；缓存是运行时数据，不同步进仓库。SVG 相对外链资源以缓存目录为基准，可能无法显示。**任务预算约束**：Herdr 实测会取消约 500 ms 未让出的 spawn 任务，且取消后 Promise 永远 pending（不是 reject）；base64 解码、内容哈希和 SVG UTF-8 转换必须按块通过 init 保存的 AsyncContext 执行一次 `sleep(0)`（当前 64K 单位，约 85 ms/块；16K 时 1.5 MB 图片光让出就要多花一秒多）。微任务 `Promise.resolve()` 不能重置该预算。已用 794 KB / 1.49 MB 图片验证完整打开链路与缓存字节一致性。

**查看大图**：点**图片本身**用 `openOverlay({ mod: "code-editor", kind: "dialog", width: 0.85, height: 0.8, props: { viewer: "image", image, rel } })` 再开一个本 mod 实例；该实例的 `init` 见到 `props().viewer === "image"` 就立即返回，只渲染 `renderImageViewer`，不初始化树、watch、轮询和持久化，避免与侧栏实例争用。Esc 与点外部由 Herdr 的 dialog 关闭，✕ 用 `closeOverlay(props().overlay)`。

预览右键：`on_mouse_down("right")` 与左键共用同一 `inRect` 判定，命中后 `stop_propagation`（否则会冒泡到文件树/上层右键菜单）再调 `io.copyImage`，结果走 `notify` toast。大图窗口的右键走同一套复制逻辑。

点击命中区：`on_mouse_down` 必须挂在预览容器上——直接挂在 `image()`（NativeElement）上的 handler 实测不触发，表现为“点了没反应”；挂在 `flex_1` 容器上又不加判断则整块留白都会触发。现在的做法是容器 `on_size_change` 记尺寸、`io` 返回图片像素尺寸（快路径 PowerShell 顺手取、base64 路径解析 PNG/GIF/BMP/JPEG/WebP 头、SVG 解析根标签），用 `containRect` 算图片实际绘制矩形，只有 `event.local_position` 落在矩形内才打开；尺寸未知时回退整块区域，保证仍可点。viewer 内缩放是相对「适应」的倍数，靠改图片像素尺寸（`容器尺寸 × zoom`，由 `on_size_change` 记录）实现——GPUI 没有 transform，旋转暂不支持；放大后去掉 max 才能溢出窗口，拖动用 `ml/mt` 偏移。两个实测坑：**`image()` 必须 `.flex_none()`**，否则它作为 flex 子项会被 shrink 回容器宽度，`w/h` 再大都不生效，表现为「百分比在变、图片不变」；`w("150%")` 这种百分比对 `image()` 也不放大，必须用像素值。，滚轮/捏合/双击/± 按钮改 zoom，右键与「复制」走 `io.copyImage`（`powershell -STA` + `Clipboard::SetImage`，非 Windows 返回不支持）。

**读取路径**：Windows 本机、home 外的位图在一次 PowerShell 里完成大小检查、SHA256 与缓存写入，1.49 MB PNG 实测约 0.5 s（此前 base64 回传 + QuickJS 解码/哈希约 3.1 s）；缓存名为「长度 + SHA256 前 16 位」。其它平台和远程空间仍走 base64 回传，失败时自动回退该路径。文本文件在 home 内走 `fs`，home 外每次打开仍有约 0.5 s 的一次进程往返（`readTextFile` 只保证 1 MiB，大小探测不能省）。

**外观**：挂成 panel（`bare: true`）时根节点直接复用布局里终端 tab 的 `content.pane`——边框、圆角跟着终端卡片走；背景同样叠层：pane 的 `background` 打底，主题 `background` 以 `terminal_opacity` 叠两层（终端里主题背景在默认背景和内容层各出现一次，实测透出约 9%），最后按圆角裁剪内部条带（`overflow_hidden`）。样式只在布局一处维护，侧栏自动跟随。

**验证**：`herdr-app check ~/.config/herdr-app/mods/code-editor`；打开侧栏、打开文件、`Ctrl+S` 保存、标题栏全屏/还原、终端链接跳转；再打开一张 PNG 和一张 SVG，确认默认预览及「源码 / 预览」切换；`herdr-app status` 的 `errors` 为 `[]`。

**实时刷新**：`watchFolder(root)` 在后台递归监听工作区（home 盘根目录除外，避免监听整个 home）。Windows 返回的路径带 `\\?\` 长路径前缀（`\\?\UNC\` 表示网络共享），先经 `watchPathPosix` 去掉前缀再比较，否则和 mod 自己拼的 POSIX 路径永远对不上。事件批量到达后，`dirsToRefresh` 把变化路径映射到已加载的目录（根目录或展开的子目录），只重列这些目录；`sameEntries` 相同就不重绘（保存只改内容时不闪树、不丢滚动位置）。已打开文件仍按路径匹配做 `checkExternal`。切 space 时根目录由 `loadRoot` 重列，`refreshRestored` 补展开的子目录和所有打开的文件；窗口重新聚焦（`window().active` 从 false 变 true）也走一次。watch 挂掉时退回 10 秒轮询打开的文件。

**文件树右键菜单**：树行 `on_mouse_down("right")` 由 code-editor 打开 `ce-tree-menu` 的 popup（行会 stop_propagation；树容器的右键是工作区根菜单，只开放新建/搜索/终端/粘贴/复制路径，`rel === ""` 的其它动作在 `pollTreeMenu` 里会被丢掉）（`openOverlay` 默认落在指针处），props 带上绝对/相对路径、是否目录、md/预览、canPaste、canSplit；菜单只直接做复制路径与资源管理器，其余动作（新建/重命名/删除/剪切/复制/粘贴/终端/预览/侧边打开/搜索）把 `{action, path, rel, dir, value, at}` 写进 `shared("code-editor.treeMenu")`，code-editor 的 120ms 轮询执行——与页签菜单同一套桥。新建/重命名把菜单关掉后打开同一 mod 的 `dialog`（输入框，`InputState` + Enter 提交），删除打开 confirm 对话框；两处都用 `frame: "none"` 自己画卡片。IO 在 `io.js`：`createTextFile`（本机 `writeTextFile`，远端 PowerShell）、`createFolder`（`[IO.Directory]::CreateDirectory`，注意 Windows PowerShell 5.1 的 `New-Item` 没有 `-LiteralPath`）、`renamePath` / `deletePath` / `transferPath`（`Move-Item`/`Remove-Item`/`Copy-Item`，POSIX 用 `sh`）。重命名后 `rekeyPath` 同步页签、编辑器 rel、展开项与所有按路径索引的映射（草稿、磁盘文本、光标、冲突、选中行）。「在集成终端中打开」用 herdr 的 `run("tab.new", { folder })`——app 命令走 `run()`，`hc` 只能跑程序。

**链接解析**：绝对路径直接使用；相对路径先按终端 cwd 拼接。首选路径不存在时，`link.js` 在相同 space / 机器下依次尝试 `shared("code-editor.state").root` 和当前 Markdown 页签的所在目录，首个存在的文件优先；都不存在仍保留首选路径以便显示准确错误，目录仍返回上层。`io.pathKind` 在 home 内用 fs/stat，其它盘及远端走 hc exec，因此 E:/ 工作区也能正确区分文件、目录和缺失。纯函数 `resolveLinkPath` 覆盖候选顺序、缺失回退和目录分支。

**快捷键的坑**：`EditorState` 正文在键盘上下文链里只暴露 `Input`，不继承外层 `key_context("CodeEditor")`——`Ctrl+F`/`Ctrl+H` 必须额外用纯 `Input` 上下文绑定，否则被编辑器内置的 Emacs 键吞掉、根元素连 `on_key_down` 都收不到。副作用：Herdr 里其他输入框的 Emacs Ctrl+F/Ctrl+H 让给了本 mod（动作只挂在根元素上，焦点在别处时派发不到、不会误触）。
