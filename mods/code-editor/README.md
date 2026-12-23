# Herdr 代码编辑器侧栏 mod —— 使用说明

版本锚点：Herdr App 0.1.21 / herdr-core 0.1.23（Windows 11 验证）。
配套文档：`docs/install-guide.md` §6.6。

## 内容

    mods/code-editor/     侧栏本体（文件树 + 多页签编辑器 + 终端链接跳转）
      mod.json main.js io.js pure.js tree.js tabs.js editorpane.js mdpreview.js link.js tests/pure.test.mjs
    mods/ce-tab-menu/     页签右键菜单（code-editor 以 popup 打开，必需）
    mods/ce-tree-menu/    文件树右键菜单（code-editor 以 popup/dialog 打开，必需）
      mod.json main.js
    mods/tabs-plus/       克隆自内置 tabs，在 + 右边加了「文件」按钮（侧栏开关），并隐藏自带的 Files/Changes
      mod.json main.js win-*.svg
    mods/win-toast/       可选：把 Herdr 的应用内通知转发到 Windows 通知中心
      mod.json main.js
    layouts/main-equalize.json  布局参考（按自己机器调整）
    keys-fragment.json          keys.json 的 global 段片段（alt-e 开关侧栏）

gpui-kit.d.ts、jsconfig.json 由 Herdr 启动时自动生成，未打包。

## 安装

1. 把 mods/code-editor、mods/ce-tab-menu、mods/ce-tree-menu、mods/tabs-plus 复制到 ~/.config/herdr-app/mods/。
   （可选）mods/win-toast 一起复制，并在布局根节点加 `"toast": "win-toast"`。
2. 布局：在 work-body（row）里加 panel 列，直接放 code-editor block
   （props.bare: true，size.px 520 / min 280 / max 100000——max 要足够大，
   否则标题栏的全屏按钮会被 max 夹住；不要用 stack
   （个人 mod 作为 stack 的 active 子项会在启动时被自动隐藏）。
   页签块 content.mod 改为 tabs-plus（可选，为了「文件」按钮）。
   根节点 link_handlers 加 "code-editor"（不写也行，Herdr 会自动加）。
3. keys.json 的 global 段合并 `fragments/keys-fragment.json`（alt-e 开关侧栏）。
4. 验证：

    herdr-app check ~/.config/herdr-app/mods/code-editor
    herdr-app check ~/.config/herdr-app/mods/ce-tab-menu
    herdr-app check ~/.config/herdr-app/mods/ce-tree-menu
    herdr-app check ~/.config/herdr-app/mods/tabs-plus
    herdr-app status        # errors 应为空
    herdr-app do layout.show --id panel

## 使用速查

| 操作 | 方式 |
|---|---|
| 展开/折叠文件夹 | 点树里的文件夹行 |
| 打开文件 | 点文件名，右侧开页签；或顶部第二行的文件夹图标（系统文件对话框，可选工作区外的文件） |
| 快速打开 | Ctrl+P；或顶部第二行的放大镜图标；或在文件树区域按 Ctrl+F。快捷键要求键盘焦点在侧栏内（点一下文件树或编辑器即可；焦点在终端时按键归终端程序，用放大镜图标不受影响）。结果里命中的字符用强调色加粗；选中文件后文件树自动展开上级文件夹、滚动并短暂高亮该文件（VS Code 的 auto reveal）。按 Esc、选中文件或点击弹窗外的区域关闭 |
| 文件内查找 / 替换 | 焦点在文件区（编辑器或页签）时按 Ctrl+F：编辑器右上角浮出查找框（VS Code 风格，不挤压正文），Enter / Shift+Enter 上下一个，Aa 区分大小写，查找词取当前单行选区；Ctrl+H 或点箭头展开替换行，可「替换 / 全部替换」；Esc 关闭并回到编辑器。查找框下方列出当前匹配附近的匹配行（`行号:列` + 关键词片段，关键词强调色加粗；列表随 Enter/点击跟着当前项），点击即跳到该处。**Markdown 文件**在源码模式下按 Ctrl+F 会**自动切到预览**：每处匹配铺琥珀色底、当前匹配强调色底（`TextView.highlight_range`），关闭查找后自动切回源码（编辑器控件 `EditorState` 没有范围高亮 API，源码正文里做不到，且失焦会清选区）。源码模式下跳转会滚动到匹配（先把焦点临时交给编辑器再还给查找框）；但**当前匹配的选区只在编辑器持有键盘焦点时可见**——0.1.21 的编辑器在失焦后会清掉选区，而查找时焦点在查找框里，所以源码正文里看不到选区，匹配位置以查找框下方的列表为准。焦点在文件树时 Ctrl+F 是上面的文件搜索。编辑器正文的 Ctrl+F 靠纯 `Input` 上下文的键绑定接住（0.1.21 实测 `EditorState` 的键盘上下文链只有 `Input`，不继承外层 `key_context`） |
| 语法高亮 | 按 gpui-base 的全部语义键给色（关键字/字符串/数字/布尔/常量/函数/类型/变量/运算符/标点/转义，Markdown 标题/粗体/强调/代码/引用/列表/链接），颜色取自当前主题的亮色 ANSI 调色板 |
| 保存 | Ctrl+S；或文件标题栏在未保存时出现的「保存」按钮（磁盘有变化时进冲突条） |
| 刷新 | 顶部第二行的刷新图标：有页签时从磁盘重载当前文件，无页签时刷新文件树 |
| 实时刷新 | 工作区在后台 watch：新增/删除/重命名文件、外部修改已打开文件都会在约 1 秒内自动反映到文件树与编辑器（有未保存草稿时不覆盖，改为冲突提示），git 标记随之更新；切回某个 space 或窗口重新聚焦时再整体校正一次（展开的子目录 + 打开的文件） |
| 全屏 / 还原 | 标题栏左侧第二个图标：全屏时隐藏终端区、编辑器占满工作区；再点还原原宽度。全屏状态按 space 记忆，切走再切回会恢复 |
| 多文件分栏（拆分） | 右键页签 →「向右拆分」；或拖拽页签：拖到某分栏编辑区的左/右半边，松手就在那一侧拆出新分栏；拖到其他分栏的页签条则移动/重排页签。拖拽中跟随指针显示页签预览，编辑区按左/右半显示高亮落点，页签条显示插入竖线。分栏等宽排布，空分栏自动收掉，分栏布局随会话保存 |
| 侧栏开关 | Alt+E；或右上角「文件」按钮（`+` 右边，展开时高亮）；或标题栏最右的收起图标；或命令面板。收起 / 展开 / 全屏三种状态都按 space 记忆：切换 space 时恢复该 space 上次的状态 |
| 链接跳转 | 终端文本或 Markdown 中 Ctrl+点击 path:line[:col]；绝对路径直接打开。相对路径先按终端 cwd 解析，首选路径不存在时，在相同 space / 机器下依次尝试当前工作区根目录和当前 Markdown 文档目录；都不存在时保留首选路径报错，目录仍交回文件树 |
| 页签右键菜单 | 在页签上右键：关闭 / 关闭其他 / 关闭右侧 / 关闭已保存 / 全部关闭 / 复制路径 / 复制相对路径 /（Markdown / 图片）打开预览或返回源码 / 在文件资源管理器中显示 / 在文件树中定位 |
| 文件树右键菜单 | 在文件或文件夹上右键（VS Code 风格；在空白处右键是工作区根菜单：新建/搜索/终端/粘贴/复制路径）：新建文件… / 新建文件夹… / 在文件资源管理器中显示 / 在集成终端中打开 / 在此文件夹中搜索文件…（快速打开限定该目录）/ 剪切 / 复制 / 粘贴 / 复制路径 / 复制相对路径 / 重命名… / 删除。文件另有「在侧边打开」，Markdown / 图片另有「打开预览 / 返回源码」。新建、重命名用输入框（可输入 `src/a.txt` 子路径），删除带确认框；剪切=移动、复制=复制，贴到同名目标时拒绝覆盖。远端 space 隐藏「在资源管理器中显示」 |
| Markdown 阅读 | .md/.markdown/.mdx 默认按窗口宽度自动换行；文件标题栏切「源码 / 预览」 |
| 图片预览 | png / jpg / jpeg / gif / webp / bmp / svg **新打开时默认预览**，标题栏可切「源码 / 预览」，图片居中并自适应缩放；**点击图片本身弹出大图**（点图片外的留白不会触发；dialog 内可 ± / 滚轮 / 捏合缩放，放大后拖动平移，双击在适应与 2× 间切换，右键或「复制」把图片放进剪贴板，Esc、点外部或 ✕ 关闭）；**预览里右键图片**也能直接把图片放进剪贴板，结果用应用内提示确认。SVG 的源码是可编辑 XML，切预览会使用当前内容（含未保存草稿）；位图没有文本源码，源码页只显示二进制说明，不进入文本编辑器，也禁止保存 |
| 抽屉（浮动侧栏） | 标题栏「弹出」图标：侧栏变成浮在终端上的窗口，终端恢复全宽（窗口可拖动，**位置、大小与「是否悬浮」都按工作区各自记住**——切到别的工作区时悬浮窗自动收起，切回自动恢复）；**拖动四边/四角可调整大小**，拖动时窗口本身实时跟手变化（1:1 窗口预览，和桌面窗口拖边缘一样），松手生效；窗口右上角保留与常驻一致的三个操作（从左到右：停靠回侧栏、全屏、收起侧栏）。适合终端本来就挤的时候临时查看文件 |
| 在树中定位 | **活动文件变化时自动定位（VS Code 的 autoReveal）**：点击/切换页签、Ctrl+Tab、关闭页签、快速打开、终端跳转都会展开上级文件夹、滚动到该行并短暂高亮；从文件树自己打开的不重复定位，侧栏收起时不展开（重新展开时补一次）。页签右键 →「在文件树中定位」也可手动触发 |

页签宽度固定：选中/悬停/未保存标记都不会改变页签尺寸，切换时不抖动。

侧栏卡片外观跟随终端：挂成布局的 panel（`bare: true`）时，根节点直接读布局里终端 tab 的 `content.pane`（背景、边框、圆角），背景和终端一样叠层——`pane.background` 打底，主题 `background` 以 `terminal_opacity` 叠两层（终端里主题背景在默认背景和内容层各出现一次，实测整体透出约 9%），最后按圆角裁剪内部条带。改终端卡片样式只需要改布局一处，侧栏自动跟随；找不到 pane 配置时回退到主题的 `background`。
批量关闭（关闭其他/右侧/已保存/全部）遇到未保存页签会要求再执行一次确认。

## 已知限制

- Ctrl+F / Ctrl+H / Ctrl+P 的绑定里各有一条纯 `Input` 上下文，用来接住编辑器正文的按键（`EditorState` 不暴露更具体的上下文）。它会让 Herdr 里其他输入框的 Emacs 风格 Ctrl+F（光标右移）/ Ctrl+H（退格）/ Ctrl+P（上移）失效；本 mod 的按钮和输入框不受影响，终端不受影响（终端按键走 `keys.json` 的 `terminal` 段）。
- 查找时 Markdown 源码会自动切到预览以获得全部匹配高亮；普通代码文件没有范围高亮 API（`EditorState` 只暴露选区），用「匹配列表 + 跳转滚动」替代，且源码正文的当前匹配选区在查找框有焦点时不可见（失焦清选区）。
- 预览没有可编程的滚动接口（`TextView` 不带 ScrollHandle），Markdown 自动预览后跳转匹配不会自动滚过去，需要手动滚动；源码模式的普通文件会滚动到匹配。
- 远端 space 支持浏览、编辑和保存：列目录与 git 标记走 `hc exec --on` 在远程计算，读文件走 Herdr 的远程通道；保存时把文本 base64 分块写入远程临时文件、成功后原子替换原文件（Herdr 没有远程写 API，`writeTextFile` 仅本机）。远程保存上限 128 KB，文件越大越慢——每 12 KB 一次远程往返，约几十毫秒到数秒。远程目录不自动 watch：切换 space / 窗口重新聚焦时会校正一次，也可用工具栏的「刷新」按钮。远端文件要求机器上有 `hc`。
- 语法高亮由 Herdr 内置的 syntect 语法与语义键决定；JSON 的键与字符串值共用 `string` 色，无法像 VS Code 那样单独给属性名着色（EditorState 只暴露固定语义键，不支持按范围自定义颜色）。Herdr 未内置语法的扩展名（ts/vue/svelte 等）在 `pure.js` 的 `LANG` 里映射到相近语法；Swift/Kotlin/Dart 回退到 js 着色，只能覆盖字符串/数字/注释等。
- home 目录走 fs/promises 直读；其它盘走 hc exec（8 秒超时 + 展开看门狗）。
- 文本文件 >1 MiB 不打开；图片 >4 MiB 不打开；草稿 >400KB 截断。
- 图片预览依赖 Herdr 的 `image()`，它只接受 appHome 内的相对路径，所以图片会先写入运行时目录 `data/code-editor-images/` 的内容寻址缓存（不进仓库、不随 sync 同步）；内容变化会生成新缓存文件。SVG 中的相对外链图片、字体等以缓存目录为基准，可能无法显示；复杂 SVG 和 GIF 动画效果以 Herdr 图片加载器为准。
- 每个 space 的工作区状态（文件树、展开项、滚动位置、页签、草稿、已读文本）缓存一份在内存里：切 space 时立即还原，不再重新列一遍目录。切回时先用缓存立即显示，随后在后台重列根目录与已展开的子目录、核对打开的文件，所以离开期间的新增/改动会补上；缓存随 mod 重载（改代码、升级）或重启清空。
- 页签右键菜单与「打开预览 / 在文件树中定位」依赖 mods/ce-tab-menu，文件树右键菜单依赖 mods/ce-tree-menu；缺对应 mod 时那个菜单无反应，其余功能照常。
- 预览使用 Herdr 的 TextView 渲染 Markdown；HTML 中的脚本不执行，样式以 Herdr 主题为准。
- tabs-plus 是 0.1.21 内置 tabs 的快照克隆；Herdr 升级后需要重新克隆并补按钮。
- 每个 space 一棵树，切换 space 时页签不跨 space 保留；编辑器侧栏按 space 记住三种状态——收起 / 展开 / 全屏，切回各自的 space 会还原各自的状态，首次进入某 space 时保持当前状态并记下。侧栏宽度仍然全局一份（布局里 panel 的 px），不按 space 区分。
- 侧栏与终端区同时隐藏会让工作区只剩背景（例如全屏中点顶部「文件」按钮收起侧栏）。这种状态会被立即纠正：侧栏收起时终端区一定可见；切到记为收起的 space、或上次异常退出留下这种状态，同样会自动还原终端区。
- win-toast 只在 Herdr 自己发通知时转发（agent 完成/需要你、应用错误等）；普通终端命令跑完不会触发。
