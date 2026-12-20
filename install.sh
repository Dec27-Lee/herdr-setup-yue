#!/usr/bin/env bash
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
target="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
force=0
skip_verify=0
for arg in "$@"; do
  case "$arg" in
    --force) force=1 ;;
    --skip-verify) skip_verify=1 ;;
    *) echo "unknown argument: $arg" >&2; exit 2 ;;
  esac
done

stamp="$(date +%Y%m%d-%H%M%S)"
mods=(appearance code-editor ce-tab-menu ce-tree-menu pane-equalize tabs-plus win-toast)

backup() {
  if [ -e "$1" ]; then
    cp -R "$1" "$1.bak-$stamp"
    echo "backup: $1.bak-$stamp"
  fi
}

copy_mod() {
  local name="$1" src="$repo/mods/$name" dst="$target/mods/$name"
  [ -d "$src" ] || { echo "missing source: $src" >&2; exit 1; }
  if [ -d "$dst" ]; then backup "$dst"; fi
  mkdir -p "$dst"
  cp -R "$src/." "$dst/"
  echo "copy: mods/$name"
}

merge_json() {
  local frag="$repo/fragments/$1" dst="$target/$2"
  backup "$dst"
  [ -f "$dst" ] || printf '{}\n' > "$dst"
  if ! command -v jq >/dev/null 2>&1; then
    cp "$frag" "$dst.fragment"
    echo "jq not found: merge $dst.fragment into $dst manually" >&2
    return
  fi
  local tmp
  tmp="$(mktemp)"
  if [ "$force" = 1 ]; then
    jq -s '.[0] * .[1]' "$dst" "$frag" > "$tmp"
  else
    jq -s '.[0] as $t | .[1] as $f | ($f * $t)' "$dst" "$frag" > "$tmp"
  fi
  mv "$tmp" "$dst"
  echo "merged: $2"
}

mkdir -p "$target"
for m in "${mods[@]}"; do copy_mod "$m"; done
mkdir -p "$target/layouts" "$target/themes"
for f in main-equalize.json main-equalize-style-only.json; do
  backup "$target/layouts/$f"
  cp "$repo/layouts/$f" "$target/layouts/$f"
  echo "copy: layouts/$f"
done
backup "$target/themes/vercel-soft.json"
cp "$repo/themes/vercel-soft.json" "$target/themes/vercel-soft.json"
echo "copy: themes/vercel-soft.json"
merge_json settings-fragment.json settings.json
merge_json keys-fragment.json keys.json

if [ ! -f "$target/backgrounds/wallpaper.jpg" ]; then
  echo "warning: $target/backgrounds/wallpaper.jpg is missing; add an image or set the layout root background to \"canvas\"." >&2
fi

if [ "$skip_verify" = 0 ]; then
  if command -v herdr-app >/dev/null 2>&1; then
    for m in "${mods[@]}"; do
      echo "== check mods/$m"
      herdr-app check "$target/mods/$m"
    done
    if herdr-app status >/dev/null 2>&1; then
      if command -v jq >/dev/null 2>&1; then
        errors="$(herdr-app status | jq '.errors | length')"
        [ "$errors" = "0" ] || { echo "herdr-app status errors: $errors" >&2; exit 1; }
      else
        herdr-app status | grep -q '"errors": \[\]' || echo "warning: could not confirm herdr-app status errors" >&2
      fi
      echo "OK: checks passed"
    else
      echo "warning: herdr-app status failed (is the app running?)" >&2
    fi
  else
    echo "warning: herdr-app not found in PATH; skipped checks" >&2
  fi
fi
