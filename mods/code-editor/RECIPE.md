# Code editor sidebar（code-editor）

完整的安装、使用和限制见同目录 [README.md](README.md)。

**一句话**：右侧常驻「文件树 + 多页签编辑器 + Markdown 预览」侧栏；终端里 `Ctrl+点击 path:line` 直达对应行；页签右键菜单由 `ce-tab-menu` 提供；布局用 `panel` 列直接放 block（`bare: true`，不要用 `stack`）。编辑器顶部两行：第一行「文件」+ 全屏/收起图标；第二行完整工作区路径 + 刷新/搜索/打开文件三个图标。编辑器标题栏的全屏 = `layout.hide main` + `layout.resize panel weight 1`（布局 `panel.max` 要足够大），收起 / 展开 / 全屏三种状态都按 space 记忆，切回各自的 space 还原各自状态；文件标题栏对每个文件显示路径，未保存时出现保存按钮，markdown 另有「源码 / 预览」。支持多文件分栏：右键页签「向右拆分」，或拖拽页签——拖到编辑区左/右半侧 = 拆到该侧（VS Code 风格的半区高亮），拖到页签条 = 移动/重排（插入竖线），拖动中显示跟指针的页签预览；每个分栏是独立 `{ tabs, active, editor(EditorState) }`，空分栏自动移除。焦点在文件区时 `Ctrl+F` 打开文件内查找浮层（编辑器右上角，VS Code 风格，`Ctrl+H` 展开替换，`Enter`/`Shift+Enter` 上下一个，`Esc` 关闭），焦点在文件树时 `Ctrl+F` 触发快速打开（点击弹窗外区域也会关闭弹窗）；编辑器语法配色覆盖 gpui-base 全部语义键（取自主题亮色 ANSI 调色板）。

**依赖**：`mods/ce-tab-menu`（页签右键菜单，必需）；建议配合 `mods/tabs-plus`（「文件」按钮）和 `layouts/main-equalize.json`。远端 space 通过 `hc exec --on <machine>` 列目录、算 git 标记和分块写盘，读文件用 `readTextFile(path, { on })`；远程保存上限 128 KB、不自动 watch。

**外观**：挂成 panel（`bare: true`）时根节点直接复用布局里终端 tab 的 `content.pane`——边框、圆角跟着终端卡片走；背景同样叠层：pane 的 `background` 打底，主题 `background` 以 `terminal_opacity` 叠两层（终端里主题背景在默认背景和内容层各出现一次，实测透出约 9%），最后按圆角裁剪内部条带（`overflow_hidden`）。样式只在布局一处维护，侧栏自动跟随。

**验证**：`herdr-app check ~/.config/herdr-app/mods/code-editor`；打开侧栏、打开文件、`Ctrl+S` 保存、标题栏全屏/还原、终端链接跳转；`herdr-app status` 的 `errors` 为 `[]`。

**快捷键的坑**：`EditorState` 正文在键盘上下文链里只暴露 `Input`，不继承外层 `key_context("CodeEditor")`——`Ctrl+F`/`Ctrl+H` 必须额外用纯 `Input` 上下文绑定，否则被编辑器内置的 Emacs 键吞掉、根元素连 `on_key_down` 都收不到。副作用：Herdr 里其他输入框的 Emacs Ctrl+F/Ctrl+H 让给了本 mod（动作只挂在根元素上，焦点在别处时派发不到、不会误触）。
