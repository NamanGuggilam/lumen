#!/bin/zsh
# Install the freshly built Lumen into /Applications: quit it gracefully (session saves), replace the app from the
# .dmg in dist/, relaunch. User data lives in ~/Library/Application Support/Lumen and is never touched.
set -euo pipefail
DMG=${1:-$(ls -t dist/Lumen-*-arm64.dmg | head -1)}
[ -f "$DMG" ] || { echo "no dmg in dist/"; exit 1; }
if pgrep -xq Lumen || pgrep -f "/Applications/Lumen.app/Contents/MacOS/Lumen" >/dev/null; then
  osascript -e 'tell application "Lumen" to quit' >/dev/null 2>&1 || true
  for i in {1..40}; do pgrep -f "/Applications/Lumen.app/Contents/MacOS/Lumen" >/dev/null || break; sleep 0.25; done
  if pgrep -f "/Applications/Lumen.app/Contents/MacOS/Lumen" >/dev/null; then echo "Lumen did not quit; not replacing it"; exit 1; fi
fi
MNT=$(mktemp -d /tmp/lumen-mnt-XXXX)
hdiutil attach -nobrowse -readonly -mountpoint "$MNT" "$DMG" -quiet
trap 'hdiutil detach "$MNT" -quiet || true; rmdir "$MNT" 2>/dev/null || true' EXIT
STAGE=/Applications/.Lumen-new.app
rm -rf "$STAGE"
ditto "$MNT/Lumen.app" "$STAGE"
rm -rf /Applications/Lumen.app
mv "$STAGE" /Applications/Lumen.app
echo "installed: $(stat -f '%Sm' /Applications/Lumen.app/Contents/Resources/app.asar)"
open -a /Applications/Lumen.app
