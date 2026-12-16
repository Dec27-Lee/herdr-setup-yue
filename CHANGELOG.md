# 变更记录

> 本文件只在准备提交、发布到 GitHub 前更新，不随日常开发逐条追加。
> 格式：`## vX.Y.Z — YYYY-MM-DD`，条目用中文，版本按从新到旧排列。

## v0.1.6 — 2026-12-16

- 修正 v0.1.5 的 `alt-v` 绑定：Herdr 不接管该组合键，远程终端仍无图片；撤回 `terminal.alt-v`，保留 `terminal.ctrl-v: terminal.paste_image`。
- 方案：在 Claude Code 的 `~/.claude/keybindings.json` 把 `chat:imagePaste` 重绑到 `ctrl+v`（Windows 默认是 `Alt+V`），实测本机 `Ctrl+V` 可粘贴图片；文本仍由 Herdr 粘贴，远程图片仍由 Herdr 复制文件并粘路径。
- 文档：§6.5.7 重写为「用 Ctrl+V 统一粘贴文本与图片（本机 + 远程）」，补充三场景行为、两处配置、平台差异（macOS/Linux 默认 Ctrl+V、WSL 双支持、Windows 必须改键）、路径识别条件与注意事项。
- 文档：§3.6 远程操作章节新增「远程终端粘贴图片」前置说明与排查入口。
- 排错表新增两行：远程 `Alt+V` 提示没有图片、本机 `Ctrl+V` 粘图片没反应。
- `docs/current-setup.md`：更新按键表，并登记 `keybindings.json` 的本机配置（不属于仓库分发内容）。

## v0.1.5 — 2026-12-16

- 文档：新增 §6.5.7「跨机粘贴图片」——远程终端用 `Ctrl+V` 或 `Alt+V` 走 `terminal.paste_image`，Herdr 把发起端图片复制到目标机并粘贴路径；程序自身的快捷键读被控端剪贴板，拿不到发起端截图。排错表补一行。
- keys：`terminal.alt-v` 绑定 `terminal.paste_image`（与 `Ctrl+V` 一致）；`fragments/keys-fragment.json` 补充 `ctrl-v` / `alt-v`，`npm run sync` 的 keys 片段提取同步扩展。
- `docs/current-setup.md` 的按键表补充这两项。

## v0.1.4 — 2026-12-16

- `code-editor`：侧栏显隐按 space 记忆。切换 space 时恢复该 space 上次的开关状态；首次进入某 space 保持当前状态并记下，之后各 space 的开关互不影响。记忆写入 `shared("code-editor.panels")`（localStorage 镜像），重启保留。
- `code-editor`：新增 `panelStep()` 纯函数与对应测试，覆盖首次进入、切换恢复、手动开关记录与布局落地窗口。

## v0.1.3 — 2026-12-16

- 文档：强调 `copy_on_select` 建议必须保持 `false`（关闭选中复制），避免拖选反复覆盖系统剪贴板、带出粘贴和剪贴板管理相关的连带问题；同步更新安装指南、主题样式说明、当前配置、README 与 AGENTS/CLAUDE。

## v0.1.2 — 2026-12-16

- 文档：README 全面中文化，补充主要特性、更新流程与版本规范入口。

## v0.1.1 — 2026-12-16

- 同步 `mods/code-editor`：列目录时处理符号链接目录；移除 `main.js` 里的临时诊断代码。
- 新增 `docs/updating.md`：现场 → 仓库的更新流程、衍生 mod 迁移、Herdr 升级检查清单。
- 新增 `scripts/sync.mjs`（`npm run sync`）：把现场 6 个 mod、`main-equalize` 布局、`vercel-soft` 主题和 settings/keys 片段回同步到仓库；自动脱敏，不复制运行时状态。
- 新增 `scripts/sync-agents.mjs`（`npm run sync-agents` / `npm run check-agents`）：保持 `AGENTS.md` 与 `CLAUDE.md` 正文一致，CI 会校验。
- 新增 `docs/current-setup.md`：记录本机当前实际取值（焦点跟随关闭、延迟 30ms、侧栏/panel 点击尺寸、受管 settings/keys）。
- 文档：移除仓库内“打包版 zip”的表述，明确以源码 + 安装脚本为准。

## v0.1.0 — 2026-12-16

- 首次发布 Yue 的 Herdr 配置与 mod 参考仓库。
- 布局：`main-equalize`（完整版）与 `main-equalize-style-only`（纯样式版）。
- Mod：`appearance`、`code-editor`、`ce-tab-menu`、`pane-equalize`、`tabs-plus`、`win-toast`，每个带 `RECIPE.md`。
- 主题：`vercel-soft`。
- `settings.json` / `keys.json` 合并片段，以及 PowerShell / bash 的安装与验证脚本。
- 文档：完整安装与使用指南（手机/电脑 SSH、Tailscale、Herdr 安装、排错）、主题与样式说明。
- Apache-2.0 许可证与衍生 mod 归属说明（`NOTICE`）。
- 验证环境：Herdr App 0.1.21 / herdr-core 0.1.23，Windows 11。
