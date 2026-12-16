# Windows toast（win-toast）

**看到什么**：Herdr 的通知（agent 完成 / 需要你、应用错误等）同时出现在 Windows 通知中心，而不只在应用内。

**怎么用**：布局根节点加 `"toast": "win-toast"`（`main-equalize.json` 已包含）。不需要时删掉这一行，回到自带 `toast`。

**注意**：

- 仅 Windows 有意义；其他平台用自带 toast。
- 只转发 Herdr 自己 `notify()` 的通知；普通终端命令跑完不会触发。
- 仍保留应用内通知，不是替换关系（具体以 `main.js` 为准）。

**完成标准**：`herdr-app check ~/.config/herdr-app/mods/win-toast` 通过；触发一次 agent 完成或应用通知，Windows 通知中心能看到对应条目。
