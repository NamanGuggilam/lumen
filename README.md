# Lumen

A browser for the Mac, built on Chromium (Electron), with its own idea of how tabs should work.

![Lumen's sidebar, dark](docs/screenshots/sidebar-dark.png)

- **Spaces**: separate areas (Research, School, Personal…), each with its own colour, tabs and sign-ins
- **Tabs as a tree**: a link you open sits under the page it came from; folders, groups, pinned and locked tabs
- **A tab bar and a sidebar**: the sidebar slides in from the edge or stays put
- **A right panel** for sites you keep beside the page (Claude, music, a calendar)
- **One search box** (Cmd-T): open tabs, history, bookmarks, commands and text inside open pages
- **Zen mode**: one task, the sites that distract you blocked until you are done; shared with the dock and the notch
- **Liquid Glass look**, with a framed or a floating window
- A built-in password manager (stored encrypted, key in the Keychain), downloads, find in page, split view,
  extensions, and import of sign-ins from Chrome or Vivaldi

## Install

On an Apple silicon Mac, paste this into Terminal:

```sh
curl -fsSL https://raw.githubusercontent.com/NamanGuggilam/lumen/main/install.sh | bash
```

It downloads the latest release and puts Lumen in `/Applications`. Nothing else is needed. Run it again to update. Your data stays in `~/Library/Application Support/Lumen`. To remove it, quit Lumen and delete `/Applications/Lumen.app`.

If you download the `.dmg` from the Releases page by hand instead, macOS will refuse to open it at first, because the app is not signed with a paid Apple developer certificate: open System Settings, Privacy & Security, and choose Open Anyway.

## Part of a set

Three apps that work together on one Mac, sharing a focus mode (Zen), a day plan and one command (`desk`):

- [Lumen](https://github.com/NamanGuggilam/lumen): a browser with Spaces, a tab sidebar and a Liquid Glass look
- [Ledge](https://github.com/NamanGuggilam/ledge): a dock with live tiles, a launcher and a morning planner
- [NotchPad](https://github.com/NamanGuggilam/notchpad): notes, tasks, a clock and a Claude terminal in the notch

Each works on its own. Designed and directed by Naman Guggilam; the code was written with Claude Code.

## Build from source

Needs Node 20 or later and, for the calendar helper, the Xcode Command Line Tools.

```sh
git clone https://github.com/NamanGuggilam/lumen.git && cd lumen
npm install
npm run dev          # run it
npm run dist:mac     # make dist/Lumen-<version>-arm64.dmg
npm run typecheck && npx vitest run   # checks
```

Lumen uses the castLabs build of Electron, so sites with protected video can play once the app is signed for it
(see `docs/DRM-SETUP.md`). What changed and why is in `CHANGELOG.md`.

## Licence

MIT. See `LICENSE`.
