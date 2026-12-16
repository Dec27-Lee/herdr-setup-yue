# Tabs（tabs-plus）

> 派生自 Herdr 自带 `tabs` mod（0.1.21，Apache-2.0），由 Yue 修改。修改点见文件头与 `NOTICE`。

**看到什么**：窗口顶部的标签栏，和自带 `tabs` 一样显示 space 的各个 tab；在 `+` 与窗口按钮组之间多了一个「📁 文件树」按钮，用来开关右侧 `panel`（代码编辑器侧栏），展开时高亮。

**怎么用**：布局的 tabs block 用 `"mod": "tabs-plus"`；点击文件树按钮等价于 `layout.toggle { id: "panel" }`；也可以继续用 `Alt+E` 或命令面板。

**注意**：

- 这是 0.1.21 内置 `tabs` 的快照克隆，Herdr 升级不会更新它；上游 tabs 改动后需要重新克隆再补按钮。
- 不装 code-editor 时按钮仍会出现，但 `panel` 不存在时没有可切换的目标。

**完成标准**：`herdr-app check ~/.config/herdr-app/mods/tabs-plus` 通过；点击按钮能显示 / 隐藏右侧 panel，按钮高亮跟随状态；`herdr-app status` 的 `errors` 为 `[]`。
