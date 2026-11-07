# DRM setup (castLabs Electron + EVS)

Lumen runs on **castLabs Electron for Content Security** (`electron@45.2.1+wvcus`), which adds Google's Widevine DRM. The Widevine module downloads automatically on first launch (about 2s) and updates itself.

## Development builds: nothing to do by default
ECS binaries come **VMP-signed for development**. That's enough for many services. If a service refuses to play full tracks (Spotify is the most likely), production-sign your local dev binary with EVS below.

## One-time EVS setup (you run these; it's your account)
1. Create an isolated Python environment for the EVS client:
   ```sh
   python3 -m venv ~/.lumen-evs
   ~/.lumen-evs/bin/python -m pip install --upgrade castlabs-evs
   ```
2. Create your free EVS account. It asks for your e-mail, name, organisation (your name is fine), an account name and a password, then e-mails a confirmation code:
   ```sh
   ~/.lumen-evs/bin/python -m castlabs_evs.account signup
   ```
3. Sign the dev binary and verify the signature:
   ```sh
   cd ~/projects/lumen && npm run vmp:sign-dev
   ```
   The last line should report a valid signature. Re-run step 3 after every `npm install`.

EVS login tokens expire monthly. If signing asks for your password again, that's expected, or run `~/.lumen-evs/bin/python -m castlabs_evs.account reauth`.

## Distribution (Phase 8: wired up)
`npm run dist:mac` runs `build/afterPack.cjs`, which VMP-signs the packaged app with `castlabs_evs.vmp sign-pkg` and verifies it, **before** any Apple code signing (castLabs: "On macOS the VMP-signing needs to take place BEFORE the code-signing"). It uses the EVS client in `~/.lumen-evs` (override with `LUMEN_EVS_VENV`).
- If the client isn't there, the build still succeeds but prints `⚠ VMP signing SKIPPED`, and the app keeps the development signature (Spotify may refuse full tracks).
- After the one-time setup above (steps 1 and 2), just rebuild: `npm run dist:mac`. The build log then shows the VMP sign + verify output.
- Windows (later): VMP-sign **after** Authenticode. Linux: no VMP signing.

## Reverting
The switch is a single commit ("Switch to castLabs Electron…"). Revert it and run `npm install` to return to stock Electron.
