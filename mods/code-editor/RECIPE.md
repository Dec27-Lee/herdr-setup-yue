# Code editor sidebar（code-editor）

完整的安装、使用和限制见同目录 [README.md](README.md)。

**一句话**：右侧常驻「文件树 + 多页签编辑器 + Markdown 预览」侧栏；终端里 `Ctrl+点击 path:line` 直达对应行；页签右键菜单由 `ce-tab-menu` 提供；布局用 `panel` 列直接放 block（`bare: true`，不要用 `stack`）。

**依赖**：`mods/ce-tab-menu`（页签右键菜单，必需）；建议配合 `mods/tabs-plus`（文件树按钮）和 `layouts/main-equalize.json`。

**验证**：`herdr-app check ~/.config/herdr-app/mods/code-editor`；打开侧栏、打开文件、`Ctrl+S` 保存、终端链接跳转；`herdr-app status` 的 `errors` 为 `[]`。
