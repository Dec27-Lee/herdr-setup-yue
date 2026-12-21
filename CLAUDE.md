<!-- sync:start -->
> 本文件同时以 `AGENTS.md`（Codex、dsh 等读取）和 `CLAUDE.md`（Claude Code 读取）发布，正文内容一致。
> 只改其中一份，然后运行 `npm run sync-agents`（默认把较新的一份同步到另一份，可用 `--from agents|claude` 指定）；`npm run check-agents` 校验是否一致。
<!-- sync:end -->


# Herdr setup — agent instructions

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
| `mods/code-editor/` | 右侧文件树 + 多页签编辑器 + Markdown / 图片预览 + 链接跳转 |
| `mods/ce-tab-menu/` | 页签右键菜单（code-editor 必需） |
| `mods/ce-tree-menu/` | 文件树右键菜单：新建/重命名/删除/剪切复制粘贴/终端/预览/搜索（code-editor 必需） |
| `mods/pane-equalize/` | 克隆自内置 `pane`：自动均分、终端标题优先、焦点跟随鼠标 |
| `mods/tabs-plus/` | 克隆自内置 `tabs`：`+` 右边加「文件」按钮（侧栏开关）；挂载 code-editor 时隐藏自带的 Files/Changes 按钮 |
| `mods/win-toast/` | 把 Herdr 通知转发到 Windows 通知中心（仅 Windows；Herdr 窗口在前台时不发，只留应用内 toast）；通知文案换成「工作区 · 标签」+「状态 · 终端标题」，转发哪些 agent 状态由 `shared("win-toast.kinds")` 控制（默认 blocked + done） |
| `themes/vercel-soft.json` | 当前主题 |
| `fragments/` | `settings.json` / `keys.json` 的合并片段 |
| `manifest.json` | 机器可读的组件清单（源、目标、合并方式、验证命令） |
| `docs/current-setup.md` | 本机当前实际取值（发布快照；运行时状态不入库） |
| `docs/install-guide.md` | 完整安装与日常使用指南：SSH、组网、键位与复制粘贴、pane、验证清单、排错 |
| `docs/theme-style.md` | 主题与背景透图：取值、层级关系、调参与已知限制 |
| `docs/updating.md` | 更新流程：现场 → 仓库、衍生 mod 迁移、Herdr 升级清单 |
| `scripts/sync.mjs` | 把现场 `~/.config/herdr-app` 的受管文件回同步到仓库，自动脱敏 |
| `scripts/sync-agents.mjs` | 在 `AGENTS.md` 与 `CLAUDE.md` 之间双向同步正文 |
| `scripts/validate.mjs` | 校验所有 JSON 与 JS 语法 |
| `AGENTS.md` / `CLAUDE.md` | 同一份 agent 说明：前者给 Codex/dsh，后者给 Claude Code |

## 4. 验证（必须实际执行）

```bash
herdr-app check ~/.config/herdr-app/mods/appearance
herdr-app check ~/.config/herdr-app/mods/code-editor
herdr-app check ~/.config/herdr-app/mods/ce-tab-menu
herdr-app check ~/.config/herdr-app/mods/ce-tree-menu
herdr-app check ~/.config/herdr-app/mods/pane-equalize
herdr-app check ~/.config/herdr-app/mods/tabs-plus
herdr-app check ~/.config/herdr-app/mods/win-toast
herdr-app status        # errors 必须为 []
```

Windows 下把 `~` 换成 `$env:USERPROFILE`。仓库根目录也提供 `verify.ps1` / `verify.sh`、`npm run validate` 和 `npm run check-agents`。

`herdr-app check` 只验证初始描述和立即渲染，不跑异步状态；改完还要在 App 里实际打开面板、切换布局观察。

## 5. 关键约束（改之前先读）

- **弹窗不跟随透图**：`appearance` 只让 `chrome`（侧栏、顶底栏）跟随透明度，`surface`/`popover`/`raised` 必须保持 6 位不透明，否则 Settings、外观面板、菜单会看不清。实现细节见 `mods/appearance/RECIPE.md` 与 `docs/theme-style.md`；要让弹窗可调透明，先改代码，再同步这两处和 README。
- **`panel` 必须是直接 block**：不要放进 `stack`。个人 mod 作为 `stack` 的 active 子项时，Herdr 启动阶段会自动隐藏 panel。
- **`main-equalize` 的 pane header 必须指向 `pane-equalize`**；换回自带 `pane` 会失去自动均分和焦点跟随。
- **code-editor 依赖 `ce-tab-menu` 与 `ce-tree-menu`**；缺前者时页签右键无反应，缺后者时文件树右键无反应，其余功能不受影响。远端 space 的读写方式、128 KB 上限、目录 watch 限制、链接跳转见 `mods/code-editor/README.md`。
- **mod 写法**：不要在 `render` 里 `notify()`（切换 space 会冻结视图）；`cx` 不能跨回调保存；动画用 `.frames()` / `.loop()`，不要用定时器做动画；`checking()` 期间不要启动定时器或写文件。
- **不要提交或手改运行时文件**：`data/`（含 code-editor 图片缓存）、`shared.json`、`view.json`、`window.json`、`windows.json`、`seen.json`、`installed.json`、`update-notes*`、`layouts/.state/`、`frame/`、`*.sock`、`*.error`、`gpui-kit.d.ts`、`jsconfig.json`。
- **背景图不入库**：布局用 `backgrounds/wallpaper.jpg` 占位；换图后要切走再切回布局才重新加载。
- **`copy_on_select` 必须为 `false`**：本机固定关闭，安装后要确认（理由与现象见 `docs/install-guide.md` 6.5.6）；它只管 Herdr 自己的选区，Claude Code 等 TUI 的选中复制另见 `docs/current-setup.md`。
- **平台差异**：`appearance` 的选图走 PowerShell（macOS/Linux 要改用 `cp`），`win-toast` 只在 Windows 有意义；细节见各 mod 的 `RECIPE.md`。

## 6. 修改、更新与发布

日常改动发生在 `~/.config/herdr-app`（Herdr 热加载，外观面板会直接写布局和 `settings.json`）；仓库是发布快照。

现场改完后：

```bash
npm run sync              # 回同步 7 个 mod、main-equalize 布局、vercel-soft 主题、settings/keys 片段
npm run sync -- --dry-run # 预演，不写文件
npm run sync-agents       # AGENTS.md / CLAUDE.md 双向同步（改过任一份时）
npm run check-agents      # 校验两份是否一致
git diff                  # 检查：背景路径应为占位、测试夹具应脱敏、无个人路径
npm run validate
node mods/code-editor/tests/pure.test.mjs
```

提交前按第 7 节写 `CHANGELOG.md`，同步更新 `manifest.json` / `package.json` 的 `version`，再提交并打 tag（`vX.Y.Z`）。

反向应用（另一台机器或重装）：`install.ps1` / `install.sh`，再跑 `verify.ps1` / `verify.sh`。

规则细节见 `docs/updating.md`，重点：

- `sync` 不复制运行时状态（`shared.json`、`view.json`、`layouts/.state/` 等）、背景图、`VERIFY.md`、自动生成的 `.d.ts`/`jsconfig.json`；发现个人路径会中止。
- `pane-equalize`、`tabs-plus` 是上游 mod 的克隆。Herdr 升级后重新克隆上游，把本仓库的改动移植过去，更新 `mod.json` 的 `cloned_from`、文件头声明和 `NOTICE`，不要直接用上游覆盖。
- `layouts/main-equalize-style-only.json` 不同步，是手工维护的纯样式模板。
- 外观面板的 `focusLook` 存在 `shared.json`，不随 sync；要固化就写进布局的 `pane.veil` / `pane.focus.color`。

## 7. 版本与 CHANGELOG 规范

- **只在提交/发布前写**：`CHANGELOG.md` 不随日常开发逐条追加；开发过程中不改，准备提交到 GitHub 时再汇总本次要发布的变更写一条。
- **语言与格式**：中文；`## vX.Y.Z — YYYY-MM-DD`，版本从新到旧排列；文件顶部保留“只在提交前更新”的说明。
- **版本号**：
  - `X`（主版本）：不兼容的配置/布局格式变化，或需要手工迁移；
  - `Y`（次版本）：新增 mod、布局、功能或文档结构；
  - `Z`（修订）：修复、同步上游、文档修正、参数调整。
- **发布步骤**：写 `CHANGELOG.md` → 同步更新 `manifest.json` 与 `package.json` 的 `version` → 提交 → 打同名 tag `vX.Y.Z` → 推送。
- `CHANGELOG.md` 不由 `npm run sync` 生成，手工维护。

## 8. 文档同步（AGENTS.md ↔ CLAUDE.md）

- 两份文件正文必须一致；`AGENTS.md` 给 Codex、dsh 等读取，`CLAUDE.md` 给 Claude Code 读取。
- 只改一份，然后 `npm run sync-agents`：默认比较 mtime，把较新的一份写到另一份；也可 `npm run sync-agents -- --from agents` 或 `--from claude` 明确方向。
- `npm run check-agents` 比较同步区之后的正文；CI 会跑这一步，不一致会失败。
- 顶部的 `<!-- sync:start --> … <!-- sync:end -->` 块是同步说明本身，不参与正文比较；新文件缺少这个块时，以源文件的块补上。

## 9. 许可

Apache-2.0，见 `LICENSE` 和 `NOTICE`。`pane-equalize`、`tabs-plus` 是 Herdr 自带 mod 的修改版，按 Apache-2.0 分发；不要重新分发 Herdr 自带 mod、图标或 `AGENTS.md` 原文。
