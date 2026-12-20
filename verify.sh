#!/usr/bin/env bash
set -euo pipefail

target="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
mods=(appearance code-editor ce-tab-menu ce-tree-menu pane-equalize tabs-plus win-toast)

command -v herdr-app >/dev/null 2>&1 || { echo "herdr-app not found in PATH" >&2; exit 1; }

for m in "${mods[@]}"; do
  echo "== check mods/$m"
  herdr-app check "$target/mods/$m"
done

if command -v jq >/dev/null 2>&1; then
  errors="$(herdr-app status | jq '.errors | length')"
  [ "$errors" = "0" ] || { echo "herdr-app status errors: $errors" >&2; exit 1; }
  echo "OK: all mods passed; herdr-app status errors = []"
else
  herdr-app status
  echo "note: install jq for an automatic errors check."
fi
