# Herdr 代码编辑器侧栏 mod —— 使用说明

版本锚点：Herdr App 0.1.21 / herdr-core 0.1.23（Windows 11 验证）。
配套文档：`docs/install-guide.md` §6.6。

## 内容

    mods/code-editor/     侧栏本体（文件树 + 多页签编辑器 + 终端链接跳转）
      mod.json main.js io.js pure.js tree.js tabs.js editorpane.js mdpreview.js link.js tests/pure.test.mjs
    mods/ce-tab-menu/     页签右键菜单（code-editor 以 popup 打开，必需）
      mod.json main.js
    mods/tabs-plus/       克隆自内置 tabs，在 + 与窗口按钮组之间加了「文件树」按钮
      mod.json main.js win-*.svg
    mods/win-toast/       可选：把 Herdr 的应用内通知转发到 Windows 通知中心
      mod.json main.js
    layouts/main-equalize.json  布局参考（按自己机器调整）
    keys-fragment.json          keys.json 的 global 段片段（alt-e 开关侧栏）

gpui-kit.d.ts、jsconfig.json 由 Herdr 启动时自动生成，未打包。

## 安装

1. 把 mods/code-editor、mods/ce-tab-menu、mods/tabs-plus 复制到 ~/.config/herdr-app/mods/。
   （可选）mods/win-toast 一起复制，并在布局根节点加 `"toast": "win-toast"`。
2. 布局：在 work-body（row）里加 panel 列，直接放 code-editor block
   （props.bare: true，size.px 520 / min 280 / max 900）；不要用 stack
   （个人 mod 作为 stack 的 active 子项会在启动时被自动隐藏）。
   页签块 content.mod 改为 tabs-plus（可选，为了文件树按钮）。
   根节点 link_handlers 加 "code-editor"（不写也行，Herdr 会自动加）。
3. keys.json 的 global 段合并 `fragments/keys-fragment.json`（alt-e 开关侧栏）。
4. 验证：

    herdr-app check ~/.config/herdr-app/mods/code-editor
    herdr-app check ~/.config/herdr-app/mods/ce-tab-menu
    herdr-app check ~/.config/herdr-app/mods/tabs-plus
    herdr-app status        # errors 应为空
    herdr-app do layout.show --id panel

## 使用速查

| 操作 | 方式 |
|---|---|
| 展开/折叠文件夹 | 点树里的文件夹行 |
| 打开文件 | 点文件名，右侧开页签 |
| 快速打开 | 聚焦编辑器后 Ctrl+P |
| 保存 | Ctrl+S（磁盘有变化时进冲突条） |
| 侧栏开关 | Alt+E；或右上角「文件树」按钮（展开时高亮）；或命令面板。显隐按 space 记忆：切换 space 时恢复该 space 上次的开关状态 |
| 终端跳转 | 终端文本里 Ctrl+点击 path:line[:col] |
| 页签右键菜单 | 在页签上右键：关闭 / 关闭其他 / 关闭右侧 / 关闭已保存 / 全部关闭 / 复制路径 / 复制相对路径 /（md）打开预览或返回源码 / 在文件资源管理器中显示 / 在文件树中定位 |
| Markdown 阅读 | .md/.markdown/.mdx 默认按窗口宽度自动换行；顶部模式栏切「源码 / 预览」 |
| 在树中定位 | 页签右键 →「在文件树中定位」：展开上级文件夹、滚动到该行并短暂高亮 |

页签宽度固定：选中/悬停/未保存标记都不会改变页签尺寸，切换时不抖动。
批量关闭（关闭其他/右侧/已保存/全部）遇到未保存页签会要求再执行一次确认。

## 已知限制

- 仅本机编辑；远端 space 只读。
- home 目录走 fs/promises 直读；其它盘走 hc exec（8 秒超时 + 展开看门狗）。
- 文件 >1 MiB 不打开；草稿 >400KB 截断。
- 工作区缓存是内存态，mod 重载即清空（重启恢复页签与草稿）。
- 页签右键菜单与「打开预览 / 在文件树中定位」依赖 mods/ce-tab-menu；缺它时右键无反应，其余功能照常。
- 预览使用 Herdr 的 TextView 渲染 Markdown；HTML 中的脚本不执行，样式以 Herdr 主题为准。
- tabs-plus 是 0.1.21 内置 tabs 的快照克隆；Herdr 升级后需要重新克隆并补按钮。
- 每个 space 一棵树，切换 space 时页签不跨 space 保留；侧栏显隐同样按 space 记忆——首次进入某 space 时保持当前状态并记下，之后在该 space 里的开关只影响它自己。
- win-toast 只在 Herdr 自己发通知时转发（agent 完成/需要你、应用错误等）；普通终端命令跑完不会触发。
