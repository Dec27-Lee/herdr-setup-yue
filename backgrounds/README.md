# Background image

The layouts reference `backgrounds/wallpaper.jpg`, which is **not included** (personal asset).

Put your own image at this path, or remove the background:

1. Set the layout root `background` to `"canvas"`.
2. Delete the 8-digit alpha colors under root `colors` (or the whole `colors` block).
3. Set the tab block's `pane.background` back to `"background"`.

See `docs/theme-style.md` §3 for details.
