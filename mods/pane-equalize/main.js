// Derived from Herdr's built-in "pane" mod (0.1.18), Apache-2.0.
// Modified by Yue: equal-width panes, terminal-title priority, focus follows mouse.
// A pane's header, for layouts that frame their panes:
//   { "tab": "active", "pane": { "header": { "content": { "mod": "pane-equalize" } } } }
// Shows the program's icon (the app's program table), the agent's name or
// the terminal's title, the folder, and the agent's status; buttons split, zoom and close
// this pane. Props from the app: { pane, terminal }. Click: focus the pane.

import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme, home, layout, spaces, checking, window, focused, shared, setShared, exec, settings, appHome, readTextFile, writeTextFile } from "herdr";

// Auto-equalize: when the pane set of the shown tab changes (a split opens or a
// pane closes), give every pane in it the same width. Manual drags and swaps
// leave the set alone and are never overridden. Module scope: shared by every
// header copy, so one check is enough however many panes are open.
const paneSeen = {}; // tab id -> its pane ids, joined

function equalize() {
  if (window()?.visible === false) return; // hidden: catch up on the next visible tick
  const byTab = {};
  for (const p of panes()) (byTab[p.tab] ??= []).push(p.pane);
  const space = spaces().find((s) => s.active);
  const tab = space?.tabs.find((t) => t.active);
  for (const [tabId, list] of Object.entries(byTab)) {
    const sig = list.join(",");
    const prev = paneSeen[tabId];
    paneSeen[tabId] = sig;
    if (prev === undefined || prev === sig) continue; // first sight, or nothing changed
    if (tabId !== tab?.id || list.length < 2) continue; // only the shown tab, only when split
    for (const id of list) run("layout.resize", { id, weight: 1 });
  }
}

// Focus follows mouse: every header copy sees window mouse moves (they fire over
// terminals too) and reports its own header bounds, so together they know where
// each pane of the shown tab is. When the pointer rests on a pane for a moment,
// that pane takes the keyboard. Toggle with shared("focusFollows"); absent = on.
const hoverBounds = {}; // pane id -> { x, y, w, h } (window px, from the last move)
let hoverPending = null; // pane id the pointer rests on
let hoverSince = 0;
let hoverDoneAt = 0; // when the last hover focus ran, so the app can apply it
let headerBottom = false; // the layout puts pane headers at the bottom

// Overlays (dialogs, menus, the palette, toasts) are invisible to layout mods,
// and mouse moves still arrive from above them. `herdr-app status` lists them,
// so ask it in the background while the pointer rests and skip those moments.
let overlayOpen = false;
let overlayAt = 0; // when the last answer arrived
let overlayAsking = false;

function askOverlays() {
  if (overlayAsking) return;
  overlayAsking = true;
  const done = (open) => {
    overlayOpen = open;
    overlayAt = Date.now();
    overlayAsking = false;
  };
  exec("herdr-app", ["status"]).then(
    (r) => {
      try {
        done((JSON.parse(r.stdout).overlays ?? []).length > 0);
      } catch {
        done(false);
      }
    },
    () => done(false),
  );
}

const clampMs = (v) => Math.max(30, Math.min(1000, v));

// The bottom of the pane area: window height minus the status bar and the
// work-body padding. Mods get no geometry, so ask Windows for the client height
// (DPI-unaware, the same px as mouse events). Refreshed on demand, at most every
// 10 s; on other platforms, or when the probe fails, panes have no bottom bound.
let winH = 0;
let winAt = 0;
let winAsking = false;

function askWindowHeight() {
  if (winAsking || window()?.platform !== "windows") return;
  winAsking = true;
  const ps =
    "Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class H{[DllImport(\"user32.dll\")]public static extern bool GetClientRect(IntPtr h,out RECT r);public struct RECT{public int L;public int T;public int R;public int B;}}';" +
    " $p=Get-Process herdr-app | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1;" +
    " $r=New-Object H+RECT; [H]::GetClientRect($p.MainWindowHandle,[ref]$r) | Out-Null;" +
    " Write-Output ($r.B-$r.T)";
  exec("powershell.exe", ["-NoProfile", "-Command", ps]).then(
    (r) => {
      const h = Number(String(r.stdout).trim());
      if (h > 100) winH = h;
      winAt = Date.now();
      winAsking = false;
    },
    () => {
      winAt = Date.now();
      winAsking = false;
    },
  );
}

function nodeById(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = nodeById(child, id);
    if (found) return found;
  }
  return null;
}

function bottomLimit() {
  if (!winH) return Infinity;
  const tree = layout();
  const z = Number(settings()?.zoom ?? 1);
  const statusPx = Number(nodeById(tree, "status")?.size?.px ?? 28);
  const wb = nodeById(tree, "work-body");
  const pad = Array.isArray(wb?.padding) ? Number(wb.padding[0] ?? 8) : Number(wb?.padding ?? 8);
  return winH - (statusPx + pad) * z;
}

// Only headers of the shown tab count. Header copies of other tabs (and other
// spaces) still receive window mouse moves and sit at the same screen rects, so
// without this filter a hover could "focus" a pane in another space — which
// makes the window jump there. Bounds also expire so nothing stale is used.
const FRESH_MS = 800;

function shownTabId() {
  const space = spaces().find((s) => s.active);
  return space?.tabs.find((t) => t.active)?.id ?? null;
}

function paneUnder(pos) {
  const now = Date.now();
  const tab = shownTabId();
  if (!tab) return null;
  const tabOf = new Map(panes().map((p) => [p.pane, p.tab]));
  let best = null;
  for (const [id, b] of Object.entries(hoverBounds)) {
    if (now - b.t > FRESH_MS || tabOf.get(id) !== tab) continue;
    if (pos.x < b.x - 1 || pos.x > b.x + b.w + 1) continue; // other column
    // Only the terminal area counts: the header bar itself is not the pane.
    if (headerBottom ? pos.y > b.y : pos.y < b.y + b.h) continue;
    const nearer = best === null || (headerBottom ? b.y < hoverBounds[best].y : b.y > hoverBounds[best].y);
    if (nearer) best = id;
  }
  if (best === null || headerBottom) return best;
  // Below the pane's card is not the pane: stop at the next header in this
  // column, else at the bottom of the pane area (the status bar region).
  const mine = hoverBounds[best];
  const z = Number(settings()?.zoom ?? 1);
  const gap = Number(paneFrame(layout())?.gap ?? 8) * z;
  let bottom = bottomLimit();
  for (const [id, b] of Object.entries(hoverBounds)) {
    if (id === best || now - b.t > FRESH_MS || tabOf.get(id) !== tab) continue;
    if (b.x + b.w < mine.x || b.x > mine.x + mine.w) continue; // other column
    if (b.y <= mine.y) continue; // not below this header
    bottom = Math.min(bottom, b.y - gap);
  }
  return pos.y <= bottom ? best : null;
}

// Hover look: while the pointer is over a terminal the pane frame shows the
// desired look (veil + colored focus border); anywhere else nothing looks
// selected (veil 0, focus border the normal border colour). The desired values
// live in shared("focusLook") so the appearance panel can edit them while the
// file itself holds whatever is currently applied.
let hoverInside = null; // null until the first mouse move
let hoverInsideAt = 0; // when the pointer was last over a terminal (look grace)
let lookWroteAt = 0;
let lookFailUntil = 0;
let lastApplied = null; // what the last write asked for, to catch a layout that never applies it
const bootAt = Date.now(); // a pin timestamp older than this app run is stale

// The appearance panel writes shared("focusLookPinned") while it is open: the
// look it edits is applied live then, instead of only while the pointer rests on
// a terminal (the pointer is on the panel). A pin from a previous run is older
// than bootAt and ignored; the panel clears it when it closes.
function pinActive() {
  return Number(shared("focusLookPinned") ?? 0) > bootAt;
}

function desiredLook() {
  const l = shared("focusLook");
  if (l && typeof l === "object") return { veil: Number(l.veil ?? 0), color: String(l.color ?? "accent") };
  const pane = paneFrame(layout());
  const d = { veil: Number(pane?.veil ?? 0), color: String(pane?.focus?.color ?? "accent") };
  setShared("focusLook", d); // adopt what the layout shows now
  return d;
}

async function writeLook(veil, color) {
  try {
    const path = `${appHome()}/layouts/${shared("layout")}.json`;
    const raw = await readTextFile(path);
    if (!raw) return; // shipped layout: nothing to edit
    const tree = JSON.parse(raw);
    const pane = paneFrame(tree);
    if (!pane) return;
    pane.veil = veil;
    pane.focus = Object.assign({}, pane.focus, { color });
    await writeTextFile(path, JSON.stringify(tree, null, 2), raw);
  } catch {
    lookFailUntil = Date.now() + 2000; // don't hammer a failing write
  }
}

function lookTick() {
  const pinned = pinActive();
  const followOn = shared("focusFollows") !== false;
  // With the feature off the look is withdrawn entirely (veil 0, no focus
  // colour), so there is nothing to wait for; otherwise wait for a mouse move.
  if (hoverInside === null && !pinned && followOn) return;
  if (followOn && !shared("focusLook")) desiredLook(); // never sweep the desired look away
  const pane = paneFrame(layout());
  if (!pane) return;
  const now = Date.now();
  // Crossing the few px between two panes must not flip the look off and on
  // again: every flip rewrites the layout file and the app reloads it, which is
  // the most expensive thing this mod does. Stay "inside" for a moment after
  // the pointer was last over a terminal.
  const recent = now - hoverInsideAt < 200;
  const inside = followOn && (pinned || ((hoverInside || recent) && !overlayOpen));
  const off = String(pane.border?.color ?? "#ffffff00");
  const want = inside ? desiredLook() : null;
  const wantVeil = inside ? want.veil : 0;
  const wantColor = inside ? want.color : off;
  const curVeil = Number(pane.veil ?? 0);
  const curColor = String(pane.focus?.color ?? "");
  if (Math.abs(curVeil - wantVeil) < 0.005 && curColor === wantColor) {
    lastApplied = null;
    return;
  }
  if (now - lookWroteAt < 120 || now < lookFailUntil) return; // coalesce bursts
  if (lastApplied && Math.abs(lastApplied.veil - wantVeil) < 0.005 && lastApplied.color === wantColor) {
    lookFailUntil = now + 1000; // we wrote this and the layout still differs: back off
    return;
  }
  lookWroteAt = now;
  lastApplied = { veil: wantVeil, color: wantColor };
  void writeLook(wantVeil, wantColor);
}

function hoverTick() {
  lookTick();
  if (hoverPending === null) return;
  const now = Date.now();
  const rest = clampMs(Number(shared("focusFollowsDelayMs") ?? 100)); // ms the pointer must rest
  if (now - hoverSince < rest) return; // the pointer is still moving through
  if (now - hoverDoneAt < 80) return; // let the previous focus land
  if (shared("focusFollows") === false) { hoverPending = null; return; }
  if (window()?.active === false) { hoverPending = null; return; } // another app has the keyboard
  // A dialog, menu or toast has the pointer: the pane under it must not take focus.
  if (now - overlayAt > 1200) {
    askOverlays();
    return; // keep the pending pane; the answer lands within a tick or two
  }
  const target = hoverPending;
  hoverPending = null;
  if (overlayOpen) return;
  // The tab can change while the pointer rests; never focus into another space.
  if (new Map(panes().map((p) => [p.pane, p.tab])).get(target) !== shownTabId()) return;
  const f = focused();
  if (!f || f.pane === target) return;
  hoverDoneAt = now;
  run("pane.focus", { pane: target });
}

// Match the first visible tab frame, including the active child of a stack.
function paneFrame(node) {
  if (!node || node.hidden) return null;
  if (node.content?.tab && node.content.pane) return node.content.pane;
  let children = node.children ?? [];
  if (node.type === "stack") {
    const visible = children.filter(child => !child.hidden);
    children = [visible.find(child => child.id === node.active) ?? visible[0]];
  }
  for (const child of children) {
    const frame = paneFrame(child);
    if (frame) return frame;
  }
  return null;
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

export default class Pane extends View {
  init(_props, cx) {
    this.hovered = false;
    if (checking()) return;
    cx.timer.every(500, () => equalize());
    cx.timer.every(30, () => hoverTick());
    askWindowHeight();
    if (!shared("focusLook")) desiredLook(); // adopt before the pointer can turn the look off
  }

  me() {
    return panes().find((p) => p.pane === props()?.pane);
  }

  button(t, id, icon, command, args) {
    return div()
      .id(id)
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(svg(`mods/pane-equalize/${icon}.svg`).size(14));
  }

  render(cx) {
    const t = theme();
    const p = this.me();
    if (!p) return div();
    // A name someone gave the pane, else the terminal's own title (Claude Code
    // sets it to the session's name), else the program's name.
    const name = p.name || p.title || ((p.program?.agent || p.program?.shell) && p.program.name) || p.program?.name || "shell";
    const pic = icon(p.program, 14, t.dim);
    const st = p.status;
    const pane = p.pane;
    const frame = paneFrame(layout());
    const bottom = frame?.header?.position === "bottom";
    // The card's rounded corner does not clip its header, so a square header
    // leaves a small square in each corner outside the arc. Round the header's
    // outer corners to match the card (its border sits inside the radius).
    const headRadius = Math.max(0, Number(frame?.radius ?? 0) - Number(frame?.border?.width ?? 0));
    headerBottom = bottom; // the hit test keeps the header bar out
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .px(10)
      .gap(8)
      .items_center()
      .bg(t.background)
      .when(headRadius > 0, el => bottom
        ? el.rounded_bl(headRadius).rounded_br(headRadius)
        : el.rounded_tl(headRadius).rounded_tr(headRadius))
      .when(bottom, el => el.border_t(1))
      .when(!bottom, el => el.border_b(1))
      .border_color(t.border)
      .text_size(12)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .on_window_mouse_move((e) => {
        if (!e.bounds) return;
        hoverBounds[pane] = { x: e.bounds.x, y: e.bounds.y, w: e.bounds.width, h: e.bounds.height, t: Date.now() };
        if (e.pressed_button) {
          hoverPending = null; // dragging: never steal the focus
          return;
        }
        const target = paneUnder(e.position);
        hoverInside = target !== null;
        if (hoverInside) hoverInsideAt = Date.now();
        if (Date.now() - overlayAt > 1200) askOverlays(); // warm the answer before the rest is over
        if (target === null) {
          hoverPending = null;
        } else if (target !== hoverPending) {
          hoverPending = target;
          hoverSince = Date.now();
          if (Date.now() - winAt > 10000) askWindowHeight(); // the window may have been resized
        }
      })
      .when(Boolean(pic), (el) => el.child(pic))
      .child(div().flex_none().truncate().max_w(260).font_medium().text_color(t.foreground).child(name))
      .child(div().flex_1().truncate().text_color(t.dim).child(folder(p.cwd)))
      .when(st === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(st === "blocked", el => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(st === "done", el => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(this.hovered, el => el
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane })));
  }
}
