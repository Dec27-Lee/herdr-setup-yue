# herdr-setup-yue

Yue（GitHub: [@Dec27-Lee](https://github.com/Dec27-Lee)）的 Herdr 个人配置与 mod 参考仓库：自用布局、主题、自建或改写的 mod、安装脚本，以及给 AI 读取的说明。

> 非官方个人配置，与 Herdr 官方无隶属或背书关系。
> 实测环境：Herdr App `0.1.21` / herdr-core `0.1.23`，Windows 11。

## 主要特性

- **完整布局 `main-equalize`**：侧栏、tabs-plus 文件树按钮、等宽 pane 卡片、终端标题 header、焦点跟随鼠标、代码编辑器侧栏、Windows 通知。
- **纯样式布局 `main-equalize-style-only`**：同样的外观，不含代码编辑器侧栏。
- **外观设置面板**：主题、背景图、三层透明度、终端参数、布局尺寸、焦点跟随开关。
- **代码编辑器侧栏**：文件树、多页签、Markdown / 图片预览、`Ctrl+点击 path:line` 跳转、git 标记、冲突检测保存。
- **主题 `vercel-soft`**：Vercel 风格深色皮肤。
- **给 AI 读的说明**：`AGENTS.md`、`manifest.json`，以及每个 mod 的 `RECIPE.md`。

> **使用前提**：`settings.json` 的 `copy_on_select` 建议必须保持 `false`（关闭选中复制）。开启后拖选会反复覆盖系统剪贴板，影响其他程序粘贴、剪贴板管理器和跨机剪贴板，容易带出连带问题；关闭后仍可用 `Ctrl+C` 复制。这只管 Herdr 自己的选区——Claude Code 全屏 TUI 自带选中复制（`copyOnSelect`，默认开）并直接写系统剪贴板，要另外在它的 `/config` 或 `~/.claude.json` 里关。

## 安装

Windows（PowerShell）：

```powershell
git clone https://github.com/Dec27-Lee/herdr-setup-yue.git
cd herdr-setup-yue
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

macOS / Linux：

```bash
git clone https://github.com/Dec27-Lee/herdr-setup-yue.git
cd herdr-setup-yue
./install.sh
```

安装脚本会先备份已有文件（`*.bak-<timestamp>`），再复制 `mods/`、`layouts/`、`themes/`，最后合并 `fragments/` 到 `settings.json` / `keys.json`。默认**已有值优先**；加 `-Force`（PowerShell）或 `--force`（bash）让片段覆盖。目标目录默认 `~/.config/herdr-app`。

## 验证

```powershell
.\verify.ps1
```

```bash
./verify.sh
```

期望：每个 `herdr-app check` 输出 `check passed`，且 `herdr-app status` 的 `errors` 为 `[]`。

## Agent 说明

`AGENTS.md`（Codex、dsh 等读取）和 `CLAUDE.md`（Claude Code 读取）是同一份说明，正文由 `npm run sync-agents` 双向同步：只改一份，然后运行脚本（默认以较新的一份为准，也可 `--from agents|claude` 指定方向）；`npm run check-agents` 校验一致性，CI 会跑这一步。

## 更新

日常改动发生在 `~/.config/herdr-app`（Herdr 热加载，外观面板会写布局），仓库是发布快照。现场改完后：

```bash
npm run sync              # 回同步 mods / 布局 / 主题 / 片段，自动脱敏
npm run sync -- --dry-run # 只看会改哪些文件
npm run sync-agents       # AGENTS.md / CLAUDE.md 一致（改过任一份时）
npm run check-agents
git diff                  # 检查差异
npm run validate
git commit -am "Update ..." && git tag vX.Y.Z && git push origin main --follow-tags
```

发布前按 `AGENTS.md` 第 7 节写中文 `CHANGELOG.md`，并同步更新 `manifest.json` / `package.json` 的版本。

覆盖范围、衍生 mod 迁移和 Herdr 升级清单见 [docs/updating.md](docs/updating.md)。

## 背景图

`layouts/*.json` 引用 `backgrounds/wallpaper.jpg`，图片不随仓库分发。放入自己的图片，或按 `docs/theme-style.md` 把布局根 `background` 改为 `"canvas"` 并去掉 alpha 颜色。

## 仓库结构

```text
layouts/            两个布局（完整版 + 纯样式版）
mods/               appearance、code-editor、ce-tab-menu、ce-tree-menu、pane-equalize、tabs-plus、win-toast
themes/             vercel-soft.json
fragments/          settings / keys 合并片段
docs/               安装指南、主题与样式说明、当前配置、更新指南（中文）
backgrounds/        放置 wallpaper.jpg（不入库）
scripts/            validate.mjs、sync.mjs（现场 → 仓库）、sync-agents.mjs（AGENTS/CLAUDE）
install.*           安装到 ~/.config/herdr-app
verify.*            执行 herdr-app check 与 status
AGENTS.md           给 AI 执行者的说明（Codex、dsh 等）
CLAUDE.md           与 AGENTS.md 正文一致，供 Claude Code 读取
manifest.json       机器可读的组件清单
```

## 文档

- [完整安装与使用指南](docs/install-guide.md)：手机/电脑 SSH、Tailscale、Herdr 安装、自建 mod、排错。
- [主题与样式配置](docs/theme-style.md)：vercel-soft 主题、背景透明度、焦点跟随、pane 外观。
- [本机当前配置](docs/current-setup.md)：发布时的实际取值（焦点跟随关闭、延迟 30ms、侧栏/panel 点击尺寸等）。
- [更新与发布](docs/updating.md)：现场改动如何回同步、衍生 mod 迁移、Herdr 升级清单。

## 许可证

Apache License 2.0，见 [LICENSE](LICENSE) 和 [NOTICE](NOTICE)。

`pane-equalize` 和 `tabs-plus` 是 Herdr 自带 mod 的修改版，继续按 Apache-2.0 分发。Herdr 商标归其所有者；本仓库是非官方个人配置。
