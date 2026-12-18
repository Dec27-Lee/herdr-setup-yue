// Windows 通知版 toast：
// Herdr 自己的通知（agent 完成/需要你、应用错误等）除了在应用内角落显示，
// 还会转发一条 Windows 系统通知（通知中心可查）。
// 布局根节点写 "toast": "win-toast" 选用本 mod；不写则继续用自带 toast。
//
// Windows 对桌面程序的通知要求一个已注册的 AppUserModelID（AUMID）：
// 这里用 HKCU\Software\Classes\AppUserModelId\Herdr.Alerts 登记显示名，
// 首次通知时自动创建，之后系统会把它显示为来自 "Herdr"。
//
// 文案：agent 状态通知改成中文「工作区 · 标签」+「状态 · 终端标题」。
// Herdr 原文案是 "An agent needs you" / "Claude Code finished" + "space / tab"，
// 状态从原标题判断（实时 agent.status 在通知到达时可能已经变了），
// 详情尽量从 agents()/panes() 取，取不到就用原文 body 解析出工作区/标签。
// 转发哪些状态由 shared("win-toast.kinds") 决定，默认 ["blocked", "done"]。
// Herdr 窗口在前台（window().active）时不发系统通知：应用内 toast 已经能看见，
// 再弹 Windows 横幅就重复了。

import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, run, theme, hc, checking, agents, panes, spaces, shared, window as herdrWindow } from "herdr";

const DOT = { error: "blocked", warning: "working", success: "done", info: "accent" };

const AUMID = "Herdr.Alerts";
const MAX_BODY = 400;

const STATE = {
  blocked: { text: "需要你处理", level: "warning" },
  done: { text: "已完成", level: "success" },
  working: { text: "运行中", level: "info" },
  idle: { text: "空闲", level: "info" },
};

// 转发到 Windows 的 agent 状态。默认「已完成 + 需要你处理」；
// 想只收需要处理的，把 shared.json 里的 "win-toast.kinds" 改成 ["blocked"]。
function allowedKinds() {
  const k = shared("win-toast.kinds");
  return Array.isArray(k) && k.length ? k : ["blocked", "done"];
}

const xml = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

// 通知对应的状态：Herdr 的 agent 通知标题是 "<程序名> needs you" / "<程序名> finished"，
// 程序名未知时是 "An agent needs you"。非 agent 通知（应用错误等）返回 null，保持原文。
function stateFromTitle(title) {
  const s = String(title ?? "");
  if (/\bneeds you\b/i.test(s)) return "blocked";
  if (/\bfinished\b/i.test(s)) return "done";
  return null;
}

// 同一地址在 agents()/panes() 里的匹配（远程带 machine/ 前缀）。
const sameAddr = (a, b) => Boolean(a && b) && (a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`));

function findAgent(addr) {
  if (!addr) return null;
  try { return agents().find((a) => sameAddr(a.address, addr) || a.pane === addr) ?? null; }
  catch { return null; }
}

function findPane(addr) {
  if (!addr) return null;
  try { return panes().find((p) => sameAddr(p.terminal, addr) || sameAddr(p.pane, addr)) ?? null; }
  catch { return null; }
}

// pane 属于哪个工作区/标签：返回 { space, tab }。
function placeOfPane(pane) {
  if (!pane?.tab) return null;
  try {
    for (const sp of spaces()) {
      for (const t of sp.tabs ?? []) {
        if (t.id === pane.tab || sameAddr(t.id, pane.tab)) return { space: sp.name, tab: t.name };
      }
    }
  } catch {}
  return null;
}

// 原文 body "space / tab"（Herdr 的 agent 通知固定格式）。解析失败返回 null。
function parseRawBody(body) {
  const s = String(body ?? "").trim();
  const i = s.lastIndexOf(" / ");
  if (i <= 0) return null;
  const space = s.slice(0, i).trim();
  const tab = s.slice(i + 3).trim();
  return space && tab ? { space, tab } : null;
}

function enrich(p) {
  const raw = { title: p.title, body: p.body, level: p.level, state: null, kind: null };
  if (/needs login/i.test(p.body ?? "")) return raw;
  const state = stateFromTitle(p.title);
  if (!state) return raw;

  const args = p?.action?.args ?? {};
  const addr = args.agent ?? args.terminal ?? null;
  const agent = findAgent(addr);
  const pane = agent ? null : findPane(addr);
  const info = STATE[state] ?? { text: state, level: p.level };

  const place = (agent && { space: agent.space_name, tab: agent.tab_name })
    || (pane && placeOfPane(pane))
    || parseRawBody(p.body);
  const termTitle = agent?.title || agent?.pane_name || pane?.title || pane?.name || "";

  const headline = place ? [place.space, place.tab].filter(Boolean).join(" · ") : "";
  const body = [info.text, termTitle].filter(Boolean).join(" · ");
  return {
    title: headline || p.title,
    body: body || p.body,
    level: info.level ?? p.level,
    state,
    kind: state,
    agent,
  };
}

// 同一条通知在 1.2 秒内重复投递时只发一次 Windows 通知。
let last = { key: "", at: 0 };

function forward(p, v) {
  if (!p || (!v.title && !v.body)) return;
  // 窗口在前台：应用内 toast 已经可见，不再发系统通知（也没有窗口信息时照常转发）。
  if (herdrWindow()?.active) return;
  // agent 状态类通知按 kinds 过滤；应用错误等其他通知照常转发。
  if (v.kind && !allowedKinds().includes(v.kind)) return;
  const title = String(v.title ?? "").replace(/\s+/g, " ").trim() || "Herdr";
  const body = String(v.body ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_BODY);
  const key = `${title}\n${body}`;
  const now = Date.now();
  if (key === last.key && now - last.at < 1200) return;
  last = { key, at: now };

  const toastXml = `<toast><visual><binding template="ToastText02"><text id="1">${xml(title)}</text>${body ? `<text id="2">${xml(body)}</text>` : ""}</binding></visual><audio silent="true"/></toast>`;
  const script = `
$ErrorActionPreference = 'Stop'
$key = 'HKCU:\\Software\\Classes\\AppUserModelId\\${AUMID}'
if (-not (Test-Path $key)) { New-Item -Path $key -Force | Out-Null }
Set-ItemProperty -Path $key -Name DisplayName -Value 'Herdr'
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$doc = New-Object Windows.Data.Xml.Dom.XmlDocument
$doc.LoadXml(@'
${toastXml}
'@)
$toast = New-Object Windows.UI.Notifications.ToastNotification $doc
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('${AUMID}').Show($toast)
`;
  // 用 hc exec 而不是 exec()：本机 exec 通道偶发永久挂起，hc 由 herdr-core
  // 直接运行且带超时。通知发不出去也不该影响应用内 toast。
  hc(["exec", "--timeout", "8", "powershell", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script]).catch(() => {});
}

export default class WinToast extends View {
  init(p, _cx) {
    if (checking() || this.sent) return;
    this.sent = true;
    const raw = p ?? props() ?? {};
    this.view = enrich(raw);
    forward(raw, this.view);
  }

  render(cx) {
    const t = theme();
    const p = props() ?? {};
    const v = this.view ?? { title: p.title, body: p.body, level: p.level };
    const login = /^([a-z0-9][a-z0-9_.-]{0,31}) needs login; run hc machine login \1$/.exec(p.body ?? "");
    const command = login ? `hc machine login ${login[1]}` : null;
    const text = (value) => p.fitHeight
      ? div().child(value)
      : div().truncate().child(typeof value === "string" ? value.split("\n", 1)[0] : value);
    return h_flex()
      .id("toast")
      .when(p.fitHeight, (el) => el.w_full().min_h(70).flex_none().py(12))
      .when(!p.fitHeight, (el) => el.size_full())
      .px(18)
      .gap(12)
      .items_center()
      .bg(t.popover)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => {
        if (p.action?.name) run(p.action.name, p.action.args ?? {});
        closeOverlay(p.overlay);
      })
      .child(p.icon ? image(p.icon).w(18).h(18).flex_none() : div().size(8).rounded(4).flex_none().bg(t[DOT[v.level] ?? "accent"]))
      .child(
        v_flex()
          .flex_1()
          .overflow_hidden()
          .child(text(login ? `机器 ${login[1]} 需要登录：运行` : v.title ?? "").font_semibold().text_size(13).text_color(t.foreground))
          .when(!login && Boolean(v.body), (el) => el.child(text(v.body).text_size(12).text_color(t.muted)))
          .when(Boolean(login), (el) => el.child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).truncate().tooltip(command).text_size(12).text_color(t.muted).child(command))
            .child(div().id("toast-login-copy").flex_none().px(6).py(3).rounded(4).bg(t.raised)
              .text_size(12).text_color(t.foreground).cursor_pointer().hover(s => s.bg(t.hover))
              .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(command); this.copied = true; cx.notify(); })
              .child(this.copied ? "已复制" : "复制"))))
      );
  }
}
