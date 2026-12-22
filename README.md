# herdr-kitty

A personal customization of [Herdr.app](https://herdr.dev), the desktop app, for running many Claude Code agents at once. Every agent gets a pixel-art cat, the top bar shows the session's numbers, and agents can be flagged into colored groups.

![The kitty layout: Agents on the left, session numbers on top, the Session panel on the right](docs/preview/preview.png)

<sub>A mock-up with made-up projects (`docs/preview/preview.html`), not a real screenshot.</sub>

## What you get

### Agents list (left)
- **Kittens.** Each agent gets its own cat (16 breeds plus a bow or a hat), and the cat hops while the agent works.
- **Three-line rows.** The first line is the task. The second is the folder the agent runs in now (whole path and git branch on hover), its hc name (the one for `hc attach <name>`), its terminal ID (`t141`, which `hc attach` takes too), a `⌘` slot and the time since the last change. The third holds its tags. Rows are grouped by priority: *Needs you*, *Done*, *Working*, *Idle*. Sub-agents with a terminal of their own get the same three lines.
- **Sub-agents.** Claude Code sub-agents are nested under their agent, with a ✓ when they finish. A teammate whose turn ended counts as finished too.
- **Move under….** Right click → *Move under…* puts an agent in another agent's tree, as if that one had started it.
- **Tags.** Right click → *New tag…*, or click a tag in the menu to add or remove it. An agent can have several. Its first tag colors a bar on its left, and the bar runs along all its sub-agents. Tags can be renamed, recolored and deleted.
- **Mark as unread.** The row and its tab get a blue dot until you look at the agent.
- **Plain tabs.** A tab with no agent, such as a shell or `npm run dev`, gets its own row, so every tab is one click away.
- **`hc attach` panes.** A pane attached to an agent's terminal (`hc attach <name>`) shows that agent's sub-agents and session.
- **Agents that report no status.** Claude Code asks the terminal once at start whether it takes status reports. An agent started while the machine is busy can miss that question and never report, so Herdr doesn't list it. The list finds such agents and reads their status from the session transcript: *working*, *done* or *idle*. A permission prompt still shows as *working*.
- **Dock badge.** It shows how many agents want you.

<p align="center"><img src="docs/preview/flags.png" width="420" alt="Right-click menu on an agent: unread, pin, tab actions, tags, Move under…"></p>

### Session bar (top)
- It shows the focused agent's context, the 5h and weekly usage (colored by pace, with the reset time) and the cost.
- With focus on a plain terminal, it keeps the last agent's numbers.
- The panel buttons sit on the right: Files, Changes, Session, Apple Simulator, Minesweeper.

### Session panel (right)
- "Where we left off", lines changed and artifacts.
- The PRs the session created or mentioned, with state, CI progress, review state and unresolved comments. A bare `#123` whose repo is only guessed from the folder shows once GitHub confirms that the PR exists there.
- Notion pages the session created, edited or opened, each with its title and status. A click opens the page.
- What it finds is kept per agent, so switching agents shows the results at once. The transcript is read from where the last scan stopped.

### Apple Simulator panel (right)
- iOS Simulators with Boot / Shutdown.
- *Hot reload* and *Hot restart* for every running `flutter run` on the Mac. They are enabled once the app is ready: debug runs started with `--pid-file`, as *Run* does.
- *Run* on the selected simulator in a new tab, with a run configuration picked from a dropdown. The list comes from the Dart configs in the nearest `.vscode/launch.json`, else one per Xcode scheme.
- The app's `flutter:` log lines, with a filter and line wrapping.

### Minesweeper panel (right)
- Something to do while the agents work: Easy (9 × 9), Medium (16 × 16) and Hard (16 × 30), with animations. The first click is always safe.
- Click opens a cell, right click puts a flag, and a click on a number opens the cells around it. The cat in the header starts a new game.
- **Kitty mode.** The *Kitty* switch turns mines into hissing cats, flags into fish and numbers into paw prints, tinted with the theme's colors. It works in the middle of a game too.
- The clock stops while the panel is hidden. Each level keeps its unfinished game and best time.

### Everything else
- **Shortcuts.** `Cmd+1…9` jumps to an agent, `Cmd+Shift+T` reopens a closed Claude Code session, and a middle click closes an agent (its pane) or a plain tab in the Agents list.
- **Notifications.** Toasts show the task name, the folder it runs in and the agent's cat. macOS notifications, with the Herdr icon, appear when Herdr is in the background.

## Install

```sh
brew install terminal-notifier   # optional: system notifications
./install.sh
```

`install.sh` does four things:
1. It copies the `kitty-*` mods and the `kitty` layout into `~/.config/herdr-app`.
2. It adds the shortcuts to `keys.json`.
3. It points Claude Code's `statusLine` at `~/.claude/kitty-statusline.sh`. That script feeds the session bar and panel and prints nothing, so no status bar appears in the terminal.
4. It switches Herdr to the `kitty` layout.

**Prefer tabs to the session bar?** In `~/.config/herdr-app/layouts/kitty.json`, set the `tabs` block's mod to `kitty-tabs`. That brings back Chrome-style tabs with tab groups.

## Change and back up

Edit the mods in `~/.config/herdr-app/mods/kitty-*`, then:

```sh
node --test tests/*.test.mjs                 # pure logic
herdr-app check ~/.config/herdr-app/mods/kitty-agents
./sync.sh && git add -A && git commit
```

`sync.sh` copies the live files back into this repo. It refuses to finish if your home path or user name slipped into them.

To redraw the README images after a UI change, edit `docs/preview/preview.html` and run `docs/preview/render.sh` (needs macOS and Google Chrome).

## What's where

| Path | What |
|------|------|
| `mods/kitty-agents` | Agents list: cats, sub-agents, tags, unread, slots, Dock badge |
| `mods/kitty-bar` | Session bar (top) |
| `mods/kitty-session` | Session panel |
| `mods/kitty-simulator` | Apple Simulator panel |
| `mods/kitty-mines` | Minesweeper panel |
| `mods/kitty-tabs` | Tab bar with tab groups (the alternative to `kitty-bar`) |
| `mods/kitty-toast` | Notifications |
| `layouts/kitty.json`, `keys/kitty.json` | The layout, and the `layout:kitty` section of `keys.json` |
| `statusline/` | The Claude Code status line script that writes the session data |
| `tests/` | Node tests for the pure logic |
| `tools/` | Generators for the cat sprites, usage rings, Minesweeper pictures and themes |
| `docs/` | Designs, plans, and the README preview |
