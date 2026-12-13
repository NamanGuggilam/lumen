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

## The three apps together

This is one of three Mac apps made to work as a set. Each works on its own; together they share a focus mode, a
day plan and one command.

| App | What it is |
|---|---|
| [Lumen](https://github.com/NamanGuggilam/lumen) | A browser with Spaces, a tab tree and a Liquid Glass look |
| [Ledge](https://github.com/NamanGuggilam/dock) | A dock with live tiles, a Spotlight-style launcher (find apps and files, run actions, ask Claude) and a morning planner |
| [NotchPad](https://github.com/NamanGuggilam/notchpad) | Notes, tasks, a clock and a Claude terminal in the notch |

### Set up all three

1. Install them, one after the other (paste into Terminal):

   ```sh
   for app in lumen dock notchpad; do
     curl -fsSL https://raw.githubusercontent.com/NamanGuggilam/$app/main/install.sh | bash
   done
   ```

2. Let the `desk` command be found (Ledge installs it in `~/.local/bin`):

   ```sh
   echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc && source ~/.zshrc
   desk status      # should print the state of Zen and today's plan
   ```

3. Make Lumen the default browser: System Settings, Desktop & Dock, Default web browser. Links opened from the
   dock, the notch and `desk open` then land in Lumen.
4. Optional, for the parts that use Claude (the morning planner, the dock's assistant, NotchPad's ask bar and
   terminal): install [Claude Code](https://claude.com/claude-code) and sign in once by running `claude`.
5. Allow what macOS asks for the first time each app needs it (Calendar and Reminders for the plan and the clock;
   Accessibility for Ledge's window tiles).

There is nothing to connect by hand: the apps find each other through two small files and macOS notifications.

### What then works across them

- **Zen (focus mode).** Start it anywhere: the leaf button in NotchPad, the Zen tile on the dock, Lumen's Zen
  command, or `desk zen start "Problem set" 50`. All three follow: Lumen blocks the distracting sites and hides
  its extras, the dock drops to the tiles you need, and NotchPad shows the task and the time left. Ending it in
  one ends it in all. (Shared file: `~/Library/Application Support/DeskZen/state.json`.)
- **The day plan.** Ledge asks each morning what you want to get done and builds a timed plan (this part needs
  Claude Code). The dock's plan tile shows the current block, NotchPad announces each block as it starts, and
  clicking that announcement starts Zen for the block and opens its pages in Lumen.
  (Shared file: `~/Library/Application Support/Ledge/plan.json`.)
- **One command, `desk`**, for scripts and assistants:

  | Command | Does |
  |---|---|
  | `desk status` | Zen and the plan, in a few lines |
  | `desk zen start [task] [minutes]`, `desk zen stop` | Focus mode in all three |
  | `desk plan`, `desk plan change <words>` | Show today's plan; change it in plain words |
  | `desk todo done <n>` | Tick a to-do off |
  | `desk task add <words>`, `desk note add <words>` | Add to NotchPad's tasks and notes |
  | `desk open <address or words>` | Open a page or a search in Lumen |
  | `desk launcher`, `desk settings`, `desk notch [page]` | Open the dock's launcher or settings, or a NotchPad page |

- **Small links.** NotchPad's "All apps" button opens Ledge's launcher; the dock's launcher can open pages in
  Lumen; `notchpad://open/<page>` opens a NotchPad page from anywhere.

Designed and directed by Naman Guggilam; the code was written with Claude Code.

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
