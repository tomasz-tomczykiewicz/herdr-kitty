# herdr-kitty

A personal customization of [Herdr.app](https://herdr.dev) (the desktop app) for running many Claude Code agents.

- **Kittens**: every agent in the Agents list gets its own pixel-art cat (16 breeds plus accessories), which hops while the agent works.
- **Agents list**: two-line rows (task, then space · ⌘slot · time), Claude Code subagents nested under their agent, right click → *Mark as unread*, a Dock badge with how many agents want you.
- **Shortcuts**: `Cmd+1…9` jumps to an agent, `Cmd+Shift+T` reopens a closed Claude Code session, and a middle click closes a tab.
- **Session bar** (the top bar, in place of tabs): the focused agent's context, 5h and weekly usage colored by pace, and cost; the panel buttons on the right. Back to tabs: set the `tabs` block in `layouts/kitty.json` to `kitty-tabs`.
- **Session panel** (next to Files / Changes): lines changed, "where we left off", artifacts, and PRs the session created or mentioned, with state, CI progress and unresolved review comments.
- **Apple Simulator panel** (next to Session): iOS Simulators with Boot / Shutdown, Hot reload and Hot restart for every running `flutter run` on the Mac (once it is ready: debug runs started with `--pid-file`, as Run does), Run on the selected simulator in a new tab with a run configuration picked from a dropdown (the Dart configs in the nearest `.vscode/launch.json`, else one per Xcode scheme), and the app's `flutter:` log lines with a filter.
- **Notifications**: toasts with the task name and the agent's cat; macOS notifications with the Herdr icon when Herdr is in the background.

## Install

```sh
brew install terminal-notifier   # optional: system notifications
./install.sh
```

It copies the `kitty-*` mods and the `kitty` layout into `~/.config/herdr-app`, adds the shortcuts to `keys.json`, and points Claude Code's `statusLine` at `~/.claude/kitty-statusline.sh`. That script feeds the Session panel and prints nothing, so no status bar shows. Finally it switches Herdr to the `kitty` layout.

## Change and back up

Edit the mods in `~/.config/herdr-app/mods/kitty-*`, then:

```sh
node --test tests/*.test.mjs                 # pure logic
herdr-app check ~/.config/herdr-app/mods/kitty-bar
herdr-app check ~/.config/herdr-app/mods/kitty-session
herdr-app check ~/.config/herdr-app/mods/kitty-simulator
./sync.sh && git add -A && git commit
```

`sync.sh` copies the live files back here and refuses to finish if your home path or user name slipped into them.

Layout: `mods/` (Herdr mods), `layouts/kitty.json`, `keys/kitty.json` (the `layout:kitty` section of `keys.json`), `statusline/`, `tests/`, `tools/` (generators for the cat sprites and usage rings), `docs/` (designs and plans).
