# Pane header（pane-equalize）

> 派生自 Herdr 自带 `pane` mod（0.1.18，Apache-2.0），由 Yue 修改。修改点见文件头与 `NOTICE`。

**看到什么**：每个 pane 顶部的标题栏（程序图标、agent 名或终端标题、目录、状态）和分栏 / 缩放 / 关闭按钮；分栏或关闭 pane 后，同一 tab 的 pane 在约 1 秒内自动等宽。鼠标停在某个 pane 的终端区域，键盘焦点跟随过去；未选中的 pane 盖一层 `veil` 蒙层，指针离开终端时蒙层与高亮边框一起隐藏。

**怎么做的**：

- 每 500ms 比对当前 tab 的 pane 集合，变化时对每个 pane 执行 `layout.resize { weight: 1 }`；首次只记录现状。
- 标题优先级：`p.name` > `p.title`（Claude Code 会话名）> 程序名。
- 焦点跟随：用各 pane header 的 bounds 做命中测试；指针停留 `shared("focusFollowsDelayMs")`（默认 100ms）后 `pane.focus`；`shared("focusFollows")` 控制开关；期望外观存 `shared("focusLook")`，指针离开终端时写 `veil=0` 与普通边框色。
- 弹窗期间靠 `herdr-app status` 的 `overlays` 跳过；窗口高度只有 Windows 能自动获取。

**注意**：

- `border.width` 与 `focus.width` 必须保持相等，否则切焦点时终端会收缩抖动。
- 自动均分只在 pane 增减时触发；手动拖边框、交换 pane 不会覆盖。
- 布局的 pane header 必须指向 `pane-equalize`；换回自带 `pane` 就没有这些效果。
- 这是 0.1.18 `pane` 的快照克隆，Herdr 升级不会自动跟随上游；升级后需要手工对比移植。

**完成标准**：`herdr-app check ~/.config/herdr-app/mods/pane-equalize` 通过；split/close 后 1 秒内所有 pane 等宽；悬停切换焦点，离开终端后蒙层与高亮撤下；`herdr-app status` 的 `errors` 为 `[]`。
