# AGENTS.md — 给 AI 执行者的说明

本仓库是 Yue 的 Herdr 配置与 mod 参考。Herdr 桌面 App 会热加载 `~/.config/herdr-app` 下的布局、按键、主题和 mod；按本文件安装、修改和验证。

## 版本锚点

- Herdr App `0.1.21` / herdr-core `0.1.23`，Windows 11 实测。
- Herdr 升级后先看 `herdr-app status` 的 `errors`，再按第 4 节重新验证。

## 1. 安装位置

- Windows：`%USERPROFILE%\.config\herdr-app`
- macOS / Linux：`~/.config/herdr-app`
- Herdr 自带的布局和 mod 是只读的，升级会整份替换；本仓库只放个人文件与克隆文件。

## 2. 标准安装

Windows：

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

`install.ps1` / `install.sh` 的行为：

1. 把已有目标文件备份为 `*.bak-<timestamp>`；
2. 复制 `mods/`、`layouts/`、`themes/`；
3. 合并 `fragments/` 到 `settings.json` / `keys.json`（默认已有值优先；`-Force` / `--force` 时片段优先）；
4. 对每个 mod 跑 `herdr-app check`，并检查 `herdr-app status` 的 `errors`。

## 3. 文件地图

| 路径 | 作用 |
| --- | --- |
| `layouts/main-equalize.json` | 完整布局：侧栏、tabs-plus、pane-equalize header、代码编辑器 panel、win-toast |
| `layouts/main-equalize-style-only.json` | 纯样式布局，不含代码编辑器 panel |
| `mods/appearance/` | 外观设置面板（主题/背景/终端参数/布局尺寸/焦点跟随） |
| `mods/code-editor/` | 右侧文件树 + 多页签编辑器 + Markdown 预览 + 链接跳转 |
| `mods/ce-tab-menu/` | 页签右键菜单（code-editor 必需） |
| `mods/pane-equalize/` | 克隆自内置 `pane`：自动均分、终端标题优先、焦点跟随鼠标 |
| `mods/tabs-plus/` | 克隆自内置 `tabs`：`+` 与窗口按钮之间加「文件树」按钮 |
| `mods/win-toast/` | 把 Herdr 通知转发到 Windows 通知中心（仅 Windows） |
| `themes/vercel-soft.json` | 当前主题 |
| `fragments/` | `settings.json` / `keys.json` 的合并片段 |
| `manifest.json` | 机器可读的组件清单（源、目标、合并方式、验证命令） |
| `docs/` | 完整安装指南、主题与样式说明 |
| `scripts/validate.mjs` | 校验所有 JSON 与 JS 语法 |

## 4. 验证（必须实际执行）

```bash
herdr-app check ~/.config/herdr-app/mods/appearance
herdr-app check ~/.config/herdr-app/mods/code-editor
herdr-app check ~/.config/herdr-app/mods/ce-tab-menu
herdr-app check ~/.config/herdr-app/mods/pane-equalize
herdr-app check ~/.config/herdr-app/mods/tabs-plus
herdr-app check ~/.config/herdr-app/mods/win-toast
herdr-app status        # errors 必须为 []
```

Windows 下把 `~` 换成 `$env:USERPROFILE`。仓库根目录也提供 `verify.ps1` / `verify.sh` 和 `npm run validate`。

`herdr-app check` 只验证初始描述和立即渲染，不跑异步状态；改完还要在 App 里实际打开面板、切换布局观察。

## 5. 关键约束（改之前先读）

- **弹窗不跟随透图**：`mods/appearance/main.js` 的 `TRANSPARENT_KEYS = ["chrome"]`；`surface`/`popover`/`raised` 必须保持 6 位不透明，否则 Settings、外观面板、菜单会看不清。若产品需求是让弹窗可调透明，先改代码，再同步 `docs/theme-style.md` 和 README。
- **`panel` 必须是直接 block**：不要放进 `stack`。个人 mod 作为 `stack` 的 active 子项时，Herdr 启动阶段会自动隐藏 panel。
- **`main-equalize` 的 pane header 必须指向 `pane-equalize`**；换回自带 `pane` 会失去自动均分和焦点跟随。
- **code-editor 依赖 `ce-tab-menu`**；缺它时页签右键无反应，其余功能不受影响。远端 space 只读；home 目录直读，其它盘走 `hc exec`（8 秒超时）；`Ctrl+点击`链接由布局根 `link_handlers` 注册。
- **mod 写法**：不要在 `render` 里 `notify()`（切换 space 会冻结视图）；`cx` 不能跨回调保存；动画用 `.frames()` / `.loop()`，不要用定时器做动画；`checking()` 期间不要启动定时器或写文件。
- **不要提交或手改运行时文件**：`shared.json`、`view.json`、`window.json`、`windows.json`、`seen.json`、`installed.json`、`update-notes*`、`layouts/.state/`、`frame/`、`*.sock`、`*.error`、`gpui-kit.d.ts`、`jsconfig.json`。
- **背景图不入库**：布局用 `backgrounds/wallpaper.jpg` 占位；换图后要切走再切回布局才重新加载。
- **平台差异**：`appearance` 的选图走 PowerShell（Windows）；macOS/Linux 需把 `pick()` 里的 `exec("powershell.exe", …)` 换成 `exec("cp", [src, dest])`。`win-toast` 只在 Windows 有意义。

## 6. 修改与发布

1. 改 `mods/` 或 `layouts/` 后执行 `npm run validate`，再在本机跑 `verify.ps1` / `verify.sh`。
2. 更新 `CHANGELOG.md` 和 `manifest.json` 的版本号。
3. 打 tag（`vX.Y.Z`）并推送；如需安装包，在 GitHub Release 附上 zip。
4. 提交前确认没有把本机路径、用户名、壁纸或运行时状态带进仓库。

## 7. 许可

Apache-2.0，见 `LICENSE` 和 `NOTICE`。`pane-equalize`、`tabs-plus` 是 Herdr 自带 mod 的修改版，按 Apache-2.0 分发；不要重新分发 Herdr 自带 mod、图标或 `AGENTS.md` 原文。
