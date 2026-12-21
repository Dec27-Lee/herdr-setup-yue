# 更新与发布

Herdr 会热加载 `~/.config/herdr-app`，外观面板也会直接写布局和 `settings.json`，所以**日常改动发生在现场**，仓库是发布快照。两条路径：

```text
现场 ~/.config/herdr-app  --(npm run sync)-->  仓库  --(git commit/tag)-->  GitHub
现场  <--(install.ps1 / install.sh)----------  仓库
```

## 1. 日常更新：现场 → 仓库

改完 mod、布局、主题或在「外观设置」里调完参数后，在仓库根目录执行：

```bash
npm run sync
```

默认读取 `~/.config/herdr-app`；换目录用 `--app-home <dir>`，只想看会改哪些文件用 `--dry-run`：

```bash
npm run sync -- --dry-run
npm run sync -- --app-home "D:/herdr-app"
```

改过 `AGENTS.md` 或 `CLAUDE.md` 时，再同步这两份 agent 说明：

```bash
npm run sync-agents        # 默认把较新的一份写到另一份
npm run sync-agents -- --from agents
npm run check-agents       # 只校验，不一致时退出 1
```

然后：

```bash
git diff                 # 重点看：背景路径是否变成占位、测试夹具是否已脱敏、没有个人路径
npm run validate         # JSON + JS 语法
npm run check-agents     # AGENTS.md / CLAUDE.md 是否一致
node mods/code-editor/tests/pure.test.mjs
git add -A
git commit -m "Update <what changed>"
git tag -a vX.Y.Z -m "vX.Y.Z"
git push origin main --follow-tags
```

提交前按 `AGENTS.md` 第 7 节写 `CHANGELOG.md`（中文，只在发布前汇总一次，不随日常开发逐条追加），并同步 `manifest.json` / `package.json` 的 `version`；Herdr 版本变化时再更新 `AGENTS.md` 的版本锚点。

## 2. 反向应用：仓库 → 现场

在另一台机器或重装后：

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
.\verify.ps1
```

```bash
./install.sh
./verify.sh
```

只想应用单个改动时，直接复制对应文件即可；布局和 mod 会热加载，主题不生效就切一次布局或重启 App。

## 3. `sync` 覆盖什么、不覆盖什么

| 内容 | 是否同步 | 说明 |
| --- | --- | --- |
| `mods/appearance`、`code-editor`、`ce-tab-menu`、`ce-tree-menu`、`pane-equalize`、`tabs-plus`、`win-toast` | 是 | 排除 `gpui-kit.d.ts`、`jsconfig.json`（Herdr 自动生成）和 `VERIFY.md`（含本机路径） |
| `layouts/main-equalize.json` | 是 | 根 `background.image` 自动改写为 `backgrounds/wallpaper.jpg` |
| `layouts/main-equalize-style-only.json` | 否 | 纯样式模板，手工维护；外观字段改动后如需同步，复制完整布局并删掉 `panel` 列、`toast`、`link_handlers`，tabs 改回内置 `tabs` |
| `themes/vercel-soft.json` | 是 | 其余 37 套转换主题只在本地，不发布 |
| `settings.json` | 片段 | 只取 `zoom`、`font_size`、`font_ligatures`、`terminal_line_height`、`terminal_cell_width`、`terminal_scroll_speed`、`minimum_contrast`、`appearance` |
| `keys.json` | 片段 | 只取 `global.alt-e`、`terminal.ctrl-c` |
| `data/`（含 code-editor 图片缓存）、`shared.json`、`view.json`、`window.json`、`windows.json`、`seen.json`、`installed.json`、`update-notes*`、`layouts/.state/`、`frame/` | 否 | 运行时状态，永不提交 |
| `backgrounds/` | 否 | 个人壁纸，不入库 |
| `README.md`、`RECIPE.md`、`docs/` | 否 | 仓库文档，手工维护 |

`sync` 只新增/更新文件，不删除。如果现场删除了某个文件，需要手动在仓库里删掉。

`sync` 会在写入前扫描个人路径（本机用户名、`E:\Develop_E`、`tt-design-space-ai`、Tailscale IP、邮箱等），发现泄露直接中止并打印文件与行号。

## 4. 各类 mod 的更新规则

### 自建 mod（appearance / code-editor / ce-tab-menu / ce-tree-menu / win-toast）

1. 在 `~/.config/herdr-app/mods/<name>/` 里改，Herdr 会热加载。
2. `herdr-app check` 通过、实际界面验证后，`npm run sync`。
3. 行为或用法有变化时，同步更新 `mods/<name>/RECIPE.md`（或 `README.md`）和 `CHANGELOG.md`。
4. code-editor 的 `tests/pure.test.mjs` 由 `sync` 自动把本机路径替换成 `C:\Users\test`；`VERIFY.md` 不发布。

### 衍生 mod（pane-equalize / tabs-plus）

这两个是 Herdr 自带 mod 的修改版，**Herdr 升级后不要直接用上游文件覆盖**：

1. 对比上游：查看新版自带 `mods/pane`、`mods/tabs` 与 `mod.json` 里的 `cloned_from` 版本。
2. 用 `herdr-app do mod.clone --name pane --as pane-equalize`（或 `tabs` → `tabs-plus`）拿一份新克隆。
3. 把本仓库保留的改动移植过去：
   - `pane-equalize`：pane 增减时 `layout.resize { weight: 1 }`、标题优先 `p.name` → `p.title` → 程序名、焦点跟随鼠标与 `focusLook`。
   - `tabs-plus`：`+` 右边的「文件」按钮（`layout.toggle { id: "panel" }`）；挂载 code-editor 时用 `hasMod` 隐藏自带的 Files/Changes 按钮并跳过 `syncPanel`。
4. 更新 `mod.json` 的 `cloned_from`、文件头的衍生声明、`NOTICE` 里的上游版本。
5. `herdr-app check`、实际界面验证，再 `npm run sync`。

### 主题

只发布 `themes/vercel-soft.json`。由 `dsh-opencode-palette` 转换出的其他主题属于 MIT 衍生，如要发布，需在 `THIRD_PARTY.md` 里补充上游仓库与 MIT 声明；当前策略是留在本地。

## 5. Herdr 升级检查清单

1. 记录新版本：`herdr-app --version`、`hc --version`，更新 `AGENTS.md` 与 `manifest.json` 的版本锚点。
2. `herdr-app status`，确认 `errors` 为 `[]`。
3. 七个 mod 各跑一次 `herdr-app check`。
4. 对比上游 `main` 布局、`pane`、`tabs` 是否有字段或优先级变化；`main-equalize`、`pane-equalize`、`tabs-plus` 是克隆，不会自动跟随。
5. 实际界面验证：切换布局、分栏/关闭 pane、焦点跟随、代码编辑器侧栏、页签右键菜单、Markdown 预览、Windows 通知。
6. 更新 `CHANGELOG.md`，必要时升 `manifest.json` 版本并打新 tag。

## 6. 外观面板与 `shared.json`

「外观设置」里的未选中蒙层、选中边框颜色等期望值存在 `shared.json` 的 `focusLook`，属于运行时状态，`sync` 不会带走。想把这些值固化进仓库，有两个办法：

- 写进布局的 `pane.veil` 与 `pane.focus.color`（`pane-equalize` 首次运行会从布局采纳为默认值）；
- 手动在 `docs/theme-style.md` 里记录推荐值。

本机当前的实际取值（`focusFollows=false`、`focusFollowsDelayMs=30`、`focusLook.veil=0.48`、`focusLook.color=#a8dcff` 等）记录在 [`docs/current-setup.md`](current-setup.md)。

## 7. Agent 说明同步（AGENTS.md ↔ CLAUDE.md）

- `AGENTS.md` 给 Codex、dsh 等读取；`CLAUDE.md` 给 Claude Code 读取；两份正文必须一致。
- 只改一份，然后 `npm run sync-agents`；默认比较 mtime，把较新的一份写到另一份，也可 `--from agents|claude` 明确方向。
- `npm run check-agents` 比较同步区之后的正文，CI 会执行；不一致会失败。
- 顶部 `<!-- sync:start --> … <!-- sync:end -->` 块是同步说明本身，不参与比较；目标文件缺少这个块时用源文件的块补上。

## 8. 发布策略

- 仓库只放源码 + 脚本，**不附带 zip**；需要时可在 GitHub Release 另附构建产物，并同步更新说明。
- 每次发布打 tag（`vX.Y.Z`），`CHANGELOG.md` 写清变更和验证过的 Herdr 版本。
- 本仓库是个人配置，非官方；衍生 mod 的 Apache-2.0 归属见 `NOTICE`。
