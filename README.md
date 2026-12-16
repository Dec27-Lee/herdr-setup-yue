# herdr-setup-yue

Yue's personal Herdr setup — layouts, themes, custom mods, and an AI-readable install guide.

> Unofficial personal setup. Not affiliated with or endorsed by Herdr.
> Tested with **Herdr App 0.1.21 / herdr-core 0.1.23** on Windows 11.

这是 Yue（GitHub: [@Dec27-Lee](https://github.com/Dec27-Lee)）的 Herdr 配置与 mod 参考仓库：自用布局、主题、自建/改写的 mod、安装脚本，以及给 AI 读的说明。

## Highlights

- **Full layout** `main-equalize`：侧栏 + tabs-plus 文件树按钮 + 等宽 pane 卡片 + 终端标题 header + 焦点跟随鼠标 + 代码编辑器侧栏 + Windows toast。
- **Style-only layout** `main-equalize-style-only`：同样的外观，不含代码编辑器侧栏。
- **Appearance panel**：主题、背景图、三层透明度、终端参数、布局尺寸、焦点跟随设置。
- **Code editor sidebar**：文件树、多页签、Markdown 预览、`Ctrl+点击 path:line` 跳转、git 标记、冲突检测保存。
- **Theme** `vercel-soft`：Vercel 风格深色皮肤。
- **AI-readable**：`AGENTS.md`、`manifest.json`、每个 mod 的 `RECIPE.md`。

## Install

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

## Verify

```powershell
.\verify.ps1
```

```bash
./verify.sh
```

期望：每个 `herdr-app check` 输出 `check passed`，且 `herdr-app status` 的 `errors` 为 `[]`。

## Agent instructions

`AGENTS.md`（Codex、dsh 等）和 `CLAUDE.md`（Claude Code）是同一份说明，正文由 `npm run sync-agents` 双向同步：只改一份，然后运行脚本（默认以较新的一份为准，也可 `--from agents|claude` 指定）；`npm run check-agents` 校验一致性，CI 会跑这一步。

## Updating

日常改动发生在 `~/.config/herdr-app`（Herdr 热加载、外观面板会写布局），仓库是发布快照。现场改完后：

```bash
npm run sync              # 回同步 mods / 布局 / 主题 / 片段，自动脱敏
npm run sync -- --dry-run # 只看会改哪些文件
npm run sync-agents       # AGENTS.md / CLAUDE.md 一致（改过任一份时）
npm run check-agents
git diff                  # 检查差异
npm run validate
git commit -am "Update ..." && git tag vX.Y.Z && git push origin main --follow-tags
```

覆盖范围、衍生 mod 迁移和 Herdr 升级清单见 [docs/updating.md](docs/updating.md)。

## Background image

`layouts/*.json` 引用 `backgrounds/wallpaper.jpg`，图片不随仓库分发。放入自己的图片，或按 `docs/theme-style.md` 把布局根 `background` 改为 `"canvas"` 并去掉 alpha 颜色。

## Repository layout

```text
layouts/            two layouts (full + style-only)
mods/               appearance, code-editor, ce-tab-menu, pane-equalize, tabs-plus, win-toast
themes/             vercel-soft.json
fragments/          settings / keys merge fragments
docs/               installation guide, theme & style guide, update guide (Chinese)
backgrounds/        put wallpaper.jpg here (not committed)
scripts/            validate.mjs, sync.mjs (live -> repo), sync-agents.mjs (AGENTS/CLAUDE)
install.*           install into ~/.config/herdr-app
verify.*            run herdr-app check + status
AGENTS.md           instructions for AI agents
manifest.json       machine-readable component list
```

## Docs

- [完整安装与使用指南](docs/install-guide.md)：手机/电脑 SSH、Tailscale、Herdr 安装、自建 mod、排错。
- [主题与样式配置](docs/theme-style.md)：vercel-soft 主题、背景透明度、焦点跟随、pane 外观。
- [本机当前配置](docs/current-setup.md)：发布时的实际取值（焦点跟随关闭、延迟 30ms、侧栏/panel 点击尺寸等）。
- [更新与发布](docs/updating.md)：现场改动如何回同步、衍生 mod 迁移、Herdr 升级清单。

## License

Apache License 2.0 — see [LICENSE](LICENSE) and [NOTICE](NOTICE).

`pane-equalize` and `tabs-plus` are modified derivatives of Herdr's built-in mods and remain under Apache-2.0. Herdr is a trademark of its owners; this repository is unofficial.
