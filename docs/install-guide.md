# Herdr 完整安装与使用指南（Windows / macOS / Android / iOS）

> **这份文档是给 AI 执行者看的操作手册。** 按顺序执行，每一步都有验证命令；验证不通过时查第 8 节，不要跳过验证直接宣称完成。
>
> - 实测基线：2026-12-12，Herdr 桌面 App `0.1.21`、`herdr-core` `0.1.23`。版本会更新，安装前以 <https://releases.herdr.dev> 和 `herdr-app --version` 为准。
> - 本文所有 `<...>` 都是占位符，执行时替换成实际值，不要把示例值写进脚本。
> - 目标：在电脑上装好 Herdr，建立 SSH，配置局域网或 Tailscale，让 Android/iOS 手机或另一台电脑远程打开电脑终端，并能日常使用、改配置、排错。

---

## 0. 先理解架构（装错组件是常见失败原因）

Herdr 不是一个单独的 App，而是几个组件配合：

| 组件 | 作用 | 是否必须 |
| --- | --- | --- |
| **Herdr 桌面 App** | Windows/macOS/Linux 图形界面；管理 spaces、panes、agents、布局、主题 | 手机远程必须装 |
| **herdr-core** | 后台守护进程，真正持有 shell/PTY 会话；桌面 App、手机 App、`hc` 都通过它操作终端 | 桌面 App 安装器会自动装 |
| **hc** | core 的命令行客户端，适合脚本和调试 | 随 core 安装 |
| **Herdr TUI** | 终端里的全屏 Herdr 界面 | 可选，**不能替代桌面 App** |
| **手机 App（iOS/Android）** | 通过 SSH 连到电脑的 herdr-core；不需要 Herdr 账号，没有 Herdr 中继 | 手机远程必须装 |

数据流：

```text
手机 Herdr App
   │  SSH（22 端口，局域网或 Tailscale）
   ▼
电脑 sshd
   │
   ▼
herdr-core  ◄──  Herdr 桌面 App（本机图形界面）
   ▲
   └──  hc（本机命令行）
```

由此得到三条硬结论：

1. 手机要连上，电脑必须同时满足：**开机**、**sshd 在跑**、**herdr-core 在跑**、**桌面 App 至少启动过**（spaces 由桌面 App 管理）。
2. **TUI 的会话不会出现在桌面 App 和手机上**。只装 TUI 不能做手机远程。
3. 手机端操作的是电脑上真实运行的终端，不是云端副本；电脑关机/休眠，手机就断。

---

## 1. 准备清单

执行前逐项确认：

- [ ] 电脑：Windows 10/11、macOS 12+、或主流 Linux（x86_64/arm64）。
- [ ] 手机：Android 10+ 或 iOS 16+（以应用商店要求为准）。
- [ ] 网络：手机和电脑在同一局域网，或都接入 Tailscale（跨网络推荐）。
- [ ] 电脑有管理员权限（装 OpenSSH Server、可能装 Tailscale）。
- [ ] 知道电脑的登录用户名和密码（Windows 是登录密码，不是 PIN）。
- [ ] 公司设备：已确认 IT 政策允许开启 SSH、安装 Tailscale 等第三方组网工具。

---

## 2. 电脑端安装 Herdr

### 2.1 Windows（桌面 App）

在普通 PowerShell 中执行（不需要管理员）：

```powershell
powershell -c "irm https://releases.herdr.dev/app/install.ps1 | iex"
```

默认安装位置：

- 桌面 App：`%LOCALAPPDATA%\Programs\herdr-app`
- core：`%LOCALAPPDATA%\Programs\herdr-core`
- 会创建开始菜单项，并把 `herdr-app`、`hc` 加入 PATH（新开终端才生效）。

c
验证：

```powershell
herdr-app --version
herdr-app status
hc --version
```

- `herdr-app status` 应输出当前 layout 和 `errors: []`。
- 如果提示找不到命令：关闭并重开 PowerShell；仍不行则把 `%LOCALAPPDATA%\Programs\herdr-app` 和 `%LOCALAPPDATA%\Programs\herdr-core` 加入用户 PATH。

**安装脚本卡住/下载失败**（实测遇到过）：脚本在下载 `app.tar.gz` 时可能长时间无进度。处理顺序：

1. 确认网络能访问 `releases.herdr.dev`；公司代理/证书拦截时，用 `curl.exe --ssl-no-revoke` 手动下载安装包。
2. 从 release 页下载对应 `windows-x86_64` 的 App 和 core 压缩包，校验 SHA-256 后解压到上面的默认目录。
3. 重新执行安装脚本或手动补开始菜单快捷方式。

### 2.2 macOS（桌面 App）

方式 A：脚本安装（推荐，不需要 sudo）：

```bash
curl -fsSL https://releases.herdr.dev/app/install.sh | sh
```

安装位置：

- `~/Applications/Herdr.app`
- `~/.local/bin/herdr-app`
- `herdr-core`、`hc` 也在 `~/.local/bin`

方式 B：DMG：

```text
https://releases.herdr.dev/app/Herdr.dmg
```

下载后把 `Herdr.app` 拖到「应用程序」。首次打开若被 Gatekeeper 拦截：系统设置 → 隐私与安全性 → 「仍要打开」。

验证：

```bash
herdr-app --version
herdr-app status
hc --version
```

如果 `~/.local/bin` 不在 PATH，把这一行加进 `~/.zshrc` 或 `~/.bash_profile`：

```bash
export PATH="$HOME/.local/bin:$PATH"
```

### 2.3 Linux（桌面 App）

```bash
curl -fsSL https://releases.herdr.dev/app/install.sh | sh
```

安装位置：

- `~/.local/share/herdr-app`
- `~/.local/bin/herdr-app`
- 会创建 `.desktop` 条目

不需要 sudo。无头服务器没有桌面环境，只能装 TUI，但 TUI 不能给手机用。

验证：

```bash
herdr-app --version
herdr-app status
```

### 2.4 TUI（可选，仅本地终端使用）

TUI 是独立界面，**和桌面 App、手机不共享会话**。只在你明确需要终端内全屏界面时安装。

macOS / Linux：

```bash
curl -fsSL https://herdr.dev/install.sh | sh
```

Windows：

```powershell
powershell -ExecutionPolicy Bypass -c "irm https://herdr.dev/install.ps1 | iex"
```

可选包管理器：

```bash
brew install herdr          # macOS
mise use -g herdr           # 跨平台
```

---

## 3. 建立 SSH

手机 Herdr（以及另一台电脑上的 Herdr）通过标准 SSH 连电脑，所以电脑必须先有 SSH 服务端。Windows、macOS、Linux 三套做法不同，按电脑系统选一节执行；手机公钥写入见 3.5，电脑 ↔ 电脑的免密配置见 3.6。

### 3.1 Windows：安装并启动 OpenSSH Server

先检查是否已安装：

```powershell
Get-Service sshd
Test-Path "$env:WINDIR\System32\OpenSSH\sshd.exe"
```

没有则用**管理员 PowerShell**安装：

```powershell
Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0
```

启动并设为开机自启：

```powershell
Start-Service sshd
Set-Service -Name sshd -StartupType Automatic
```

检查防火墙（安装器通常会自动创建 `OpenSSH-Server-In-TCP` 规则）：

```powershell
Get-NetFirewallRule -DisplayName '*OpenSSH*' |
  Select-Object DisplayName, Enabled, Direction, Action
```

没有规则时手动创建：

```powershell
New-NetFirewallRule `
  -Name sshd `
  -DisplayName 'OpenSSH Server (sshd)' `
  -Enabled True `
  -Direction Inbound `
  -Protocol TCP `
  -Action Allow `
  -LocalPort 22
```

检查 22 端口是否在监听：

```powershell
Get-NetTCPConnection -LocalPort 22 -State Listen
```

本机测试（会提示输入 Windows 登录密码）：

```powershell
ssh <Windows用户名>@localhost
```

用户名用 `whoami` 输出的短名（`<域或机器名>\<用户名>` 中的后半段）。注意：**Windows 登录密码不是 PIN**；微软账户要用微软账户密码。

### 3.2 Windows：把手机公钥写入正确位置

Windows OpenSSH 有两个授权文件，选错是「This phone needs a key」最常见的原因：

| 当前 Windows 用户是否在 Administrators 组 | 应写入的文件 |
| --- | --- |
| 是 | `C:\ProgramData\ssh\administrators_authorized_keys` |
| 否 | `%USERPROFILE%\.ssh\authorized_keys` |

判断方法：

```powershell
whoami /groups | findstr /i "S-1-5-32-544"
```

有输出（命中 Administrators）就用管理员组文件；没有输出就用普通用户文件。

**管理员组写法**（必须在管理员 PowerShell 中执行）：

```powershell
$key  = '<手机公钥>'
$file = "$env:ProgramData\ssh\administrators_authorized_keys"

New-Item -ItemType Directory -Force (Split-Path $file) | Out-Null
[IO.File]::AppendAllText(
  $file,
  $key + "`r`n",
  (New-Object System.Text.UTF8Encoding($false))
)

icacls $file /inheritance:r
icacls $file /setowner '*S-1-5-32-544'
icacls $file /grant:r '*S-1-5-32-544:F' '*S-1-5-18:F'
```

要求的 ACL 只有两项：

- `NT AUTHORITY\SYSTEM:(F)`
- `BUILTIN\Administrators:(F)`

**普通用户写法**：

```powershell
$dir = "$env:USERPROFILE\.ssh"
$key = '<手机公钥>'

New-Item -ItemType Directory -Force $dir | Out-Null
[IO.File]::AppendAllText(
  "$dir\authorized_keys",
  $key + "`r`n",
  (New-Object System.Text.UTF8Encoding($false))
)

icacls "$dir\authorized_keys" /inheritance:r
icacls "$dir\authorized_keys" /grant:r "$env:USERNAME:F"
```

注意：

- 公钥必须是一整行，不能换行、不能带多余引号。
- 不要用 `Add-Content -Encoding utf8`：Windows PowerShell 5.1 会加 BOM，OpenSSH 可能读不到。用上面的 `[IO.File]::AppendAllText` 写无 BOM UTF-8。
- 改完重启 sshd：`Restart-Service sshd`。
- 查看当前生效的授权文件配置：`sshd -T | Select-String AuthorizedKeysFile`。

### 3.3 macOS：开启远程登录

图形界面：系统设置 → 通用 → 共享 → 远程登录，打开并允许目标用户。

命令行（可能被系统权限拦截，失败就用图形界面）：

```bash
sudo systemsetup -setremotelogin on
```

写入手机公钥：

```bash
mkdir -p ~/.ssh
chmod 700 ~/.ssh
echo '<手机公钥>' >> ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys
```

防火墙：系统设置 → 网络 → 防火墙 → 选项，确保没有阻止 sshd。

测试：

```bash
ssh <mac用户名>@localhost
```

### 3.4 Linux：安装 openssh-server

Debian / Ubuntu：

```bash
sudo apt update
sudo apt install -y openssh-server
sudo systemctl enable --now ssh
```

RHEL / Fedora：

```bash
sudo dnf install -y openssh-server
sudo systemctl enable --now sshd
```

写入手机公钥：

```bash
mkdir -p ~/.ssh
chmod 700 ~/.ssh
echo '<手机公钥>' >> ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys
```

防火墙：

```bash
sudo ufw allow 22/tcp
# 或
sudo firewall-cmd --add-service=ssh --permanent
sudo firewall-cmd --reload
```

测试：

```bash
ssh <Linux用户名>@localhost
```

### 3.5 手机公钥从哪里来

手机 Herdr 第一次连接时会提示 **“This phone needs a key”**，此时有两个选择：

1. **Copy phone's public key**：复制手机公钥，回到电脑按 3.2/3.3/3.4 写入。推荐，可控。
2. **Sign in once**：在手机输入一次电脑登录密码，Herdr 自动把手机公钥加到电脑。需要 SSH 允许密码登录；Windows 微软账户要注意用账户密码而不是 PIN。

也可以让电脑生成密钥对，把私钥导入手机，但步骤更多，不推荐作为首选。

验证公钥是否生效（在电脑上执行）：

```bash
ssh -o BatchMode=yes -o PreferredAuthentications=publickey <用户名>@<电脑IP> echo ok
```

- 返回 0：公钥可用。
- 返回 `Permission denied (publickey...)`：sshd 正常，但 key 没生效，回到 3.2/3.3/3.4 检查文件路径、ACL、用户名。

### 3.6 电脑 → 电脑：另一台电脑免密 SSH（Herdr 远程机器）

Herdr 桌面端也能把**另一台电脑**添加为远程机器：在 A 电脑的 Herdr 里连上 B 电脑，A 就能操作 B 上的 herdr-core 和终端。底层和手机一样是标准 SSH，区别只是「公钥来自 A 电脑」而不是手机。B 若是 Windows，注意本节列出的三个坑；B 是 macOS/Linux 时按 3.3/3.4 写公钥即可。

整体流程（A = 发起方电脑，B = 被控方电脑）：

1. **在 A 上准备公钥**。Herdr/hc 与普通 `ssh` 共用当前用户的密钥：已有 `~/.ssh/id_rsa` / `id_ed25519` 就直接读同名 `.pub`，不要重复生成；没有就生成一对（一路回车）：
   ```bash
   ssh-keygen -t ed25519
   cat ~/.ssh/id_ed25519.pub                    # macOS / Linux
   type %USERPROFILE%\.ssh\id_ed25519.pub       # Windows cmd
   ```
2. **把 A 的公钥写到 B 的正确文件**。判断规则与手机完全相同（3.2）：B 的登录账户在 Windows Administrators 组 → `C:\ProgramData\ssh\administrators_authorized_keys`；Windows 普通用户 → `%USERPROFILE%\.ssh\authorized_keys`；macOS/Linux → `~/.ssh/authorized_keys`。
3. **先单独验证 SSH 免密，再接 Herdr**。在 A 上执行：
   ```bash
   ssh -o BatchMode=yes -o PreferredAuthentications=publickey <B用户名>@<B的IP> echo ok
   ```
   返回 `ok` 才算公钥生效。`BatchMode=yes` 会关闭密码回退，所以它能证明是「免密」而不是「密码也能进」；`Permission denied (publickey...)` 说明 key 没落到 sshd 真正读取的文件，按 3.2 / 8.2 排查。

**Windows 被控端三个关键点**：

- **先确认账户组，再用 sshd 确认生效的授权文件**。普通（不提权）PowerShell 就能跑：
  ```powershell
  whoami /groups | findstr /i "S-1-5-32-544"
  net user $env:USERNAME
  ```
  `whoami` 有输出即属于管理员组（未提权时显示 `Group used for deny only` 是正常的 UAC 过滤结果，不影响判断）；`net user` 的 `Local Group Memberships` 里含 `*Administrators` 可交叉确认。然后让 sshd 自己回答「该用户实际读哪个文件」——必须带 `-C user=`，否则 `Match` 块不参与计算：
  ```powershell
  & "$env:WINDIR\System32\OpenSSH\sshd.exe" -T -C ("user=" + $env:USERNAME) |
    Select-String 'authorizedkeysfile|pubkeyauthentication|passwordauthentication'
  ```
  看到 `authorizedkeysfile __PROGRAMDATA__/ssh/administrators_authorized_keys` 就说明必须写管理员组文件，写个人 `.ssh\authorized_keys` 不会生效。
- **`administrators_authorized_keys` 默认只有 Administrators/SYSTEM 能访问**，不提权的进程连读取都会 `Access denied`，`Add-Content` 必然失败。追加和改 ACL 都要在提权进程里做；从当前会话拉起并等待它结束（会弹 UAC，需要有人点「是」）：
  ```powershell
  Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList `
    '-NoProfile','-ExecutionPolicy','Bypass','-File','<脚本路径>.ps1'
  ```
  提权脚本里追加公钥 + 收紧 ACL，**不覆盖已有内容、可重复执行**：
  ```powershell
  $f = "$env:ProgramData\ssh\administrators_authorized_keys"
  $k = '<A的公钥整行>'
  if (-not (Test-Path $f)) { New-Item -ItemType File -Path $f -Force | Out-Null }
  if (-not (Select-String -Path $f -SimpleMatch $k -Quiet)) {
      $bytes = [IO.File]::ReadAllBytes($f)
      $prefix = ''
      if ($bytes.Length -gt 0 -and $bytes[-1] -ne 10) { $prefix = "`r`n" }
      [IO.File]::AppendAllText($f, $prefix + $k + "`r`n", [Text.Encoding]::ASCII)
  }
  icacls $f /inheritance:r
  icacls $f /setowner '*S-1-5-32-544'
  icacls $f /grant:r '*S-1-5-32-544:F' '*S-1-5-18:F'
  ```
  - 用 ASCII 或无 BOM 方式追加，不要 `Add-Content -Encoding utf8`（Windows PowerShell 5.1 会加 BOM）。
  - 原文件末尾没有换行时先补一个换行，否则新公钥会粘在上一行尾部。
  - 最终 ACL 只允许 `NT AUTHORITY\SYSTEM:(F)` 和 `BUILTIN\Administrators:(F)`；多出任何一条，sshd 会静默忽略整个文件。
- **只改 authorized_keys 不需要重启 sshd**（只有改过 `sshd_config` 才需要 `Restart-Service sshd`）。改完直接回到第 3 步从 A 实测；本机侧顺手复验 `Get-Service sshd`、上面的 `sshd -T -C` 输出、文件行数和 `icacls` 结果。

**接进 Herdr**：B 上不需要手工安装 herdr / herdr-core / hc。在 A 上添加远程机器（命令行等价的 `hc machine add --install`）时，会把 `hc` 自动复制到 B 并通过 SSH 拉起，前提就是第 3 步的免密 SSH 已经通。Host 填 B 的地址（两台电脑登录同一 Tailscale 账号就用 `100.x.y.z`），用户名填 B 的登录账户，认证选密钥。

**别混淆两组密钥**：首次连接确认的 host key 指纹属于 B 的**主机密钥**（防中间人）；授权文件里放的是 A 的**用户公钥**（`~/.ssh/*.pub`，用来证明 A 的身份）。两者不是一回事。

**方向独立**：A 能登录 B 不代表 B 能登录 A。需要双向就两边各做一次；只配一个方向（例如只让笔记本控制台式机）也完全可用。配好后不要顺手关闭 B 的密码登录，先留密码兜底，确认公钥长期可用后再按第 9 节收紧。

**远程终端粘贴图片（最容易卡住的一步）**：在 A 的 Herdr 里操作 B 的终端时，粘贴图片必须走 Herdr 的 `terminal.paste_image`，在 A 上按 `Ctrl+V`：Herdr 会把图片复制到 B 并粘贴文件路径，Claude Code 再把它当图片附件读取。B 的系统剪贴板里自始至终没有图片，所以 B 上的程序读剪贴板一定会提示「没有图片」，这是设计而非故障。

在 A 上要能一次粘文本、一次粘图片，需要两处配置：

1. Herdr `keys.json`：`"ctrl-v": "terminal.paste_image"`（本仓库 `fragments/keys-fragment.json` 已含）。
2. Claude Code `~/.claude/keybindings.json`：Chat 上下文加 `"ctrl+v": "chat:imagePaste"`。**Windows 上必须加**——Claude Code 在 Windows 的图片粘贴默认是 `Alt+V`，不重绑的话本机 `Ctrl+V` 没反应；macOS/Linux 默认就是 `Ctrl+V`，不用改。改完要新开 Claude Code 会话。

完整机制、平台差异和验证步骤见 §6.5.7；出现「Alt+V 提示没有图片」「Ctrl+V 没反应」时的排查见第 8 节排错表。

---

## 4. 组网：局域网或 Tailscale

### 4.1 同一局域网（最简单）

获取电脑的局域网 IP：

- Windows：`ipconfig`，看当前网卡的 IPv4 地址。
- macOS：`ipconfig getifaddr en0`。
- Linux：`hostname -I`。

手机和电脑连同一个 Wi-Fi，手机端填 `<电脑局域网IP>:22`。

限制：手机离开这个 Wi-Fi 就连不上。

### 4.2 Tailscale（跨网络推荐）

原理：Tailscale 用 WireGuard 组网。电脑和手机登录**同一个 Tailscale 账号**，各自得到一个 `100.x.y.z` 地址；之后不管手机在哪个网络，都能访问电脑的这个地址，不需要公网 IP、不需要端口映射。

安装：

| 系统 | 方式 |
| --- | --- |
| Windows | 下载 <https://tailscale.com/download/windows>，安装后登录 |
| macOS | App Store 搜 Tailscale，或官网下载；登录 |
| Linux | `curl -fsSL https://tailscale.com/install.sh \| sh` 然后 `sudo tailscale up` |
| Android | Google Play 搜 Tailscale；登录同一账号；开启 VPN |
| iOS | App Store 搜 Tailscale；登录同一账号；开启 VPN |

获取电脑的 Tailscale IP：

```bash
tailscale ip -4
```

输出形如 `100.x.y.z`。手机端就用这个地址。

验证：

```bash
tailscale status
tailscale ping <手机 Tailscale IP>
```

注意事项：

- **Android 同时只能开一个 VPN**。Tailscale 会占用 VPN 槽，和公司 VPN 不能同时开；需要切换。
- 电脑休眠/关机就断。插电时把电源计划设为不睡眠，或接受需要时远程唤醒。
- 公司网络可能限制 UDP 或屏蔽 Tailscale；先确认合规，再决定是否使用。
- 不要把 SSH 的 22 端口映射到公网来替代 Tailscale。

### 4.3 公司 VPN / 其他组网

如果手机能通过公司 VPN 路由到电脑的内网 IP，也可以直接用内网 IP，不必装 Tailscale。前提是公司允许，且手机 VPN 和 Tailscale 不冲突。

---

## 5. 手机端安装与连接

### 5.1 安装

- **iOS**：App Store 搜索 `Herdr`，或打开 <https://apps.apple.com/app/id6828898364>。
- **Android**：Google Play 搜索 `Herdr`，或打开 <https://play.google.com/store/apps/details?id=dev.herdr.app>。没有 Google Play 时从可信 APK 源安装，安装前核对包名和签名来源。

手机 Herdr 不需要 Herdr 账号；连接信息保存在手机本地（以 App 当前说明为准）。

### 5.2 添加电脑

1. 确认手机和电脑在同一局域网，或手机 Tailscale 已连接。
2. 打开 Herdr → **Add machine / 添加机器**。
3. 填写：

   | 字段 | 值 |
   | --- | --- |
   | Name | 自定义，如 `我的电脑` |
   | Host | `<电脑局域网IP>` 或 `<Tailscale IP>` |
   | Port | `22`（改过 SSH 端口则填新端口） |
   | Username | `<电脑用户名>` |
   | Authentication | 密钥（推荐）或密码 |

4. 首次连接会显示 host key 指纹，确认后继续。想核对可在电脑执行 `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`（路径因系统而异）。
5. 若提示 **“This phone needs a key”**：按 3.5 处理。
6. 成功后应看到 Spaces / Agents 列表；打开一个 space 能看到终端。

### 5.3 手机端常用操作

- 查看 agent 状态：working / needs you / done / idle（以当前版本为准）。
- 打开真实终端输入命令；用 App 的按键条发送 Ctrl、Esc、Tab、方向键。
- 语音输入、截图、通知等能力以当前版本为准。
- 切回前台通常会自动重连；连不上按第 8 节排查。

---

## 6. 日常使用

### 6.1 电脑端

1. 启动 Herdr App。
2. **Open a space**，选择项目目录。
3. 在 pane 里运行 `claude`、`codex` 等命令。
4. 侧栏 Agents 会显示各终端里 agent 的状态。
5. 可以拆 pane、开 tab；每个 pane 是独立 shell。

关于会话生命周期：

- 关闭 Herdr App 窗口**不会**杀掉 core 里正在运行的终端；重新打开 App 还能接上。
- **重启电脑后不会恢复**之前运行的进程，需要重新打开 space 和命令。

### 6.2 手机端

打开 App → 选电脑 → 选 space → 选 agent/pane。手机看到的是电脑上真实运行的终端，可以直接发消息、看输出、处理需要你确认的步骤。

### 6.3 hc CLI（脚本和调试）

`hc` 是 core 的命令行客户端。子命令随版本变化，以 `hc --help` 为准。常见用法：

```bash
hc --help
hc ls                    # 列出终端
hc attach <id>           # 接入某个终端
hc send <id> "<text>"    # 发送文本
hc keys <id> enter       # 发送按键
hc read <id>             # 读取输出
hc wait <id>             # 等待状态变化
```

### 6.4 配置文件

配置目录：

- Windows：`%USERPROFILE%\.config\herdr-app`
- macOS / Linux：`~/.config/herdr-app`

目录内容：

| 路径 | 用途 |
| --- | --- |
| `settings.json` | 全局设置 |
| `layouts/*.json` | 布局；当前生效的 layout 用 `herdr-app status` 查看 |
| `themes/*.json` | 主题 |
| `mods/` | mod |
| `AGENTS.md` | 官方配置说明，内容很全，可以让 AI 直接读 |

常用 layout 字段：

- `theme`：主题名
- `window_blur`：布尔值
- `terminal_opacity`：0–1
- `colors.canvas` / `colors.background` / `colors.chrome`（8 位带 alpha 只在这种 `colors` 和节点 `background` 上有效，主题文件只收 6 位）
- `font`、`font_size`、`font_weight`
- pane 的 `gap`、`radius`、`background`、`border`、`focus`（聚焦时替换边框）、`veil`（未聚焦 pane 盖主题底色的蒙层，0–1）
- 0.1.21 新增：pane 的 `corners`（真正的圆角裁剪，要求 tab 块是不透明纯色背景、pane 帧不能同时用 `radius`）、`focus_lone`（只有一个 pane 时是否也画聚焦线，默认 true）、`header.program_background`（标题栏按程序底色染色）

常用 theme 字段：

- `background`、`foreground`、`selection`、`cursor`、`ansi`（16 个颜色）
- 可选 `colors` 覆盖 UI 色
- `background` 必须是 6 位 `#rrggbb`，**不接受带 alpha 的 8 位值**（会报 `not #rrggbb`）

修改后的生效方式：

- layout 一般热加载。
- 主题如果报错或不生效，先换一个新的主题文件名，或重启 App（实测存在缓存）。
- 每次改完用 `herdr-app status` 看 `errors` 是否为空。

### 6.5 本机定制案例：均分分栏、pane 会话名、主题集、背景图与外观面板、焦点跟随鼠标、复制快捷键

> 以下内容在 Herdr App `0.1.21` / herdr-core `0.1.23` 上验证。全部通过文件驱动，改完用 `herdr-app status` 确认 `errors` 为空。
> 自定义布局 `main-equalize` 克隆自 `0.1.18` 的 `main`；`0.1.21` 自带 `main` 已改用 `sheet-side` / `sheet-tabs` / `sheet-pane`（左右各 8px 留白、底部 `work-bottom` 条），克隆不会自动跟随上游，升级后需要手工对比移植。

#### 6.5.1 分栏后所有 pane 自动等宽

**背景**：Herdr 没有这个开关。`pane.split` 只把**被分割的那个 pane** 一分为二，其余不变，所以 pane 越多越不均匀。tab 内每个 pane 的宽度是 `size.weight`，存在 core 的文档里（Windows：`%LOCALAPPDATA%\herdr-core\default\docs.json`），可以用 `layout.resize --weight` 直接改。

**步骤**：

1. 克隆自带的 pane header mod（自带 mod 和布局是只读的，升级会整份替换）：
   ```bash
   herdr-app do mod.clone '{"name":"pane","as":"pane-equalize"}'
   ```
2. 克隆布局并切换（克隆会复制外观和点击状态）：
   ```bash
   herdr-app do layout.clone '{"name":"main","as":"main-equalize"}'
   ```
3. 编辑 `~/.config/herdr-app/layouts/main-equalize.json`，把 tab 块 header 的 `"mod": "pane"` 改成 `"mod": "pane-equalize"`。
4. 在 `~/.config/herdr-app/mods/pane-equalize/main.js` 的 import 里补上 `spaces, checking, window`，并加入检查逻辑（每个 pane header 各有一份副本，模块作用域的状态由所有副本共享）：

   ```js
   const paneSeen = {}; // tab id -> 该 tab 的 pane ids

   function equalize() {
     if (window()?.visible === false) return; // 隐藏时不做，恢复可见后会补一次
     const byTab = {};
     for (const p of panes()) (byTab[p.tab] ??= []).push(p.pane);
     const space = spaces().find((s) => s.active);
     const tab = space?.tabs.find((t) => t.active);
     for (const [tabId, list] of Object.entries(byTab)) {
       const sig = list.join(",");
       const prev = paneSeen[tabId];
       paneSeen[tabId] = sig;
       if (prev === undefined || prev === sig) continue; // 首次只记录，或没变化
       if (tabId !== tab?.id || list.length < 2) continue; // 只处理当前 tab
       for (const id of list) run("layout.resize", { id, weight: 1 });
     }
   }
   ```

   在 `init` 里启动（`checking()` 期间不启动，避免检查环境跑定时器）：

   ```js
   init(_props, cx) {
     this.hovered = false;
     if (checking()) return;
     cx.timer.every(500, () => equalize());
   }
   ```

5. 验证：
   ```bash
   herdr-app check ~/.config/herdr-app/mods/pane-equalize
   herdr-app status
   ```
   `check` 应输出 `check passed`。然后在 tab 里 split：1 秒内所有 pane 终端列数相同（读 `%LOCALAPPDATA%\herdr-core\default\terminals.json` 的 `cols`，或直接看界面）。

**行为与限制**：

- 只在当前 tab 的 pane **增减**时触发；手动拖边框、交换 pane 不改变集合，不会触发也不会被覆盖。
- 关闭 pane 时也会重新均分剩余 pane。
- mod 首次加载/重载只记录现状，不会打乱已有布局。
- `main-equalize` 是克隆布局，Herdr 升级不会替你更新它；上游改过 `main` 时需要手工对比移植。

#### 6.5.2 pane 标题显示 Claude Code 会话名

自带 header 的命名优先级是「agent 程序 → 显示程序名」，所以多个 Claude Code pane 全叫 “Claude Code”。Claude Code 会把会话摘要写进终端标题（`panes()[i].title`）。把优先级改成“手动命名 > 终端标题 > 程序名”：

```js
const name = p.name || p.title
  || ((p.program?.agent || p.program?.shell) && p.program.name)
  || p.program?.name || "shell";
```

- `p.name`：`pane.rename` 起的名字，最高优先。
- `p.title`：程序设置的终端标题（Claude Code 的会话名）。
- 保存即热加载；`herdr-app check` 通过后看界面。Claude Code 还没生成摘要时可能短暂显示空或程序名。
- **0.1.21 的上游 `pane` 把优先级改成了「程序名先于终端标题」**，直接沿用新版会自动变回 “Claude Code”；`pane-equalize` 刻意保留「终端标题优先」，升级后不要把这个顺序改回去。

#### 6.5.3 主题：从 dsh-opencode-palette 的 38 套转换

**先理解边界**：

- dsh 是 Web(DOM) 渲染，插件把 opencode 主题的语义色（`markdownHeading` / `markdownStrong` / `markdownEmph` / `markdownLink` / `codeBlockBg` / `syntax*` …）映射成 CSS 变量 `--dsw-alias-*`，所以正文能按 Markdown 语法分别上色。
- Herdr 的终端是 Ghostty，正文是程序输出的字符 + ANSI 颜色，**没有语义 token**。Herdr 主题只能控制 `background`、`foreground`、`cursor`、`selection`、`ansi[16]` 和 UI 色。结论：能换皮肤，不能给正文按语法着色（那由终端里的程序自己决定）。

**数据源**：GitHub 仓库 <https://github.com/FeatherHunter/dsh-opencode-palette>（npm 包名 `dsh-opencode-palette`）。主题定义在包内 `lib/client.js` 的 `THEMES` 注册表里（共 37 套有颜色；第 38 个 `system` 是“跟随系统”，没有颜色，跳过）。不需要安装 dsh，直接 `npm pack dsh-opencode-palette` 解开压缩包，或用 `npm i dsh-opencode-palette` 后读 `node_modules/dsh-opencode-palette/lib/client.js` 即可。

**转换规则**（按下列规则自写脚本即可，无需现成工具）：

- 每套主题是一个 opencode 主题对象：`defs`（颜色常量表）+ `theme`（语义键 → `{dark, light}` 引用）。
- 取每套的 dark 半边；`ansi[0..7]` 优先用主题 `defs` 里的 `darkRed/darkGreen/darkYellow/darkCyan/darkPurple/...`，缺的用 `error/success/warning/info/secondary/accent` 补；`ansi[8..15]` 取亮色（背景偏亮时取暗色）。
- UI 色由 `background / backgroundPanel / backgroundElement / border / text / primary` 派生；`selection = mix(panel, primary)`、`cursor = primary`。
- 文件名取同一个文件里的 `THEME_ZH` / `THEME_EN` 两张表：有中文名的用 `中文名-英文名.json`，没有中文名的直接用英文名（37 套里 24 套带中文名、13 套是纯英文名，如 `AMOLED.json`、`One Dark.json`）。
- 同一文件里还有 25 套 IP 预置（一行一个 `colors` 对象），如需转换可另写映射。

**生成与验证**：

1. 脚本输出目录指向 `~/.config/herdr-app/themes`（建议先输出到临时目录核对 JSON）。本机转换出 37 套，加上自带的 `atom-one-dark`、布局专属的 `win98` 和在用的 `vercel-soft` 共 40 个；装好后按下面的数量限制把不用的归档，顶层留 20 个左右。
2. `herdr-app status` 看 `errors`；`herdr-app do app.theme --name "<主题名>"` 切换验证；再用 `app.theme --name "<原主题>"` 切回。

**限制**：只影响 Herdr 界面和终端里的 ANSI 索引色；程序用 256 色/真彩色的部分不变。主题里所有颜色必须是 6 位 `#rrggbb`（不支持 alpha）。

**主题数量与设置面板（0.1.21 实测）**：内置 Settings 的 Look 页会把每个主题画成一张色卡，并且对**每个主题**都调用一次 `layouts()`；顶层主题太多时，整页渲染会超过 Herdr 的 JS 执行预算，被 QuickJS 中断，面板弹出 `This view could not be re-rendered … interrupted`（只留错误条，或停在旧版本）。实测 `themes/` 顶层 20 个文件（加 4 个内置 preset 共 24 个主题）正常，25 个文件起开始报错，30/40 个必现。处理：

- 把不用的主题移进子目录（如 `themes/archive/`）。`themes()` 只读顶层 `*.json`，子目录不计入；顶层保持 20 个左右即可。
- 合并色系时同一色系留一个代表（如 Catppuccin 三个变体留一个、One Dark / atom-one-dark / One Dark Pro 留一个），需要时再把文件移回顶层。
- 日常切主题用外观设置面板（`appearance` mod）。它自己 `readdir` 主题目录，不调用 `layouts()`，顶层 40 个也能正常打开。

#### 6.5.4 背景图与外观设置面板

**能做到什么**：窗口最底层铺一张图片（类似 VSCode 背景插件），侧栏、标签栏、状态栏和终端区域按各自的不透明度透出；再配一个面板（命令面板搜「外观设置」），集中调主题、背景、终端参数和布局尺寸。

**背景的层级**（理解了这层，三个滑块就不会互相打架）。从下到上：

1. 布局根节点 `background: { "image": "backgrounds/wallpaper-xxx.jpg", "fit": "cover" }`——图片本身。路径相对 appHome（`~/.config/herdr-app`），不是用户 home。
2. 根节点 `colors`——只有 `chrome`（侧栏、标签栏、状态栏）写成带 alpha 的 8 位色跟随透图；`surface / popover / raised`（Settings、外观面板、菜单、toast 的底色）保持 6 位不透明，否则弹窗会看不清；`canvas` 写 `#00000000`；`background` 保持不透明（终端文字背后的底色交给 `terminal_opacity`）。
3. `work-body` 的 `background`——一块垫在所有 pane 下面的遮罩，压暗整个工作区。卡片间隙只有这一层，所以间隙的明暗变化看起来最明显；它也会透过半透明的卡片影响终端区（被卡片和终端背景削弱）。
4. tab 块里的 `pane.background`——pane 卡片自己的颜色；写成 8 位 hex 时它的 alpha 就是「卡片不透明度」，0% 时终端区域完全露出图片。
5. 根节点的 `terminal_opacity`（0..1）——终端文字背后，主题底色透出多少。

**三个滑块（面板里全部 5% 一档）**：

| 面板项 | 写入 | 作用 |
| --- | --- | --- |
| 透明度（xx% 透） | 根 `terminal_opacity` | 终端文字背后的主题底色透出；数值越大越透明 |
| 卡片不透明度 | `pane.background` 的 alpha | **终端区透图的主控**；0% = 纯图，100% = 不透明卡片 |
| 画布遮罩 | `work-body` 的 `background` alpha | 垫在全部 pane 下面压暗工作区底图；间隙里最明显，也会透过半透明卡片影响终端区 |

终端区透出 ≈ (1 − 卡片不透明度) × (1 − 遮罩) × `terminal_opacity`；卡片间隙透出 ≈ (1 − 遮罩)。例如卡片 10%、遮罩 65%、`terminal_opacity` 0.65 → 终端区约透 20% 的图，间隙约 35%。

**为什么不能把终端区域从遮罩里「扣出来」**：遮罩是节点的一个背景色，节点没有裁剪/挖洞能力，遮罩必然铺满整个 `work-body`。所以想「间隙暗、终端亮」，只能把遮罩压低，再用卡片不透明度去调终端区——没有只作用于间隙的开关。

**换图必须重载布局**：Herdr 只在布局加载时读取图片文件；换图后要切到别的布局再切回（面板会自动做一次 `layout.switch` 往返）。只调三个滑块不需要重载，直接热更新。

**面板实现要点**（想自己复刻 mod 时）：

- `mods/appearance/mod.json`：`place: "none"`，`overlay` 920×820，`palette` 里加一项走 `mod.open`，命令面板即可搜到「外观设置」。
- 左侧导航 + 右侧整页滚动：滚动容器必须 `flex_1().min_h(0)`（flex 里缺 `min_h(0)` 高度会算成 0，滚不动），`ScrollHandle` + `track_scroll`；导航点击只调 `scroll.scroll_to_item(index)` 做快捷定位，页面本身始终可滚。
- 写文件用 `readTextFile` → 改整棵布局树 → `writeTextFile(path, text, expected)`（expected 传原文，避免覆盖外部改动）；写完后在 300ms 定时器里用**新的 cx** 再 `notify()` 一次（`await` 之后的 cx 可能失效，界面会停在旧值）。
- 找节点：`paneFrame(tree)` 递归找 `content.pane`；`work-body`、`sidebar` 按 `id` 找。
- 选图：`pickFiles()` → PowerShell `Copy-Item` 复制到 `~/.config/herdr-app/backgrounds/`（非 Windows 换成 `cp`）→ 写布局。
- 主题：`run("app.theme", { name })`，800ms 后按新主题重新推导 `colors` 的 alpha（否则会保留旧主题的色相）；推导时只给 `chrome` 写透明 alpha，`surface`/`popover`/`raised` 写回不透明；`background` 始终写成不透明，终端区的透图只由 `terminal_opacity` 控制。

**限制与注意**：

- 图片只在布局加载时读入，换图必须重载布局。
- 主题文件仍是 6 位 `#rrggbb`；8 位带 alpha 只能写在布局的 `colors` 和节点 `background` 上。
- pane 卡片外观是全窗口一份（tab 块只有一个 `pane` 配置），不能给单个 pane 单独设透明度。
- 验证：`herdr-app check ~/.config/herdr-app/mods/appearance` 应输出 `check passed`，然后 `herdr-app do mod.open --name appearance` 或命令面板打开面板。

#### 6.5.5 焦点跟随鼠标（Focus follows mouse）

**效果**：鼠标停在哪个 pane，键盘焦点就切到哪个，焦点边框（`focus` 色）跟着移动，多 pane 切换不用先点一下。iTerm2 / kitty 的对应模式叫 focus follows mouse。Herdr 0.1.21 仍没有内置该功能，由 `pane-equalize` 实现（外观设置 → 交互 里开关与调参）。

**命中规则**：

- 指针在某个 pane 的标题栏以下、卡片底边以上（只算终端区域），同一列上下分栏时取上方最近的 pane；
- 卡片底边 = 同列下一个 pane 的顶边 − `pane.gap`；最底一排以「窗口高度 − 状态栏 − 工作区内边距」为界；
- 指针在侧栏、标签栏、卡片间隙、状态栏、弹窗、菜单、命令面板或 toast 上时都不切换（视为没有选中任何窗口）；
- 只认当前显示工作区的活动 tab；坐标超过 800ms 未更新即失效。

**时序**：指针在一个 pane 上停留**默认 100ms** 才切换（`shared.json` 的 `focusFollowsDelayMs`，面板可调 30–400ms）；判定循环每 30ms 跑一次；两次聚焦之间至少间隔 80ms；拖动中（`pressed_button` 有值）不抢焦点；窗口非激活时不动作。

**与原生终端的差距**：原生终端在自身事件循环里同帧完成命中与聚焦；mod 只能靠轮询和 `pane.focus` 命令，外观变化还要重载布局文件，因此有固有延迟，手感达不到原生终端。

**外观设置里的对应配置项**（开启「焦点跟随鼠标」后显示）：

| 面板项 | 写入 | 说明 |
| --- | --- | --- |
| 停留时长 | `shared.json` 的 `focusFollowsDelayMs` | 30–400ms，10ms 一档，默认 100ms |
| 未选中蒙层 | `shared.json` 的 `focusLook.veil` | 0–60%，5% 一档 |
| 选中边框宽度 | `pane.border.width` + `pane.focus.width` | 两个一起写，保持等宽 |
| 选中边框颜色 | `shared.json` 的 `focusLook.color` | 蓝白 `#a8dcff` / 纯白 / 冰蓝 / 主题强调色 |

**鼠标不在终端上时「取消选中」**：

- 指针在终端上：`veil` = 期望值、`focus.color` = 期望的高亮色（看起来“选中”）；
- 指针不在任何终端上（标题栏、侧栏、卡片间隙、状态栏、弹窗都算）：`veil` = 0、`focus.color` = 普通边框色（看起来“什么都没选中”）；离开终端后有 200ms 宽限，跨 pane 经过间隙不触发布局重写；
- 期望值存在 `shared.json` 的 `focusLook`（`{veil, color}`），首次运行从布局当前值采纳；面板只改这个期望值，由 `pane-equalize` 写入当前布局；
- 面板打开期间实时预览，关闭后恢复按指针状态；早于本次启动的标记自动失效。

**视觉高亮原理（写在 tab 块的 `pane` 里）**：

- 未聚焦 pane：`veil`（0..1）会盖一层主题背景色的蒙层，pane 整体变灰变暗。
- 聚焦 pane：`focus` 边框换成蓝白色（本机宽度 `1`、颜色 `#a8dcff`）。
- **边框宽度必须与普通 `border` 一致**：边框画在卡片内侧且参与布局，宽度不同会让终端每次切焦点收缩一下，界面抖动。想要更粗的「光带」就两者一起加宽，代价是永久的内边距（3px 带宽 ≈ 相邻终端之间多 4px）。
- 普通 `border.color` 不要用全透明（`#ffffff00`）：圆角只有存在可见的边时才看得出来，边框全透明时半径画了也像方块。本机用很淡的白色 `#ffffff1f`。
- **标题栏要跟着卡片一起做圆角**：pane 卡片的外框圆角不会裁剪 header，直角 header 会在卡片四角外留下小方块。`pane-equalize` 的 header 按 `radius − border.width` 给自己的外侧两个角上圆角（header 在顶部就圆上面两角，在底部就圆下面两角）。
- 0.1.21 起另有 `corners`（`{ "radii": [...], "outside": "<不透明底色>" }`）能做真正的圆角裁剪，边框、聚焦线、`veil` 和选入的 header 都会跟随曲线；但它要求 tab 块是不透明纯色背景、pane 帧不能同时有 `radius`，而本机卡片是半透明叠在背景图上，所以继续用 `radius` + header 自己转角。
- Herdr 的 pane 帧没有「浮在终端上层的图层」：mod 只能画在自己的 block（如 header）里，floating 块会挡住点击，边框也不支持渐变/模糊。「不占布局、浮在窗口上向内发光」的光晕做不出来，只能用恒定宽度的半透明边框模拟。

**开关**：外观设置面板 → 交互 → 「焦点跟随鼠标」，状态存在 `shared.json` 的 `focusFollows`；默认开。关掉后回到点击聚焦，蒙层与高亮边框一并撤下，期望值仍留在 `focusLook`，重新打开即恢复。

**限制**：

- 窗口高度只有 **Windows** 能自动获取；其他平台最底一排没有底边限制。
- 弹窗判定依赖 `herdr-app status` 的 `overlays`，需要 `herdr-app` 在 PATH 里；失败时按无弹窗处理（照常聚焦）。
- 逻辑写在 `pane-equalize`，布局的 pane header 必须指向它；换回自带的 `pane` / `sheet-pane` 就没有这个效果。

#### 6.5.6 有选区时 Ctrl+C 复制，否则发中断

**效果**：终端里有文本选区时按 `Ctrl+C` 复制到剪贴板；没有选区时照常把中断信号发给程序（Claude Code、`ping`、`sleep` 都能被打断）。等价于 Windows Terminal 的默认行为。

**配置**：`keys.json` 的 `terminal` 段加一行（`terminal.copy` 自带这个语义：没有选区时把按键交回程序）：

```json
"ctrl-c": "terminal.copy"
```

配合已有的 `"ctrl-shift-c": "terminal.copy"`、`"ctrl-shift-v": "terminal.paste"` 使用。

> **建议必须保持关闭**：`settings.json` 写 `"copy_on_select": false`（Herdr 默认是 `true`）。开启后选中即写系统剪贴板，拖选或调整选区时会反复覆盖剪贴板，影响其他程序的粘贴、剪贴板管理器和跨机剪贴板，容易带出连带问题。关闭后仍可用 `Ctrl+C` 复制。注意这只管 Herdr 自己的选区，Claude Code 的选中复制要在它自己那边关（见下方「两个行为要知道」）。

**两个行为要知道**：

- **复制会清掉选区**。所以连按两次 `Ctrl+C`：第一次复制，第二次就是中断，不会重复复制同一段。
- **`copy_on_select` 必须为 `false`**（本机当前值）：选中本身不写剪贴板，必须再按 `Ctrl+C`。设为 `true` 则一松开鼠标就复制，`Ctrl+C` 只用于「没选中时的中断」。
- **Claude Code 要另外关一次**：它全屏 TUI 自己接管鼠标，自带 Copy on select 且默认开启，Windows 本地直接写系统剪贴板、不经过终端，所以 Herdr 的 `copy_on_select: false` 管不到它。现象是拖选后出现 `copied N chars to clipboard`、选区高亮也不是主题色。在 `/config` 关掉，或给全局 `~/.claude.json` 顶层写 `"copyOnSelect": false`（热加载生效，不用重启）。

**验证**：拖选一段文字 → `Ctrl+C` → 粘到别处；不选任何东西 → `Ctrl+C` → 终端出现 `^C` 并中断当前命令。

#### 6.5.7 用 Ctrl+V 统一粘贴文本与图片（本机 + 远程）

**效果**：在 Herdr 终端里，无论本机还是远程、文本还是图片，统一按 `Ctrl+V`：

| 场景 | 行为 |
|---|---|
| 文本（本机 / 远程） | Herdr 直接粘贴文本 |
| 图片（本机终端） | Herdr 把按键交给程序，Claude Code 读本机剪贴板图片 |
| 图片（远程终端） | Herdr 把图片复制到目标机（界面出现发送图片提示），终端里粘贴文件路径，Claude Code 当作图片附件读取 |

实测：Letme 截图 → 对 yue 的终端按 `Ctrl+V`，图片落到 yue 的 `%LOCALAPPDATA%\herdr-core\default\files\<终端>\herdr-paste-<时间戳>.png`（2.8 MB、3840×2088），终端里粘贴的是该路径。

**配置**：两处。

1. Herdr `keys.json` 的 `terminal` 段：

   ```json
   "ctrl-v": "terminal.paste_image"
   ```

   `terminal.paste_image` 的语义（Herdr 0.1.21）：目标是另一台机器的终端时，把剪贴板图片复制过去并粘贴其路径；Windows 上剪贴板是文本时粘贴文本；其余情况把按键交回程序，由程序自己读剪贴板。

2. Claude Code `~/.claude/keybindings.json`（Windows 必须改，macOS / Linux 不用）：

   ```json
   {
     "bindings": [
       {
         "context": "Chat",
         "bindings": {
           "ctrl+v": "chat:imagePaste"
         }
       }
     ]
   }
   ```

   Windows 上 Claude Code 的图片粘贴默认是 `Alt+V`（源码里 `windows`/`wsl` 取 `alt+v`，其余平台取 `ctrl+v`）；把它重绑到 `Ctrl+V` 后，Herdr 在「剪贴板只有图片」时交给程序的那次按键才会触发读图。文本粘贴走终端的 bracketed paste，由 Herdr 负责，不受这个绑定影响。改完需**新开** Claude Code 会话生效。

**平台差异**：

- **macOS / Linux**：Claude Code 原生就是 `Ctrl+V` 粘图片（文本用 Cmd+V，由终端处理）；Herdr 在非 Windows 上对 `Ctrl+V` 也是「本机交给终端」，因此只需 Herdr 绑定，无需改 Claude Code。
- **WSL**：`alt+v` 与 `ctrl+v` 都支持。
- **Windows**：必须做上面第 2 步，否则本机 `Ctrl+V` 没反应。

**为什么 `Alt+V` 不能在 Herdr 侧解决**：把 Herdr 的 `alt-v` 绑到 `terminal.paste_image` 实测无效——Herdr 不接管这个组合键，按键仍按程序快捷键处理。既然程序快捷键读的是被控端剪贴板（截图不在那里），远程场景只能靠 `Ctrl+V` 由 Herdr 先接手。

**注意**：

- 被控端剪贴板里不会有图片，图片只以文件形式落在 `herdr-core\default\files\`；这是设计，不是失败。
- 微信输入法的跨设备图片是「按需注入」：标准粘贴时临时提供，不常驻被控端剪贴板，因此同样需要走 Herdr 的粘贴命令。
- `chat:imagePaste` 只读图片、没有文本回退；剪贴板同时含文本和图片时，Herdr 会优先粘文本。
- 路径识别的条件是：绝对路径、独占一行、扩展名属于 png/jpg/jpeg/gif/webp；其他格式或相对路径不会被当作图片。
- 本机截图贴本机终端依赖第 2 步；只改 Herdr 绑定而没有改 Claude Code 键位时，本机 `Ctrl+V` 会「没反应」。

**验证**：

1. 本机截图 → 终端 `Ctrl+V` → 出现图片附件。
2. 本机复制文本 → `Ctrl+V` → 粘贴文本。
3. 发起端截图 → 对远程终端 `Ctrl+V` → 终端出现图片路径、Claude Code 显示图片附件；被控端 `files\` 下出现新 png。
4. 普通 shell（非 Claude Code）里 `Ctrl+V` 粘贴文本正常。

### 6.6 代码编辑器侧栏（code-editor mod + tabs-plus 按钮）

> 在 Herdr App `0.1.21` / herdr-core `0.1.23` 上开发并验证。源码在本仓库 `mods/` 下。

**效果**：窗口右侧常驻一个「文件树 + 多页签编辑器」侧栏，终端里 `Ctrl+点击 path:line` 直达对应行；编辑器支持 `Ctrl+S` 条件保存（磁盘变化时进冲突态）、快速打开文件、git 状态标记；页签与文件树都有右键菜单（页签：关闭系列、复制路径、资源管理器显示、树中定位；文件树：新建/重命名/删除、剪切复制粘贴、终端、搜索），文件树与打开的文件随磁盘变化自动刷新，Markdown 自动换行并可在源码/预览间切换；每个工作区（space）的树/页签/草稿独立缓存，切换秒恢复。

组成：

| 部件 | 作用 |
|---|---|
| `mods/code-editor/` | 侧栏本体：文件树、页签、编辑器、Markdown / 图片预览、链接处理（`link.js`） |
| `mods/ce-tab-menu/` | 页签右键菜单（由 code-editor 以 popup 打开，**必需**） |
| `mods/ce-tree-menu/` | 文件树右键菜单（由 code-editor 以 popup/dialog 打开，**必需**） |
| `mods/tabs-plus/` | 克隆自内置 `tabs`，在 `+` 与窗口按钮组之间加了「📁 文件树」开关按钮 |
| 布局块 `panel` | 右侧列，直接放 code-editor block（`bare: true`），宽 520（280–900 可拖） |
| `keys.json` | 全局 `Alt+E` 开关侧栏 |

**安装步骤**：

1. 把本仓库的 `mods/code-editor/`、`mods/ce-tab-menu/`、`mods/ce-tree-menu/`、`mods/tabs-plus/` 四个文件夹复制到 `~/.config/herdr-app/mods/`：
   - `code-editor/` 必须有：`mod.json`、`main.js`、`io.js`、`pure.js`、`tree.js`、`tabs.js`、`editorpane.js`、`mdpreview.js`、`link.js`（`tests/` 可选）。
   - `ce-tab-menu/`、`ce-tree-menu/` 只有 `mod.json`、`main.js`；缺了前者页签右键无反应、缺了后者文件树右键无反应，其它功能不受影响。
   - `gpui-kit.d.ts`、`jsconfig.json` 是 Herdr 启动时给每个 mod 自动生成的，不需要复制（复制了也会被重写）。
   - `tabs-plus/` 也可以用克隆命令生成（会连 SVG 资源一起复制），再用本仓库的 `main.js` 覆盖：
     ```bash
     herdr-app do mod.clone --name tabs --as tabs-plus
     ```
2. 布局：克隆或编辑自己的布局（下面以本机 `main-equalize` 为例）：
   - 页签块改用克隆 mod：
     ```json
     { "id": "tabs", "type": "block", "size": { "px": 42 }, "window_drag": true,
       "content": { "mod": "tabs-plus" } }
     ```
   - 在 `work-body`（`row`）里加右侧 `panel` 列——**要直接放 block，不要用 `stack`**：`stack` 的 active 子项若是个人 mod，Herdr 启动阶段会把面板自动隐藏并写入 `nodes.panel.hidden=true`。
     ```json
     { "id": "panel", "type": "column",
       "children": [
         { "id": "code-editor", "type": "block",
           "content": { "mod": "code-editor", "props": { "bare": true } } }
       ],
       "size": { "px": 520 }, "min": 280, "max": 100000, "hidden": false }
     ```
     `max` 要留得足够大：编辑器标题栏的全屏按钮靠 `layout.hide main` + `layout.resize panel weight 1` 占满工作区，`max` 太小会被夹住。
   - 布局根节点登记链接处理器（也可以不管，首次带 `link_handlers` 的 mod 出现时 Herdr 会自动加）：
     ```json
     "link_handlers": ["code-editor"]
     ```
3. `keys.json` 的 `global` 段加开关快捷键：
   ```json
   "alt-e": { "command": "layout.toggle", "args": { "id": "panel" } }
   ```
4. 验证：
   ```bash
   herdr-app check ~/.config/herdr-app/mods/code-editor
   herdr-app check ~/.config/herdr-app/mods/ce-tab-menu
   herdr-app check ~/.config/herdr-app/mods/ce-tree-menu
   herdr-app check ~/.config/herdr-app/mods/tabs-plus
   herdr-app status        # errors 应为空
   ```

**日常使用**：

| 操作 | 方式 |
|---|---|
| 展开/折叠文件夹 | 点树里的文件夹行 |
| 打开文件 | 点文件名，右侧开页签；或顶部第二行的文件夹图标（系统文件对话框，可选工作区外的文件） |
| 快速打开 | `Ctrl+P`，输入过滤，↑↓ 选择、Enter 打开；顶部第二行的放大镜图标；或在文件树区域按 `Ctrl+F`。Esc、选中文件或点击弹窗外的区域均可关闭 |
| 文件内查找 / 替换 | 焦点在文件区时按 `Ctrl+F`：编辑器右上角浮出查找框（VS Code 风格，不挤压正文），Enter / Shift+Enter 上下一个，Aa 区分大小写，查找词取当前单行选区；`Ctrl+H` 或点箭头展开替换行，可「替换 / 全部替换」；Esc 关闭并回到编辑器。焦点在文件树里按 `Ctrl+F` 则是上面的文件搜索 |
| 语法高亮 | 覆盖 gpui-base 全部语义键（关键字 / 字符串 / 数字 / 布尔 / 常量 / 函数 / 类型 / 变量 / 运算符 / 标点 / 转义 + Markdown 扩展），配色取自当前主题的亮色 ANSI 调色板 |
| 保存 | `Ctrl+S`；或文件标题栏在未保存时出现的「保存」按钮（磁盘被外部改动时进入冲突条：重新加载 / 覆盖保存 / 忽略） |
| 刷新 | 顶部第二行的刷新图标：有页签时从磁盘重载当前文件，无页签时刷新文件树 |
| 关闭页签 | 页签上 ×、中键；脏文件需再点一次确认 |
| 页签右键菜单 | 在页签上右键：关闭 / 关闭其他 / 关闭右侧标签页 / 关闭已保存 / 全部关闭 / 复制路径 / 复制相对路径 /（Markdown）打开预览或返回源码 / 在文件资源管理器中显示 / 在文件树中定位。禁用项置灰；↑↓ 移动、Enter 执行、Esc 关闭；批量关闭遇到未保存页签会要求再执行一次 |
| Markdown 换行与预览 | `.md/.markdown/.mdx` 打开即按窗口宽度自动换行；文件标题栏切「源码 / 预览」，预览渲染标题、列表、表格、链接等 |
| 在树中定位 | **活动文件变化时自动定位（VS Code 的 autoReveal）**：点击/切换页签、Ctrl+Tab、关闭页签、快速打开、终端跳转都会让文件树展开上级文件夹、滚动到该行并短暂高亮；从文件树自己打开的不重复定位，侧栏收起时不展开（重新展开时补一次）。页签右键 →「在文件树中定位」也可手动触发 |
| 切换页签 | `Ctrl+Tab` / `Shift+Ctrl+Tab` |
| 树宽 | 拖树与编辑器之间的分隔条 |
| 侧栏开关 | `Alt+E`；或右上角图标组最左的「📁 文件树」按钮（展开时高亮）；或编辑器标题栏最右的收起图标；或命令面板搜「代码编辑器侧栏」 |
| 全屏 / 还原 | 编辑器标题栏的放大图标：全屏时隐藏终端区（`main`）、编辑器占满工作区，再点还原原宽度。依赖布局里 `panel` 的 `max` 足够大 |
| 多文件分栏 | 右键页签「向右拆分」；或拖拽页签——拖到分栏编辑区左/右半边 = 在该侧拆出新分栏（拖动中跟指针显示页签预览，编辑区显示左/右半高亮框），拖到分栏页签条 = 移动/重排（显示插入竖线）。空分栏自动消失，分栏与当前页签随会话恢复 |
| 终端跳转 | 终端文本里 `Ctrl+点击 path:line[:col]`，侧栏自动显示并定位 |

**行为要点**：

- **文件树跟谁走**：跟随当前聚焦终端的目录；焦点在侧栏里时保持不动。切换 space 时切到该 space 的目录，每个 space 独立缓存（树、展开状态、页签、草稿、已读内容），切回时 700ms 内恢复、后台静默刷新。
- **状态存储**：`shared("code-editor.state")` + `localStorage` 镜像；重启恢复页签与草稿。工作区缓存是内存态，mod 重载即清空。
- **git 标记**：M/A/D/U 显示在文件行右侧（只对 Git 仓库）。
- **远程空间**：远端 space 的文件树、查看和保存都可用——列目录与 git 标记经 `hc exec --on <machine>` 在远程计算，读文件走 Herdr 远程通道；保存时把文本 base64 分块写入临时文件再原子替换（Herdr 的 `writeTextFile` 只支持本机）。远程保存上限 128 KB，每 12 KB 一次远程往返，文件越大越慢；远程目录不自动 watch，用工具栏「刷新」手动更新。本机文本文件 > 1 MiB、图片 > 4 MiB 不打开，> 400KB 草稿会截断并禁止保存。
- **图片缓存**：`image()` 只接受 appHome 相对路径，图片先写入运行时目录 `data/code-editor-images/` 的内容寻址缓存，不进仓库、不随 sync 同步；home 外及远端图片经 base64 命令读取（20 秒超时）。SVG 相对外链资源以缓存目录为基准，可能无法显示；复杂 SVG 和 GIF 动画以 Herdr 图片加载器为准。
- **页签宽度固定**：选中、悬停、未保存点都不会改变页签尺寸，切换时不抖动。
- **Markdown 预览**：用 Herdr 的 TextView 渲染，HTML 里的脚本不执行，样式跟随当前主题；预览的是编辑器里的最新内容（含未保存草稿）。
- **图片预览**：png / jpg / jpeg / gif / webp / bmp / svg 新打开时默认预览，标题栏可切「源码 / 预览」；点击图片本身会弹出大图窗口（点留白不触发；dialog 内可缩放、拖动平移、右键复制，Esc、点外部或 ✕ 关闭）；预览里右键图片同样可以复制图片。SVG 源码是可编辑 XML，切预览使用当前内容（含草稿）；位图源码页仅显示二进制说明，不进入文本编辑器。图片居中自适应缩放，单张上限 4 MiB。
- **抽屉（浮动侧栏）**：`code-editor` 标题栏的「弹出」图标把常驻侧栏换成浮在终端上的窗口（终端恢复全宽，窗口可拖动，位置、大小与「是否悬浮」都按工作区各自记住：切到别的工作区时悬浮窗自动收起、切回自动恢复；拖动四边/四角可调大小，拖动时窗口本身实时跟手（1:1 窗口预览，和桌面窗口拖边缘一样），松手生效）；窗口右上角保留与常驻一致的三个操作（从左到右：停靠回侧栏、全屏、收起侧栏）。抽屉期间常驻实例休眠，文件树、保存与状态由窗口接管；关闭后自动恢复页签与工作区。Herdr 的 window 形态不拿键盘，Esc 不会关它，退出请用右上角的按钮。
- **链接跳转**：绝对路径直接打开；相对路径先按终端 cwd 解析，首选不存在时，在相同 space / 机器下依次尝试当前工作区根目录和当前 Markdown 文档目录。都不存在仍报首选路径，目录仍交回文件树，不会全盘搜索同名文件。

**已知限制（换机/升级前必读）**：

- `tabs-plus` 是 0.1.21 内置 `tabs` 的快照克隆，Herdr 升级不会更新它；升级后如果上游 tabs 有改动，需要重新克隆再补按钮。
- 本机 home 目录走 `fs/promises` 直读；其它盘（如 E:）走 `hc exec`（8 秒超时 + 9 秒展开看门狗）。gpui-shell manifest 的 `capabilities.fs.read` 只接受 home/APPDATA 等受信根，不能授权其它盘。
- 切换 space 会清空当前页签（按设计每个工作区一棵树，页签不跨 space）。
- 页签右键菜单、Markdown / 图片预览切换、树中定位依赖 `mods/ce-tab-menu`，文件树右键菜单依赖 `mods/ce-tree-menu`；升级或搬移时别只拷 code-editor。
- 首次进入某个工作区要列一次目录（1–3 秒内），之后靠缓存秒切。

**排错速查**：

| 现象 | 处理 |
|---|---|
| 侧栏不见了 | `Alt+E` 或右上角「文件」按钮（`+` 右边）；再不行 `herdr-app do layout.show --id panel` |
| 树停在「Loading files…」 | 等 5 秒看门狗自动重试；仍不行点工具栏「重新加载」；检查 `herdr-app status` 的 errors |
| 文件夹点了不展开 | 通常 8 秒内会显示「展开超时」提示，再点一次；若频繁出现，检查 `hc exec` 是否可用（`hc --version`） |
| 点击全部无反应但树能显示 | 一般是 mod 渲染异常，`herdr-app status` 看 errors；或重载 mod（保存任一文件） |
| 图片打不开或预览空白 | 确认扩展名属于 png/jpg/jpeg/gif/webp/bmp/svg 且文件不超过 4 MiB，并看 `herdr-app status` 的 errors；关闭 Herdr 后可删除 `data/code-editor-images/` 让缓存重建 |

---

## 7. 验证清单
按顺序逐项确认，全部通过才算完成：

- [ ] `herdr-app --version` 有输出
- [ ] `herdr-app status` 显示 layout，且 `errors` 为空
- [ ] `hc --version` 有输出
- [ ] Windows：`Get-Service sshd` 为 `Running`
- [ ] 电脑本机 `ssh <用户名>@localhost` 能登录
- [ ] （可选，电脑 → 电脑）另一台电脑 `ssh -o BatchMode=yes -o PreferredAuthentications=publickey <用户名>@<IP> echo ok` 返回 `ok`（见 3.6）
- [ ] 手机能访问 `<IP>:22`（同 Wi-Fi 或 `tailscale ping` 通）
- [ ] 手机 Herdr 添加机器成功，能看到 Spaces
- [ ] 手机打开终端执行 `echo ok` 有输出
- [ ] 手机能看到桌面 App 里运行的 Claude Code 状态（Claude Code 需 ≥ 2.1.295）
- [ ] 手机切后台再回来能自动重连

---

## 8. 排错

### 8.1 常用诊断命令

```powershell
# Herdr
herdr-app --version
herdr-app status
herdr-app ls
hc --version
hc --help

# Windows SSH
Get-Service sshd
Get-NetTCPConnection -LocalPort 22 -State Listen
Get-NetFirewallRule -DisplayName '*OpenSSH*'
ssh -v <用户名>@<IP>

# Tailscale
tailscale status
tailscale netcheck
tailscale ping <IP>
```

### 8.2 现象与处理

| 现象 | 常见原因 | 处理 |
| --- | --- | --- |
| 手机提示 **Couldn't reach this machine** | 不在同一网络；Tailscale 没开；sshd 没跑；防火墙；IP/端口填错 | 先在同网络下用局域网 IP 试；确认 `Get-Service sshd` 为 Running、22 端口在监听；确认手机 Tailscale 已连接；用 `tailscale ping` 验证 |
| 手机提示 **This phone needs a key** | 手机公钥没写入，或写错文件 | Windows 管理员组必须写 `C:\ProgramData\ssh\administrators_authorized_keys`；普通用户写 `%USERPROFILE%\.ssh\authorized_keys`；检查 ACL；`Restart-Service sshd` |
| **Permission denied (publickey)** | 用户名错；key 未生效；`PubkeyAuthentication no`；Windows 管理员组文件 ACL 太宽 | 用 `ssh -v` 看尝试了哪个文件；检查 `sshd -T`；把 ACL 收紧到只有 SYSTEM/Administrators |
| 远程终端里 Alt+V 提示没有图片 | 程序快捷键读的是被控端剪贴板，截图不在那里；把 Alt+V 绑到 `terminal.paste_image` 实测无效 | 统一改用 `Ctrl+V`：Herdr 传文件 + 粘路径；Windows 还需在 Claude Code 把 `chat:imagePaste` 重绑到 `ctrl+v`，见 §6.5.7 |
| 本机终端 Ctrl+V 粘图片没反应 | Windows 上 Claude Code 图片粘贴默认是 Alt+V，没重绑 Ctrl+V | 在 `~/.claude/keybindings.json` 的 Chat 上下文加 `"ctrl+v": "chat:imagePaste"`，新开会话，见 §6.5.7 |
| 连接成功但看不到 agents | 桌面 App 没开/core 没跑；Claude Code 版本低于 2.1.295；用的是 TUI 会话 | 打开桌面 App；升级 Claude Code；TUI 会话不会出现在手机 |
| 手机一直 **Connecting** | 网络切换；Tailscale 重连；App 状态卡住 | 杀掉 App 重开；切 Wi-Fi/流量；确认 `tailscale status`；仍不行看 issue #6168 |
| 中文乱码 | 旧版本编码问题 | 升级 Herdr；确认终端/文件使用 UTF-8 |
| 主题报错 **not #rrggbb** | `background`/`selection` 用了 8 位带 alpha 的颜色 | 改成 6 位，如 `#101010` |
| 主题不生效 | 主题缓存 | 换新文件名或重启 App；`herdr-app status` 看 errors |
| 点左下角设置按钮后出现 **This view could not be re-rendered / interrupted** | `themes/` 顶层主题太多，Settings 的 Look 页渲染超过 JS 执行预算被中断 | 把不常用主题移到 `themes/` 子目录（如 `themes/archive/`），顶层保持 20 个左右；日常切主题用外观设置面板，见 §6.5.3 |
| Windows 透明/磨砂无效 | 已知限制 issue #4402：Windows 终端 pane 透明受限 | 接受限制，改用实色背景 |
| Windows 标准用户 core 起不来 | issue #6087 | 用管理员运行，或配置 `allow_unelevated_clients` |
| 公司电脑更新失败 | TLS 代理/证书拦截，issue #6030 | 手动下载安装包；让 IT 放行 `releases.herdr.dev` |
| 电脑重启后会话没了 | core 不恢复运行中的进程 | 重新打开 space 和命令，属于预期行为 |
| 手机按键不对（Ctrl/Esc/Tab） | 软键盘没有这些键 | 用 App 按键条；外接键盘支持以当前版本为准 |
| 22 端口被占用/想换端口 | 其他服务占用或安全策略 | 改 `sshd_config` 的 `Port`，防火墙放行新端口，手机端填新端口 |

### 8.3 日志位置

- Windows OpenSSH：事件查看器 → 应用程序和服务日志 → OpenSSH → Operational。
- Windows Tailscale：`%LOCALAPPDATA%\Tailscale\`。
- Herdr 配置和错误：先看 `herdr-app status` 的 `errors`，再看配置目录下的文件。

---

## 9. 安全与合规

- **不要把 22 端口映射到公网**。远程访问用局域网或 Tailscale。
- 优先使用公钥认证；确认公钥可用后再考虑关闭密码登录（`PasswordAuthentication no`）。
- Windows 管理员组的 `administrators_authorized_keys` ACL 必须只有 SYSTEM 和 Administrators，否则 sshd 会忽略它。
- Tailscale 开启 MFA/ACL；设备丢失或人员离职时及时从 Tailscale 管理台移除设备。
- 公司设备安装 SSH Server、Tailscale 前先确认 IT 政策；Tailscale 是第三方组网服务。
- 手机 Herdr 不需要 Herdr 账号，也不依赖 Herdr 中继；终端流量走 SSH，经过你的电脑和所用网络；不要在不可信网络明文传密码，优先密钥。

---

## 10. 已知限制（截至 2026-12-12）

| 限制 | 说明 |
| --- | --- |
| Windows 终端 pane 透明/磨砂 | issue #4402；Windows 版对 pane 透明度支持有限，`terminal_opacity`/`window_blur` 效果不明显 |
| Windows 标准用户 core 启动 | issue #6087；必要时管理员运行或配置 `allow_unelevated_clients` |
| TUI 与桌面 App/手机不共享会话 | TUI 是独立界面，不要用它做手机远程 |
| 手机 agents 状态依赖 OSC 7501 | Claude Code 需 ≥ 2.1.295；低版本只能看到终端内容，状态可能不准 |
| 主题颜色格式 | `background` 只接受 6 位 `#rrggbb`，不接受 alpha |
| 主题/布局缓存 | 主题修改可能不立即生效，换文件名或重启 App |
| 电脑休眠/重启 | 连接断开；重启后不恢复运行中的进程 |
| 大规模 pane 恢复 | issue #6122 / #6152，pane 很多时恢复可能不稳定 |
| 公司 TLS 代理 | issue #6030，更新可能失败，需手动下载 |
| 手机 Connecting 卡住 | issue #6168，杀 App 重开或等版本修复 |
| iOS 语音下载超时 | issue #6143，以版本修复为准 |

issue 号会随版本变化；遇到新问题先查 <https://github.com/herdr-dev/herdr/issues>（或官方仓库当前地址）。

---

## 11. 给 AI 的执行顺序（严格按序）

1. 识别电脑系统（Windows / macOS / Linux）和 CPU 架构。
2. 安装 Herdr 桌面 App；验证 `herdr-app --version` 和 `herdr-app status`。
3. 安装并启动 SSH Server；验证本机 `ssh <用户名>@localhost`。
4. 取手机（或另一台电脑）的公钥，写入正确文件，修正 ACL；用 `ssh -o BatchMode=yes` 验证公钥生效（电脑 ↔ 电脑见 3.6）。
5. 选网络：同一 Wi-Fi 用局域网 IP；跨网络装 Tailscale，用 `100.x.y.z`。
6. 手机安装 Herdr，添加机器，确认 host key，连接。
7. 按第 7 节验证清单逐项打勾。
8. 失败按第 8 节顺序排查；不要跳过验证直接说「完成」。
9. 修改配置前先备份（例如 `main.json.bak-YYYYMMDD`）；只改必要字段。
10. 汇报时写清：使用的地址/端口/用户名（脱敏）、每项验证结果、未解决项。

---

## 附录：官方链接

- Herdr 下载与版本：<https://releases.herdr.dev>
- Herdr 官网：<https://herdr.dev>
- 桌面 App Windows 安装脚本：`https://releases.herdr.dev/app/install.ps1`
- 桌面 App macOS/Linux 安装脚本：`https://releases.herdr.dev/app/install.sh`
- macOS DMG：`https://releases.herdr.dev/app/Herdr.dmg`
- TUI 安装脚本：`https://herdr.dev/install.sh`、`https://herdr.dev/install.ps1`
- iOS App Store：<https://apps.apple.com/app/id6828898364>
- Android Google Play：<https://play.google.com/store/apps/details?id=dev.herdr.app>
- Tailscale 下载：<https://tailscale.com/download>
- Windows OpenSSH 文档：<https://learn.microsoft.com/windows-server/administration/openssh/openssh_server_configuration>
