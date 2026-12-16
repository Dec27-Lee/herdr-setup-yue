// IO for the code editor mod: listing, reading, conditionally writing, and git
// marks. Every exported function resolves to its contract shape and never
// throws. Paths are POSIX in and out; only native commands get backslashes.
import { hc, home, readTextFile, settings, window, writeTextFile } from "herdr";
import { platform as hostPlatform } from "process";
import * as fs from "fs/promises";
import { toNative, toPosix } from "./pure.js";

const PER_FOLDER = 500;
const TOTAL = 5000;
const MAX_FILE_BYTES = 1048576;
const MISSING = "This file is no longer available";
const BINARY = "Binary file · no text preview";
const TOO_LARGE = "File too large";
const EXEC_TIMEOUT = 8000;

// herdr 的 exec() 通道在本机会偶发永久挂起（与 hc 无关）：改用 hc exec，
// 它由 herdr-core 直接运行程序，且 --timeout 由 core 强制结束进程。
async function run(command, args, options = {}) {
  const argv = ["exec", "--timeout", String(Math.max(1, Math.ceil((options.timeout ?? EXEC_TIMEOUT) / 1000)))];
  if (options.cwd) argv.push("--cwd", options.cwd);
  argv.push(command, ...args);
  return hc(argv);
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

// fs 读取抛出的权限错误（"outside every granted read root"）回退到 exec。
function denied(error) {
  return /granted|not permitted|access is denied|EPERM|EACCES/i.test(String(error?.message ?? error));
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
    if (!dir && (d.isSymbolicLink() || d.isFIFO?.() === undefined)) {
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
async function windowsEntries(abs) {
  const script = "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))) } }) | ConvertTo-Json -Compress } '" + psQuote(toNative(abs)) + "'";
  const r = await run("powershell", ["-NoProfile", "-Command", script], { timeout: EXEC_TIMEOUT });
  if (r.code !== 0) throw new Error((r.stderr || "").trim() || "Cannot list this folder");
  const parsed = JSON.parse(r.stdout || "[]");
  const list = Array.isArray(parsed) ? parsed : [parsed];
  return list.map(e => ({ name: String(e.name), dir: !!e.dir }));
}

// POSIX: sh globs include dotfiles, .git is skipped, at most 501 names.
async function posixEntries(abs) {
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  const r = await run("sh", ["-c", script, "files", abs], { timeout: EXEC_TIMEOUT });
  if (r.code !== 0) throw new Error((r.stderr || "").trim() || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

/** List one folder. Folders first, .git ignored, at most 500 entries. */
export async function listDir(root, rel) {
  const abs = absPath(root, rel);
  if (!abs) return { entries: [], truncated: false, error: "No folder" };
  try {
    let raw = null;
    if (granted(abs)) {
      // fs 快路径：只要它抛错（权限以外的运行时差异，例如 readdir/stat 不可用）
      // 就整体回退到子进程列举，不让列表卡在个别 API 上。
      try {
        raw = await fsEntries(abs);
      } catch {
        raw = null;
      }
    }
    if (raw === null) raw = nativeWindows() ? await windowsEntries(abs) : await posixEntries(abs);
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
async function fileSize(abs) {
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

/** Read a text file: null text plus a message for missing, binary or >1 MiB files. */
export async function readText(root, rel) {
  const abs = absPath(root, rel);
  if (!abs) return { text: null, error: MISSING };
  try {
    const size = await fileSize(abs);
    if (size.missing) return { text: null, error: MISSING };
    if (size.error) return { text: null, error: size.error };
    if (size.bytes !== null && size.bytes > MAX_FILE_BYTES) return { text: null, error: TOO_LARGE };

    let text;
    if (granted(abs)) {
      try {
        text = await fs.readFile(abs, "utf8");
      } catch (error) {
        if (notFound(error)) return { text: null, error: MISSING };
        if (!denied(error)) return { text: null, error: errorMessage(error) };
        text = undefined;
      }
    }
    if (text === undefined) {
      try {
        text = await readTextFile(abs);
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

/** Save only when the disk still matches `expected`; never write on a mismatch.
 *  A rejected writeTextFile means the snapshot went stale, so it is a conflict. */
export async function saveText(root, rel, text, expected) {
  if (typeof text !== "string") return { ok: false, reason: "error", message: "Nothing to save" };
  const abs = absPath(root, rel);
  if (!abs) return { ok: false, reason: "error", message: "No file" };
  const want = expected === undefined ? null : expected;

  try {
    const current = await readText(root, rel);
    if (current.error === MISSING) {
      // A missing file only matches a new-file snapshot (expected null).
      if (want !== null) return { ok: false, reason: "conflict", message: "The file changed on disk" };
    } else if (current.error) {
      return { ok: false, reason: "unreadable", message: current.error };
    } else if (current.text !== want) {
      return { ok: false, reason: "conflict", message: "The file changed on disk" };
    }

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
export async function gitMarks(root) {
  const result = { repoRoot: null, marks: {} };
  try {
    const cwd = absPath(root, "");
    if (!cwd) return result;
    const top = await run("git", ["rev-parse", "--show-toplevel"], { cwd: toNative(cwd), timeout: EXEC_TIMEOUT });
    if (top.code !== 0) return result;
    const repoRoot = toPosix(top.stdout).trim().replace(/\/+$/, "");
    if (!repoRoot) return result;
    result.repoRoot = repoRoot;

    // --no-optional-locks and core.fsmonitor=false keep the user's own git
    // commands from fighting this scan (mods/files/main.js:27).
    const status = await run("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: toNative(repoRoot), timeout: EXEC_TIMEOUT });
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
async function windowsFiles(abs) {
  const script = "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Recurse -File -Force -ErrorAction SilentlyContinue | Where-Object { $_.FullName -notmatch '[\\\\/](\\.git|node_modules|\\.venv|dist|out)([\\\\/]|$)' } | Select-Object -First 5000 | ForEach-Object { $_.FullName.Substring($p.TrimEnd('\\').Length + 1) }) | ConvertTo-Json -Compress } '" + psQuote(toNative(abs)) + "'";
  const r = await run("powershell", ["-NoProfile", "-Command", script], { timeout: EXEC_TIMEOUT });
  if (r.code !== 0) return [];
  const parsed = JSON.parse(r.stdout || "[]");
  const list = Array.isArray(parsed) ? parsed : [parsed];
  return list.map(item => toPosix(String(item))).filter(Boolean);
}

async function posixFiles(abs) {
  const script = 'find . \\( -name .git -o -name node_modules -o -name .venv -o -name dist -o -name out \\) -prune -o -type f -print | head -n 5000';
  const r = await run("sh", ["-c", script, "files", abs], { cwd: abs, timeout: EXEC_TIMEOUT });
  if (r.code !== 0) return [];
  return String(r.stdout || "")
    .split("\n")
    .map(line => line.replace(/^\.\//, ""))
    .filter(Boolean)
    .map(toPosix);
}

/** Relative POSIX paths of the files quick-open can offer, at most 5000.
 *  Git repositories use `git ls-files`; anything else enumerates the folder. */
export async function repoFiles(root) {
  try {
    const cwd = absPath(root, "");
    if (!cwd) return [];
    let files = null;
    try {
      const r = await run("git", ["ls-files", "-z"], { cwd: toNative(cwd), timeout: EXEC_TIMEOUT });
      if (r.code === 0) files = String(r.stdout || "").split("\0").filter(Boolean).map(toPosix);
    } catch {
      files = null;
    }
    if (files === null) files = nativeWindows() ? await windowsFiles(cwd) : await posixFiles(cwd);
    return files.slice(0, TOTAL);
  } catch {
    return [];
  }
}
