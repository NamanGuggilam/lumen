# DRM / Widevine check (2026-11-05)

**Method:** a standalone probe on the project's own **Electron 45.2.3** (same build Lumen ships). It used a Chrome-like user agent (no `Electron/` token), autoplay allowed and a fresh profile, all **logged out** (no accounts available to the agent). For each preset it ran `navigator.requestMediaKeySystemAccess('com.widevine.alpha', …)`, loaded a real track page, pressed the site's play button with a user gesture, and read `audio-state-changed`, `isCurrentlyAudible()` and the page's media elements. Scripts: `scratchpad/drm/probe.js`, `sc.js` (not committed).

## Result: stock Electron has no Widevine
`com.widevine.alpha → NotSupportedError` on every site. Only `org.w3.clearkey` is available.

| Preset | Plays on stock Electron? | Evidence | Notes |
|---|---|---|---|
| **YouTube Music** | **Yes** (2/2 tracks tested) | Audible; `<video>` playing from a `blob:` MSE source | YouTube serves non-DRM streams for most music. Some licensed content may still need Widevine: UNVERIFIED, untested. |
| **Apple Music** | **Previews only** | Audible; `<audio>` playing `audio-ssl.itunes.apple.com` 30s preview | Full tracks need sign-in plus DRM (MusicKit uses Widevine in Chromium). Without Widevine, full playback won't work. Not directly tested (needs an account). |
| **Spotify** | **No** | Logged out, the page offers only "Preview / Sign up / Log in"; no media element, no audio | The Spotify web player requires Widevine for all playback. With no Widevine present it cannot play. The logged-in failure wasn't observed directly (no account). |
| **SoundCloud** | **Inconclusive** | A sign-in wall appears on load for logged-out users; no stream or licence request fired, so nothing was attempted | Most SoundCloud audio isn't Widevine-protected, so it likely works when signed in. Needs a manual check with your account. |

**Conclusion:** with stock Electron, the Music panel works well for **YouTube Music**, probably SoundCloud, and Apple Music previews only. **Spotify will not work** and full **Apple Music** won't either.

## Option: castLabs Electron for Content Security (ECS)
- **What it is:** a fork of Electron with the Widevine CDM component. It's MIT-licensed and free. [castlabs/electron-releases](https://github.com/castlabs/electron-releases)
- **Version match:** **v45.2.1+wvcus** exists, the same 45.2 line as our 45.2.3, so it's a near drop-in. The install is a GitHub tag instead of npm: `npm i -D "https://github.com/castlabs/electron-releases#v45.2.1+wvcus"`.
- **Code change:** small. Call `await components.whenReady()` after `app.whenReady()` so the CDM is downloaded and installed on first launch, then create windows. The CDM downloads at runtime and auto-updates, so first launch needs network.
- **Signing (VMP, Verified Media Path):**
  - **Development:** ECS builds come **VMP-signed for development**. Per castLabs, that works with Widevine UAT and with services that accept development clients. Whether Spotify accepts a development VMP signature is **UNVERIFIED**, and we'd test it on day one.
  - **Distribution:** production VMP signatures come from **castLabs EVS**, a free service that needs an account (`pip install castlabs-evs`, then `evs-account signup`, then `evs-vmp sign-pkg <app dir>`). A separate Google Widevine licence agreement is **no longer required** with EVS. Signing tokens must be refreshed monthly. [EVS wiki](https://github.com/castlabs/electron-releases/wiki/EVS)
  - **Order with Apple code signing:** on **macOS**, VMP-sign **before** Apple code signing. On **Windows**, VMP-sign **after** Authenticode. Linux needs no VMP. electron-builder has hooks for both.
  - **Our unsigned dev builds:** Widevine itself doesn't require Apple code signing, but some services refuse unsigned or development-VMP clients. That's to be checked per service after switching.
- **Costs and risks:**
  - We depend on castLabs shipping each Electron release. They currently trail upstream by days to weeks.
  - Packaging gets one more signing step, and the EVS account belongs to whoever ships the app.
  - Nothing else in Lumen's architecture changes.
- **Effort:**
  - About half a day to switch and verify YouTube Music, Spotify and Apple Music with your logins.
  - About half a day in Phase 8 to wire EVS signing into packaging.

**Recommendation:** ship the Music panel on stock Electron now, with YouTube Music as the default preset and Spotify and Apple Music labelled "needs DRM support". Switch to ECS when you say so. It's low-risk and reversible, but it changes the Electron dependency, so it's your call.
