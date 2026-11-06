#!/usr/bin/env bash
# Production-VMP-sign the castLabs Electron used by `npm run dev`, via castLabs EVS.
# Only needed if a service (e.g. Spotify) rejects the development VMP signature ECS ships with.
# Prereq (one time, done by you): see docs/DRM-SETUP.md — EVS account + `castlabs-evs` in ~/.lumen-evs.
# Re-run after every `npm install` (it replaces node_modules/electron/dist).
set -euo pipefail
VENV="${LUMEN_EVS_VENV:-$HOME/.lumen-evs}"
if [ ! -x "$VENV/bin/python" ]; then
  echo "EVS client not found at $VENV. Follow docs/DRM-SETUP.md first." >&2
  exit 1
fi
DIST="$(cd "$(dirname "$0")/.." && pwd)/node_modules/electron/dist"
echo "VMP-signing $DIST (streaming signature)…"
"$VENV/bin/python" -m castlabs_evs.vmp sign-pkg "$DIST"
"$VENV/bin/python" -m castlabs_evs.vmp verify-pkg "$DIST"
