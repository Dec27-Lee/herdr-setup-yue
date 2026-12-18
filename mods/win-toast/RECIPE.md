# Windows toast（win-toast）

**看到什么**：Herdr 的通知（agent 完成 / 需要你、应用错误等）同时出现在 Windows 通知中心，而不只在应用内。agent 状态通知的文案换成中文「工作区 · 标签」+「状态 · 终端标题」：状态为「需要你处理」或「已完成」，终端标题取 agent 报告的终端标题（退回 pane 的标题/名字），工作区取 space 名 + tab 名；应用错误等其他通知保持 Herdr 原文。

**怎么用**：布局根节点加 `"toast": "win-toast"`（`main-equalize.json` 已包含）。不需要时删掉这一行，回到自带 `toast`。转发哪些 agent 状态由 `shared("win-toast.kinds")` 决定，默认 `["blocked", "done"]`；只想收需要你处理的，写成 `["blocked"]`（加 `"working"` 可收运行中）。状态从 Herdr 通知标题判断（`needs you` → 需要你处理，`finished` → 已完成），不依赖实时 `agent.status`；agent 用 action 里的终端地址在 `agents()` 反查，查不到再用 `panes()` 找 pane，再取不到就用原文 body 的 `space / tab` 解析。

**注意**：

- 仅 Windows 有意义；其他平台用自带 toast。
- 只转发 Herdr 自己 `notify()` 的通知；普通终端命令跑完不会触发。
- **Herdr 窗口在前台时不发系统通知**（`window().active`）：这时应用内 toast 已经能看见，只保留应用内提示；切到别的应用或最小化后才弹 Windows 通知。
- 仍保留应用内通知，不是替换关系（具体以 `main.js` 为准）。
- 文案里「工作区」= space 名（`space_name`）+ tab 名（`tab_name`），不含完整路径。

**完成标准**：`herdr-app check ~/.config/herdr-app/mods/win-toast` 通过；触发一次 agent 完成或阻塞，应用内卡片与 Windows 通知中心都显示「工作区 · 标签」+「状态 · 终端标题」。
