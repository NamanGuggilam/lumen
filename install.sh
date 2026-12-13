#!/bin/bash
# Installs Lumen on a Mac: downloads the latest release and puts Lumen.app in /Applications.
#   curl -fsSL https://raw.githubusercontent.com/NamanGuggilam/lumen/main/install.sh | bash
# Needs an Apple silicon Mac. Nothing else: no Xcode, no Node, no developer account.
set -euo pipefail
[ "$(uname -m)" = "arm64" ] || { echo "Lumen is built for Apple silicon Macs only."; exit 1; }
URL=$(curl -fsSL https://api.github.com/repos/NamanGuggilam/lumen/releases/latest | grep -o 'https://[^"]*arm64\.dmg' | head -1)
[ -n "$URL" ] || { echo "No release found. Build from source instead (see the README)."; exit 1; }
TMP=$(mktemp -d)
MNT="$TMP/mnt"
trap 'hdiutil detach "$MNT" -quiet 2>/dev/null || true; rm -rf "$TMP"' EXIT
echo "Downloading Lumen..."
curl -fL --progress-bar -o "$TMP/Lumen.dmg" "$URL"
mkdir "$MNT"
hdiutil attach -nobrowse -readonly -mountpoint "$MNT" "$TMP/Lumen.dmg" -quiet
if pgrep -xq Lumen; then osascript -e 'tell application "Lumen" to quit' >/dev/null 2>&1 || true; sleep 3; fi
rm -rf /Applications/Lumen.app
ditto "$MNT/Lumen.app" /Applications/Lumen.app
open -a /Applications/Lumen.app
echo "Lumen is installed in /Applications and running. Your data is kept in ~/Library/Application Support/Lumen."
