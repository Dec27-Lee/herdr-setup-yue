# Code tab menu（ce-tab-menu）

**看到什么**：代码编辑器页签上的右键菜单，由 `code-editor` 以 popup 打开。

**菜单项**：关闭 / 关闭其他 / 关闭右侧标签页 / 关闭已保存 / 全部关闭 / 复制路径 / 复制相对路径 /（Markdown）打开预览或返回源码 / 在文件资源管理器中显示 / 在文件树中定位。禁用项置灰；↑↓ 移动、Enter 执行、Esc 关闭；批量关闭遇到未保存页签会要求再执行一次。

**注意**：`code-editor` 必需；缺了它页签右键无反应，其余功能不受影响。

**完成标准**：`herdr-app check ~/.config/herdr-app/mods/ce-tab-menu` 通过；在编辑器页签上右键能打开菜单并执行至少一项操作。
