#!/usr/bin/env bash
# Renders AppIcon.iconset from the SVGs next to this file.
# Needs a headless Chromium: set CHROME, or have Playwright's chromium_headless_shell installed.
set -euo pipefail
D=$(cd "$(dirname "$0")" && pwd)
S=$(mktemp -d)
trap 'rm -rf "$S"' EXIT
CH=${CHROME:-$(ls -d ~/Library/Caches/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell 2>/dev/null | tail -1)}
[ -x "$CH" ] || { echo "No headless Chromium found; set CHROME" >&2; exit 1; }
SET=$D/AppIcon.iconset
rm -rf "$SET"; mkdir -p "$SET"

render() { # svg px out
  printf '<html><body style="margin:0;background:transparent"><img src="file://%s" width="%s" height="%s" style="display:block"></body></html>' "$1" "$2" "$2" > "$S/p.html"
  "$CH" --headless --disable-gpu --hide-scrollbars --default-background-color=00000000 \
    --allow-file-access-from-files --force-device-scale-factor=1 --window-size="$2,$2" \
    --screenshot="$3" "file://$S/p.html" >/dev/null 2>&1
}

while read -r px name; do
  src=$D/muse-icon.svg
  if [ "$px" -le 32 ]; then src=$D/muse-icon-small.svg; fi
  render "$src" "$px" "$SET/$name.png"
done <<EOF
16 icon_16x16
32 icon_16x16@2x
32 icon_32x32
64 icon_32x32@2x
128 icon_128x128
256 icon_128x128@2x
256 icon_256x256
512 icon_256x256@2x
512 icon_512x512
1024 icon_512x512@2x
EOF

for f in "$SET"/*.png; do
  echo "$(basename "$f") $(sips -g pixelWidth -g hasAlpha "$f" | tail -2 | awk '{printf "%s ", $2}')"
done
# Check the set is complete enough for iconutil (Electrobun runs it at build time).
iconutil -c icns "$SET" -o "$S/AppIcon.icns"
