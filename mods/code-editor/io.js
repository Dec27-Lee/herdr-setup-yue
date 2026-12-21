// IO for the code editor mod: listing, reading, conditionally writing, and git
// marks. Every exported function resolves to its contract shape and never
// throws. Paths are POSIX in and out; only native commands get backslashes.
import { appHome, hc, home, readTextFile, settings, window, writeTextFile } from "herdr";
import { platform as hostPlatform } from "process";
import * as fs from "fs/promises";
import { decodeBase64, hashBytes, imageCacheName, imageHeaderSize, isRaster, isSvg, svgSize, toNative, toPosix } from "./pure.js";

const PER_FOLDER = 500;
const TOTAL = 5000;
const MAX_FILE_BYTES = 1048576;
const MAX_IMAGE_BYTES = 4194304;
const IMAGE_CACHE_DIR = "data/code-editor-images";
const MISSING = "This file is no longer available";
const BINARY = "Binary file · no text preview";
const TOO_LARGE = "File too large";
const IMAGE_TOO_LARGE = "Image too large (limit 4 MiB)";
const EXEC_TIMEOUT = 8000;
const IMAGE_READ_TIMEOUT = 20000;

// herdr 的 exec() 通道在本机会偶发永久挂起（与 hc 无关）：改用 hc exec，
// 它由 herdr-core 直接运行程序，且 --timeout 由 core 强制结束进程。
// on = 远程机器名时命令在该机器上执行（远端空间浏览用）。
async function run(command, args, options = {}) {
  const argv = ["exec", "--timeout", String(Math.max(1, Math.ceil((options.timeout ?? EXEC_TIMEOUT) / 1000)))];
  if (options.on) argv.push("--on", options.on);
  if (options.cwd) argv.push("--cwd", options.cwd);
  argv.push(command, ...args);
  return hc(argv);
}

// 远程机器上的文件命令：优先 PowerShell（Windows 远程），不可用再回退 POSIX sh。
// 每台机器只探测一次，结果缓存在模块里（远程探测一次进程启动约要几百毫秒）。
const remoteShells = new Map();
async function remoteShell(on) {
  if (remoteShells.has(on)) return remoteShells.get(on);
  let kind = "windows";
  try {
    const r = await run("powershell", ["-NoProfile", "-Command", "exit 0"], { on, timeout: EXEC_TIMEOUT });
    if (r.code !== 0) kind = "posix";
  } catch {
    kind = "windows";
  }
  remoteShells.set(on, kind);
  return kind;
}

// 授权 root 内的本机路径走 fs/promises：不经 herdr 的 exec 通道，
// 点击文件夹秒开，也不会被 exec 通道偶发挂起拖死。授权范围是 home。
function granted(abs) {
  try {
    const h = toPosix(home()).replace(/\/+$/, "").toLowerCase();
    const a = toPosix(abs).toLowerCase();
    return a === h || a.startsWith(`${h}/`);
  } catch {
    return false;
  }
}

function notFound(error) {
  return /ENOENT|no such file|not found/i.test(String(error?.message ?? error));
}

async function fsEntries(abs) {
  const dirents = await fs.readdir(abs, { withFileTypes: true });
  const out = [];
  for (const d of dirents) {
    if (d.name === ".git") continue;
    if (out.length >= PER_FOLDER + 1) break;
    let dir = d.isDirectory();
    // Windows 的 junction/符号链接在 Dirent 里不算目录，按目标判断。
    if (!dir && d.isSymbolicLink()) {
      try {
        dir = (await fs.stat(`${abs.replace(/\/+$/, "")}/${d.name}`)).isDirectory();
      } catch {
        dir = false;
      }
    }
    out.push({ name: d.name, dir: Boolean(dir) });
  }
  return out;
}

// Windows PowerShell unless Herdr runs on a POSIX host or through WSL.
// Same check as mods/files/main.js:72.
function nativeWindows() {
  try {
    // window() is null during `herdr-app check`; process.platform still knows
    // the host, so the check-time self-test takes the same branch as a window.
    return (window()?.platform ?? hostPlatform) === "windows" && !settings()?.wsl;
  } catch {
    return false;
  }
}

function errorMessage(error) {
  if (error && typeof error.message === "string" && error.message) return error.message;
  return String(error ?? "").replace(/^Error:\s*/, "").trim() || "Unexpected error";
}

// PowerShell reads curly single quotes as quotes too, so they're doubled like '.
function psQuote(path) {
  return String(path).replace(/['‘’‚‛]/g, "$&$&");
}

/** Absolute POSIX path for root + rel. Keeps a bare drive root's slash so that
 *  `C:` never means "the current folder on C:" to a native command. */
function absPath(root, rel) {
  let base = toPosix(root).trim();
  const raw = toPosix(rel).trim();
  // 绝对路径的 rel（越出 root 打开的文件）不能再拼到 root 后面。
  if (/^[A-Za-z]:[\\/]/.test(raw) || /^[A-Za-z]:$/.test(raw) || raw.startsWith("/")) return raw;
  let rest = raw.replace(/^\/+/, "");
  if (!base) return rest;
  if (/^[A-Za-z]:$/.test(base)) base += "/";
  if (base === "/") return "/" + rest;
  base = base.replace(/\/+$/, "");
  if (!rest) return /^[A-Za-z]:$/.test(base) ? base + "/" : base;
  return `${base}/${rest}`;
}

function sortEntries(entries) {
  return entries.slice().sort((a, b) => {
    if (a.dir !== b.dir) return a.dir ? -1 : 1;
    const an = a.name.toLowerCase(), bn = b.name.toLowerCase();
    return an < bn ? -1 : an > bn ? 1 : 0;
  });
}

// Windows: UTF-8 output, hidden entries, reparse points checked by target.
// Copied from mods/files/main.js:61-84, including the 501-row limit.
async function windowsEntries(abs, on = null) {
  const script = "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))) } }) | ConvertTo-Json -Compress } '" + psQuote(toNative(abs)) + "'";
  const r = await run("powershell", ["-NoProfile", "-Command", script], { timeout: EXEC_TIMEOUT, on });
  if (r.code !== 0) throw new Error((r.stderr || "").trim() || "Cannot list this folder");
  const parsed = JSON.parse(r.stdout || "[]");
  const list = Array.isArray(parsed) ? parsed : [parsed];
  return list.map(e => ({ name: String(e.name), dir: !!e.dir }));
}

// POSIX: sh globs include dotfiles, .git is skipped, at most 501 names.
async function posixEntries(abs, on = null) {
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  const r = await run("sh", ["-c", script, "files", abs], { timeout: EXEC_TIMEOUT, on });
  if (r.code !== 0) throw new Error((r.stderr || "").trim() || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

/** List one folder. Folders first, .git ignored, at most 500 entries.
 *  `on` 是远程机器名；远程时经 `hc exec --on` 在该机器上列举。 */
export async function listDir(root, rel, on = null) {
  const abs = absPath(root, rel);
  if (!abs) return { entries: [], truncated: false, error: "No folder" };
  try {
    let raw = null;
    if (!on && granted(abs)) {
      // fs 快路径：只要它抛错（权限以外的运行时差异，例如 readdir/stat 不可用）
      // 就整体回退到子进程列举，不让列表卡在个别 API 上。
      try {
        raw = await fsEntries(abs);
      } catch {
        raw = null;
      }
    }
    if (raw === null) {
      if (on) raw = (await remoteShell(on)) === "windows" ? await windowsEntries(abs, on) : await posixEntries(abs, on);
      else raw = nativeWindows() ? await windowsEntries(abs) : await posixEntries(abs);
    }
    return {
      entries: sortEntries(raw).slice(0, PER_FOLDER),
      truncated: raw.length > PER_FOLDER,
      error: null,
    };
  } catch (error) {
    return { entries: [], truncated: false, error: errorMessage(error) };
  }
}

// Byte size before reading: readTextFile only promises up to 1 MiB.
async function fileSize(abs, on = null) {
  // 远程不做大小探测（多一次远程往返）；readTextFile 自己会给超限结果。
  if (on) return { missing: false, bytes: null, error: null };
  try {
    if (granted(abs)) {
      const st = await fs.stat(abs);
      return { missing: false, bytes: st.size, error: null };
    }
    if (nativeWindows()) {
      const cmd = "(Get-Item -LiteralPath '" + psQuote(toNative(abs)) + "').Length";
      const r = await run("powershell", ["-NoProfile", "-Command", cmd], { timeout: EXEC_TIMEOUT });
      if (r.code !== 0) {
        const stderr = (r.stderr || "").trim();
        return {
          missing: /does not exist|cannot find path|non-existent|找不到|不存在/i.test(stderr),
          bytes: null,
          error: stderr || null,
        };
      }
      const bytes = Number(r.stdout.trim());
      return { missing: false, bytes: Number.isFinite(bytes) ? bytes : null, error: null };
    }
    const r = await run("sh", ["-c", 'wc -c < "$1"', "files", abs], { timeout: EXEC_TIMEOUT });
    if (r.code !== 0) {
      const stderr = (r.stderr || "").trim();
      return {
        missing: /no such file|not found|找不到|不存在/i.test(stderr),
        bytes: null,
        error: stderr || null,
      };
    }
    const bytes = Number(r.stdout.trim());
    return { missing: false, bytes: Number.isFinite(bytes) ? bytes : null, error: null };
  } catch {
    // No size command: fall through to readTextFile and let it answer.
    return { missing: false, bytes: null, error: null };
  }
}

/** Return "file" | "directory" | "missing" for local or remote paths.
 *  fs/stat is limited to the granted home; other roots use the same hc exec
 *  channel as the rest of this module, so E:/ and remote workspace links work. */
export async function pathKind(abs, on = null) {
  if (!abs) return "missing";
  try {
    if (!on && granted(abs)) {
      const stat = await fs.stat(abs);
      return typeof stat?.isDirectory === "function" && stat.isDirectory() ? "directory" : "file";
    }
    const windows = on ? (await remoteShell(on)) === "windows" : nativeWindows();
    const r = windows
      ? await run("powershell", ["-NoProfile", "-Command", `$p='${psQuote(toNative(abs))}'; if (Test-Path -LiteralPath $p) { if ((Get-Item -LiteralPath $p).PSIsContainer) { 'directory' } else { 'file' } } else { 'missing' }`], { timeout: EXEC_TIMEOUT, on })
      : await run("sh", ["-c", 'if [ -d "$1" ]; then printf directory; elif [ -f "$1" ]; then printf file; else printf missing; fi', "files", abs], { timeout: EXEC_TIMEOUT, on });
    if (r.code !== 0) return "missing";
    const out = r.stdout.trim();
    return out === "directory" || out === "file" ? out : "missing";
  } catch {
    return "missing";
  }
}

/** Read a text file: null text plus a message for missing, binary or >1 MiB files.
 *  `on` 是远程机器名；远程时用 readTextFile 的远程通道读取。 */
async function readTextOnly(root, rel, on = null) {
  const abs = absPath(root, rel);
  if (!abs) return { text: null, error: MISSING };
  try {
    const size = await fileSize(abs, on);
    if (size.missing) return { text: null, error: MISSING };
    if (size.error) return { text: null, error: size.error };
    if (size.bytes !== null && size.bytes > MAX_FILE_BYTES) return { text: null, error: TOO_LARGE };

    let text;
    if (!on && granted(abs)) {
      try {
        text = await fs.readFile(abs, "utf8");
      } catch (error) {
        if (notFound(error)) return { text: null, error: MISSING };
        // 和 listDir 一样：fs 快路径的任何异常都交给 readTextFile，
        // 不让宿主 fs 沙箱的运行时差异直接变成读文件失败。
        text = undefined;
      }
    }
    if (text === undefined) {
      try {
        text = on ? await readTextFile(abs, { on }) : await readTextFile(abs);
      } catch (error) {
        return { text: null, error: errorMessage(error) };
      }
    }
    if (text === null) return { text: null, error: MISSING };
    if (text.includes("\0")) return { text: null, error: BINARY };
    return { text, error: null };
  } catch (error) {
    return { text: null, error: errorMessage(error) };
  }
}

// image() 只接受 appHome 内的相对路径。二进制图片先读成字节，再写入内容寻址
// 缓存；远端或 home 外的文件走 base64 命令通道，单张限制 4 MiB 以避开 8 MiB 输出上限。
// 一次子进程同时做大小检查与读取：超限只回标记，既不把超大文件读进内存，
// 也省掉原来"先探测大小、再读一次"的第二次进程启动（E: 工作区约 0.2-0.4 s）。
// 标记带 # 前缀，base64 字符集里没有 #，不会和内容混淆。
const IMAGE_MISSING = "#missing";
const IMAGE_OVER_LIMIT = "#too_large";

async function readBinary(abs, on, yieldControl) {
  if (!on && granted(abs)) {
    try {
      const stat = await fs.stat(abs);
      if (stat.size > MAX_IMAGE_BYTES) return { status: "tooLarge", bytes: null };
      return { status: "ok", bytes: new Uint8Array(await fs.readFile(abs)) };
    } catch (error) {
      if (notFound(error)) return { status: "missing", bytes: null };
      // home 外的路径或 fs 沙箱限制继续走命令通道。
    }
  }
  const windows = on ? (await remoteShell(on)) === "windows" : nativeWindows();
  const r = windows
    ? await run("powershell", ["-NoProfile", "-Command", `$p='${psQuote(toNative(abs))}'; if (-not (Test-Path -LiteralPath $p)) { '${IMAGE_MISSING}' } else { $f=Get-Item -LiteralPath $p; if ($f.Length -gt ${MAX_IMAGE_BYTES}) { '${IMAGE_OVER_LIMIT}' } else { '#'+[Convert]::ToBase64String([IO.File]::ReadAllBytes($p)) } }`], { timeout: IMAGE_READ_TIMEOUT, on })
    : await run("sh", ["-c", `if [ ! -e "$1" ] && [ ! -L "$1" ]; then printf '${IMAGE_MISSING}'; elif [ "$(wc -c < "$1")" -gt ${MAX_IMAGE_BYTES} ]; then printf '${IMAGE_OVER_LIMIT}'; else printf '#'; base64 < "$1" | tr -d "\\n"; fi`, "files", abs], { timeout: IMAGE_READ_TIMEOUT, on });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || "Cannot read image").trim());
  const out = String(r.stdout ?? "").trim();
  if (out === IMAGE_MISSING) return { status: "missing", bytes: null };
  if (out === IMAGE_OVER_LIMIT) return { status: "tooLarge", bytes: null };
  return { status: "ok", bytes: await decodeBase64(out.replace(/^#/, ""), yieldControl) };
}

async function writeImageCache(rel, bytes, yieldControl) {
  const data = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes ?? []);
  const stamp = await hashBytes(data, yieldControl);
  const name = imageCacheName(rel, stamp);
  const dir = `${appHome()}/${IMAGE_CACHE_DIR}`;
  const dest = `${dir}/${name}`;
  await fs.mkdir(dir, { recursive: true });
  try {
    const stat = await fs.stat(dest);
    if (stat.size === data.length) return { stamp, path: `${IMAGE_CACHE_DIR}/${name}` };
  } catch {}
  await fs.writeFile(dest, data);
  return { stamp, path: `${IMAGE_CACHE_DIR}/${name}` };
}

// Windows 本机、home 外的位图：在一次 PowerShell 里完成 大小检查 → SHA256 →
// 写入 appHome 缓存，不再把 5–8 MB base64 传回 QuickJS 再解码/哈希。
// 实测 1.5 MB 图片：读回+解码+哈希约 2.8 s，其中进程启动只占 0.5 s。
// 失败时返回 null，调用方回退到通用读取路径，行为不变。
async function copyRasterToCache(abs, rel) {
  const cacheDir = `${appHome()}/${IMAGE_CACHE_DIR}`;
  // 输出 "#<stamp>|<W>x<H>"：尺寸用于把预览的点击命中区限定在图片上；
  // WebP 等 System.Drawing 不认识的格式留空，调用方回退整块预览。
  const script = `$p='${psQuote(toNative(abs))}'; $d='${psQuote(toNative(cacheDir))}'; if (-not (Test-Path -LiteralPath $p)) { '${IMAGE_MISSING}' } else { $f=Get-Item -LiteralPath $p; if ($f.Length -gt ${MAX_IMAGE_BYTES}) { '${IMAGE_OVER_LIMIT}' } else { $b=[IO.File]::ReadAllBytes($p); $h=[Security.Cryptography.SHA256]::Create().ComputeHash($b); $s=$f.Length.ToString('x')+'-'+([BitConverter]::ToString($h).Replace('-','').ToLower().Substring(0,16)); [IO.Directory]::CreateDirectory($d) | Out-Null; $dest=[IO.Path]::Combine($d, ($s+$f.Extension.ToLower())); if (-not (Test-Path -LiteralPath $dest)) { [IO.File]::WriteAllBytes($dest, $b) }; $sz=''; try { Add-Type -AssemblyName System.Drawing -ErrorAction Stop; $i=[Drawing.Image]::FromFile($p); $sz="$($i.Width)x$($i.Height)"; $i.Dispose() } catch {}; '#'+$s+'|'+$sz } }`;
  const r = await run("powershell", ["-NoProfile", "-Command", script], { timeout: IMAGE_READ_TIMEOUT });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || "Cannot read image").trim());
  const out = String(r.stdout ?? "").trim();
  if (out === IMAGE_MISSING) return { status: "missing" };
  if (out === IMAGE_OVER_LIMIT) return { status: "tooLarge" };
  if (!out.startsWith("#")) throw new Error("Cannot read image");
  const [stamp, dims] = out.slice(1).split("|");
  const m = /^(\d+)x(\d+)$/.exec(String(dims ?? "").trim());
  return {
    status: "ok",
    stamp,
    size: m ? { width: Number(m[1]), height: Number(m[2]) } : null,
    image: `${IMAGE_CACHE_DIR}/${imageCacheName(rel, stamp)}`,
  };
}

async function readImage(root, rel, on, yieldControl) {
  const abs = absPath(root, rel);
  if (!abs) return { text: null, error: MISSING };
  if (isSvg(rel)) {
    const read = await readTextOnly(root, rel, on);
    if (read.error) return read;
    try {
      const cached = await writeImageCache(rel, await utf8BytesAsync(read.text, yieldControl), yieldControl);
      return { ...read, image: cached.path, size: svgSize(read.text) };
    } catch (error) {
      return { text: null, error: errorMessage(error) };
    }
  }
  if (!on && !granted(abs) && nativeWindows()) {
    try {
      const fast = await copyRasterToCache(abs, rel);
      if (fast.status === "missing") return { text: null, error: MISSING };
      if (fast.status === "tooLarge") return { text: null, error: IMAGE_TOO_LARGE };
      return { text: "", error: null, image: fast.image, stamp: fast.stamp, size: fast.size ?? null };
    } catch {
      // 回退到通用读取路径。
    }
  }
  try {
    const read = await readBinary(abs, on, yieldControl);
    if (read.status === "missing") return { text: null, error: MISSING };
    if (read.status === "tooLarge") return { text: null, error: IMAGE_TOO_LARGE };
    const bytes = read.bytes;
    if (bytes.length > MAX_IMAGE_BYTES) return { text: null, error: IMAGE_TOO_LARGE };
    const cached = await writeImageCache(rel, bytes, yieldControl);
    // 位图不进入文本编辑器；stamp 供外部变更检查比较，text 留空。
    return { text: "", error: null, image: cached.path, stamp: cached.stamp, bytes: bytes.length, size: imageHeaderSize(bytes, rel) };
  } catch (error) {
    return { text: null, error: errorMessage(error) };
  }
}

/** Put a local image on the clipboard (Windows). The viewer passes the absolute
 *  path of its appHome cache file. Clipboard needs an STA thread, so this runs
 *  through Windows PowerShell with -STA; other platforms report unsupported. */
export async function copyImage(abs) {
  if (!nativeWindows()) return { ok: false, message: "复制图片仅支持 Windows" };
  try {
    const script = `Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $i=[Drawing.Image]::FromFile('${psQuote(toNative(abs))}'); try { [Windows.Forms.Clipboard]::SetImage($i) } finally { $i.Dispose() }`;
    const r = await run("powershell", ["-STA", "-NoProfile", "-Command", script], { timeout: EXEC_TIMEOUT });
    if (r.code !== 0) return { ok: false, message: (r.stderr || r.stdout || "").trim() || "复制图片失败" };
    return { ok: true, message: "已复制图片" };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

/** Text files keep the original contract. Images additionally return a local
 *  appHome-relative `image` path; raster files also return a content `stamp`. */
export async function readText(root, rel, on = null, yieldControl = null) {
  return isRaster(rel) || isSvg(rel) ? readImage(root, rel, on, yieldControl) : readTextOnly(root, rel, on);
}

/** Refresh an SVG preview from the current editor text, including unsaved drafts. */
export async function cacheSvg(rel, text, yieldControl = null) {
  if (!isSvg(rel)) return { image: null, error: "Not an SVG file" };
  try {
    const cached = await writeImageCache(rel, await utf8BytesAsync(String(text ?? ""), yieldControl), yieldControl);
    return { image: cached.path, error: null };
  } catch (error) {
    return { image: null, error: errorMessage(error) };
  }
}

// 远程写文件：Herdr 的 writeTextFile 只支持本机，这里用 hc exec 在远程执行
// PowerShell / sh，把文本 base64 分块写入临时文件，成功后原子替换原文件。
// Windows 命令行上限约 32767 字符，每块 12 KB 原文（base64 约 16 KB）留足余量。
const REMOTE_CHUNK = 12288;
const MAX_REMOTE_SAVE = 131072;

// QuickJS 里不依赖 TextEncoder/btoa：手写 UTF-8 字节与 base64。
function utf8Bytes(text) {
  const bytes = [];
  const s = String(text ?? "");
  for (let i = 0; i < s.length; i++) {
    const code = s.codePointAt(i);
    if (code > 0xffff) i += 1;
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 63));
    else if (code < 0x10000) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
  }
  return bytes;
}

// Image-cache conversion also needs to yield: a large SVG must not cancel its
// own read task while building the byte array.
async function utf8BytesAsync(text, yieldControl) {
  const bytes = [];
  const s = String(text ?? "");
  for (let i = 0; i < s.length; i++) {
    if (yieldControl && i > 0 && i % 65536 === 0) await yieldControl();
    const code = s.codePointAt(i);
    if (code > 0xffff) i += 1;
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 63));
    else if (code < 0x10000) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
  }
  return bytes;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function base64(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2];
    out += B64[b0 >> 2];
    out += B64[((b0 & 3) << 4) | (b1 === undefined ? 0 : b1 >> 4)];
    out += b1 === undefined ? "=" : B64[((b1 & 15) << 2) | (b2 === undefined ? 0 : b2 >> 6)];
    out += b2 === undefined ? "=" : B64[b2 & 63];
  }
  return out;
}

const shQuote = (p) => `'${String(p).replace(/'/g, "'\\''")}'`;

async function remoteWrite(abs, text, on) {
  const bytes = utf8Bytes(text);
  if (bytes.length > MAX_REMOTE_SAVE) {
    return { ok: false, reason: "too_large", message: "远端文件超过 128 KB，暂不支持保存" };
  }
  const kind = await remoteShell(on);
  const tmp = `${abs}.herdr-tmp`;
  const chunks = Math.max(1, Math.ceil(bytes.length / REMOTE_CHUNK));
  try {
    for (let i = 0; i < chunks; i++) {
      const b64 = base64(bytes.slice(i * REMOTE_CHUNK, (i + 1) * REMOTE_CHUNK));
      let r;
      if (kind === "windows") {
        const script = i === 0
          ? `[IO.File]::WriteAllBytes('${psQuote(tmp)}', [Convert]::FromBase64String('${b64}'))`
          : `$b=[Convert]::FromBase64String('${b64}'); $fs=[IO.File]::Open('${psQuote(tmp)}','Append'); $fs.Write($b,0,$b.Length); $fs.Close()`;
        r = await run("powershell", ["-NoProfile", "-Command", script], { timeout: EXEC_TIMEOUT, on });
      } else {
        r = await run("sh", ["-c", `printf %s '${b64}' | base64 -d ${i === 0 ? ">" : ">>"} ${shQuote(tmp)}`], { timeout: EXEC_TIMEOUT, on });
      }
      if (r.code !== 0) throw new Error((r.stderr || "").trim() || "Cannot write the file");
    }
    // 临时文件写完整后再替换，写一半失败时原文件不动。
    const mv = kind === "windows"
      ? await run("powershell", ["-NoProfile", "-Command", `Move-Item -LiteralPath '${psQuote(tmp)}' -Destination '${psQuote(abs)}' -Force`], { timeout: EXEC_TIMEOUT, on })
      : await run("sh", ["-c", `mv -f ${shQuote(tmp)} ${shQuote(abs)}`], { timeout: EXEC_TIMEOUT, on });
    if (mv.code !== 0) throw new Error((mv.stderr || "").trim() || "Cannot replace the file");
    return { ok: true };
  } catch (error) {
    try {
      if (kind === "windows") await run("powershell", ["-NoProfile", "-Command", `Remove-Item -LiteralPath '${psQuote(tmp)}' -Force -ErrorAction SilentlyContinue`], { timeout: EXEC_TIMEOUT, on });
      else await run("sh", ["-c", `rm -f ${shQuote(tmp)}`], { timeout: EXEC_TIMEOUT, on });
    } catch {}
    return { ok: false, reason: "error", message: errorMessage(error) };
  }
}

/** Save only when the disk still matches `expected`; never write on a mismatch.
 *  A rejected writeTextFile means the snapshot went stale, so it is a conflict.
 *  本机走 writeTextFile（原子）；远程走 hc exec 分块写临时文件再替换。 */
export async function saveText(root, rel, text, expected, on = null, yieldControl = null) {
  if (typeof text !== "string") return { ok: false, reason: "error", message: "Nothing to save" };
  const abs = absPath(root, rel);
  if (!abs) return { ok: false, reason: "error", message: "No file" };
  const want = expected === undefined ? null : expected;

  try {
    const current = await readText(root, rel, on, yieldControl);
    if (current.error === MISSING) {
      // A missing file only matches a new-file snapshot (expected null).
      if (want !== null) return { ok: false, reason: "conflict", message: "The file changed on disk" };
    } else if (current.error) {
      return { ok: false, reason: "unreadable", message: current.error };
    } else if (current.text !== want) {
      return { ok: false, reason: "conflict", message: "The file changed on disk" };
    }

    if (on) return await remoteWrite(abs, text, on);
    try {
      await writeTextFile(abs, text, want);
      return { ok: true };
    } catch {
      return { ok: false, reason: "conflict", message: "The file changed on disk" };
    }
  } catch (error) {
    return { ok: false, reason: "error", message: errorMessage(error) };
  }
}

/** Git status marks keyed by absolute POSIX path. Not a repository: null root
 *  and no marks, not an error. */
export async function gitMarks(root, on = null) {
  const result = { repoRoot: null, marks: {} };
  try {
    const cwd = absPath(root, "");
    if (!cwd) return result;
    const top = await run("git", ["rev-parse", "--show-toplevel"], { cwd: toNative(cwd), timeout: EXEC_TIMEOUT, on });
    if (top.code !== 0) return result;
    const repoRoot = toPosix(top.stdout).trim().replace(/\/+$/, "");
    if (!repoRoot) return result;
    result.repoRoot = repoRoot;

    // --no-optional-locks and core.fsmonitor=false keep the user's own git
    // commands from fighting this scan (mods/files/main.js:27).
    const status = await run("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: toNative(repoRoot), timeout: EXEC_TIMEOUT, on });
    if (status.code !== 0) return result;

    for (const entry of status.stdout.split("\0").filter(Boolean).slice(0, TOTAL)) {
      const xy = entry.slice(0, 2);
      const file = entry.slice(3);
      if (!file) continue;
      const mark = xy === "??" || xy.includes("A") ? "A" : xy.includes("U") ? "U" : xy.includes("D") ? "D" : "M";
      result.marks[`${repoRoot}/${toPosix(file)}`] = mark;
    }
    return result;
  } catch {
    return result;
  }
}

// Non-git fallback: every file under root, skipping the usual generated trees.
async function windowsFiles(abs, on = null) {
  const script = "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Recurse -File -Force -ErrorAction SilentlyContinue | Where-Object { $_.FullName -notmatch '[\\\\/](\\.git|node_modules|\\.venv|dist|out)([\\\\/]|$)' } | Select-Object -First 5000 | ForEach-Object { $_.FullName.Substring($p.TrimEnd('\\').Length + 1) }) | ConvertTo-Json -Compress } '" + psQuote(toNative(abs)) + "'";
  const r = await run("powershell", ["-NoProfile", "-Command", script], { timeout: EXEC_TIMEOUT, on });
  if (r.code !== 0) return [];
  const parsed = JSON.parse(r.stdout || "[]");
  const list = Array.isArray(parsed) ? parsed : [parsed];
  return list.map(item => toPosix(String(item))).filter(Boolean);
}

async function posixFiles(abs, on = null) {
  const script = 'find . \\( -name .git -o -name node_modules -o -name .venv -o -name dist -o -name out \\) -prune -o -type f -print | head -n 5000';
  const r = await run("sh", ["-c", script, "files", abs], { cwd: abs, timeout: EXEC_TIMEOUT, on });
  if (r.code !== 0) return [];
  return String(r.stdout || "")
    .split("\n")
    .map(line => line.replace(/^\.\//, ""))
    .filter(Boolean)
    .map(toPosix);
}

/** Relative POSIX paths of the files quick-open can offer, at most 5000.
 *  Git repositories use `git ls-files`; anything else enumerates the folder. */
export async function repoFiles(root, on = null) {
  try {
    const cwd = absPath(root, "");
    if (!cwd) return [];
    let files = null;
    try {
      const r = await run("git", ["ls-files", "-z"], { cwd: toNative(cwd), timeout: EXEC_TIMEOUT, on });
      if (r.code === 0) files = String(r.stdout || "").split("\0").filter(Boolean).map(toPosix);
    } catch {
      files = null;
    }
    if (files === null) {
      if (on) files = (await remoteShell(on)) === "windows" ? await windowsFiles(cwd, on) : await posixFiles(cwd, on);
      else files = nativeWindows() ? await windowsFiles(cwd) : await posixFiles(cwd);
    }
    return files.slice(0, TOTAL);
  } catch {
    return [];
  }
}

// —— 文件树右键操作：新建、重命名、删除、复制/移动 ——
// 本机走 writeTextFile / fs 快路径，其余（含远端）经 PowerShell / sh。
// 目标已存在统一返回 reason "exists"，其它失败带命令的 stderr。
async function runShell(winScript, posixScript, posixArgs, on = null) {
  if (on) {
    return (await remoteShell(on)) === "windows"
      ? run("powershell", ["-NoProfile", "-Command", winScript], { timeout: EXEC_TIMEOUT, on })
      : run("sh", ["-c", posixScript, ...posixArgs], { timeout: EXEC_TIMEOUT, on });
  }
  return nativeWindows()
    ? run("powershell", ["-NoProfile", "-Command", winScript], { timeout: EXEC_TIMEOUT })
    : run("sh", ["-c", posixScript, ...posixArgs], { timeout: EXEC_TIMEOUT });
}

function opResult(result) {
  if (result.code === 0) return { ok: true };
  if (result.code === 3) return { ok: false, reason: "exists", message: "同名目标已存在" };
  return { ok: false, reason: "error", message: (result.stderr || "").trim() || "操作失败" };
}

/** Create one empty text file. Refuses an existing name. */
export async function createTextFile(root, rel, on = null) {
  const abs = absPath(root, rel);
  if (!abs) return { ok: false, reason: "error", message: "No file" };
  try {
    if (!on) {
      let exists = false;
      try { exists = (await readTextFile(abs)) !== null; } catch {}
      if (exists) return { ok: false, reason: "exists", message: "同名目标已存在" };
      try {
        await writeTextFile(abs, "", null);
        return { ok: true };
      } catch (error) {
        return { ok: false, reason: "error", message: errorMessage(error) };
      }
    }
    const p = toNative(abs);
    const win = `$p='${psQuote(p)}'; if (Test-Path -LiteralPath $p) { exit 3 }; [IO.File]::WriteAllText($p, '')`;
    const posix = 'p="$1"; [ -e "$p" ] && exit 3; : > "$p"';
    return opResult(await runShell(win, posix, [p], on));
  } catch (error) {
    return { ok: false, reason: "error", message: errorMessage(error) };
  }
}

/** Create one folder (parents must already exist). Refuses an existing name. */
export async function createFolder(root, rel, on = null) {
  const abs = absPath(root, rel);
  if (!abs) return { ok: false, reason: "error", message: "No folder" };
  try {
    if (!on && granted(abs)) {
      if (await fs.exists(abs)) return { ok: false, reason: "exists", message: "同名目标已存在" };
      await fs.mkdir(abs);
      return { ok: true };
    }
    const p = toNative(abs);
    const win = `$p='${psQuote(p)}'; if (Test-Path -LiteralPath $p) { exit 3 }; [IO.Directory]::CreateDirectory($p) | Out-Null`;
    const posix = 'p="$1"; [ -e "$p" ] && exit 3; mkdir -p "$p"';
    return opResult(await runShell(win, posix, [p], on));
  } catch (error) {
    return { ok: false, reason: "error", message: errorMessage(error) };
  }
}

/** Rename/move one file or folder. Refuses an existing destination, except a
 *  case-only rename of the same path (NTFS keeps the content). */
export async function renamePath(root, fromRel, toRel, on = null) {
  const from = absPath(root, fromRel);
  const to = absPath(root, toRel);
  if (!from || !to) return { ok: false, reason: "error", message: "No path" };
  try {
    const src = toNative(from), dst = toNative(to);
    const win = `$s='${psQuote(src)}'; $d='${psQuote(dst)}'; if (((Test-Path -LiteralPath $d) -and ($d -ine $s))) { exit 3 }; Move-Item -LiteralPath $s -Destination $d -ErrorAction Stop`;
    const posix = 's="$1"; d="$2"; [ "$s" != "$d" ] && [ -e "$d" ] && exit 3; mv "$s" "$d"';
    return opResult(await runShell(win, posix, [src, dst], on));
  } catch (error) {
    return { ok: false, reason: "error", message: errorMessage(error) };
  }
}

/** Delete one file or folder (folders recursively). */
export async function deletePath(root, rel, on = null) {
  const abs = absPath(root, rel);
  if (!abs) return { ok: false, reason: "error", message: "No path" };
  try {
    const p = toNative(abs);
    const win = `Remove-Item -LiteralPath '${psQuote(p)}' -Recurse -Force -ErrorAction Stop`;
    const posix = 'rm -rf "$1"';
    return opResult(await runShell(win, posix, [p], on));
  } catch (error) {
    return { ok: false, reason: "error", message: errorMessage(error) };
  }
}

/** Copy (move=false) or move one file/folder to `dstAbs`. Refuses an existing
 *  destination so a name clash never overwrites silently. */
export async function transferPath(srcAbs, dstAbs, move, on = null) {
  const src = toNative(srcAbs), dst = toNative(dstAbs);
  if (!src || !dst) return { ok: false, reason: "error", message: "No path" };
  try {
    const win = move
      ? `$s='${psQuote(src)}'; $d='${psQuote(dst)}'; if (Test-Path -LiteralPath $d) { exit 3 }; Move-Item -LiteralPath $s -Destination $d -ErrorAction Stop`
      : `$s='${psQuote(src)}'; $d='${psQuote(dst)}'; if (Test-Path -LiteralPath $d) { exit 3 }; Copy-Item -LiteralPath $s -Destination $d -Recurse -Force -ErrorAction Stop`;
    const posix = move
      ? 's="$1"; d="$2"; [ -e "$d" ] && exit 3; mv "$s" "$d"'
      : 's="$1"; d="$2"; [ -e "$d" ] && exit 3; cp -R "$s" "$d"';
    return opResult(await runShell(win, posix, [src, dst], on));
  } catch (error) {
    return { ok: false, reason: "error", message: errorMessage(error) };
  }
}
