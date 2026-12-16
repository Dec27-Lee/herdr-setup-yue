// Windows 通知版 toast：
// Herdr 自己的通知（agent 完成/需要你、应用错误等）除了在应用内角落显示，
// 还会转发一条 Windows 系统通知（通知中心可查）。
// 布局根节点写 "toast": "win-toast" 选用本 mod；不写则继续用自带 toast。
//
// Windows 对桌面程序的通知要求一个已注册的 AppUserModelID（AUMID）：
// 这里用 HKCU\Software\Classes\AppUserModelId\Herdr.Alerts 登记显示名，
// 首次通知时自动创建，之后系统会把它显示为来自 "Herdr"。

import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, run, theme, hc, checking } from "herdr";

const DOT = { error: "blocked", warning: "working", success: "done", info: "accent" };

const AUMID = "Herdr.Alerts";
const MAX_BODY = 400;

const xml = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

// 同一条通知在 1.2 秒内重复投递时只发一次 Windows 通知。
let last = { key: "", at: 0 };

function forward(p) {
  if (!p || (!p.title && !p.body)) return;
  const title = String(p.title ?? "").replace(/\s+/g, " ").trim() || "Herdr";
  const body = String(p.body ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_BODY);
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
    forward(p ?? props() ?? {});
  }

  render(cx) {
    const t = theme();
    const p = props() ?? {};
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
      .child(p.icon ? image(p.icon).w(18).h(18).flex_none() : div().size(8).rounded(4).flex_none().bg(t[DOT[p.level] ?? "accent"]))
      .child(
        v_flex()
          .flex_1()
          .overflow_hidden()
          .child(text(login ? `${login[1]} needs a login: run` : p.title ?? "").font_semibold().text_size(13).text_color(t.foreground))
          .when(!login && Boolean(p.body), (el) => el.child(text(p.body).text_size(12).text_color(t.muted)))
          .when(Boolean(login), (el) => el.child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).truncate().tooltip(command).text_size(12).text_color(t.muted).child(command))
            .child(div().id("toast-login-copy").flex_none().px(6).py(3).rounded(4).bg(t.raised)
              .text_size(12).text_color(t.foreground).cursor_pointer().hover(s => s.bg(t.hover))
              .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(command); this.copied = true; cx.notify(); })
              .child(this.copied ? "Copied" : "Copy")))),
      );
  }
}
