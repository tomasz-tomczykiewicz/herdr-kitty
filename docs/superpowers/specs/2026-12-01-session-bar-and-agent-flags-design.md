# Session bar and agent flags — design

Approach picked by the user 2026-12-01 (approach 1, flags shown as variant A).

## Why
The user switches between agents in the Agents sidebar, never in the tab bar, so the tabs in the
top bar only repeat the sidebar. The space is worth more showing the session numbers that matter
all the time: context, the 5 h and weekly limits, cost. Today those sit in the Session panel, which
is usually closed. Tab groups (colored, named) were the only way to mark related work; the user
wants that on agents instead ("flag an agent: it gets a color and its group").

## Goals
- Top bar (`tabs` block in `layouts/kitty.json`, 42 px, window drag) keeps its size and the panel
  buttons on the right (Files, Changes, Session, Apple Simulator; window buttons on Windows; macOS
  traffic-light padding). The tabs on the left are replaced by session info for the focused agent:
  Context %, 5 h usage % (with reset time), weekly usage % (with reset), cost.
- Session panel (kitty-session) drops the rings card (Context / Usage 5h / Week) and the cost tile.
  It keeps the hero, recap, lines changed, artifacts, PRs.
- Agents sidebar lists tabs that have no agent too (a plain terminal, a `flutter run` started from
  the Apple Simulator panel), so every tab can still be reached.
- Agents can be flagged with a group (name + color). A flagged row shows a colored bar on its left
  edge and the group name in its second line. List order does not change (variant A).

## Non-goals
- Grouping the Agents list by flag (variant B: groups as sections). The user may ask for it later.
- Dragging rows to reorder, tab groups on the bar.
- Deleting kitty-tabs: it stays in the repo, out of the layout.

## Anti-goals
- Going back to tabs must be one line in `layouts/kitty.json` (`tabs` block content back to
  `kitty-tabs`). Nothing kitty-tabs needs may be removed or changed incompatibly.
- The bar must not slow the app: no file reads faster than kitty-session does today.

## Approaches (picked: 1)
1. **New mod `kitty-bar` (picked).** Session info + panel buttons + window controls in a new mod;
   the layout's `tabs` block points at it. kitty-tabs untouched. Rollback is one line.
2. Rebuild kitty-tabs in place. One mod fewer, but rollback means reverting commits and the tab
   group / drag code stays dead inside it.

## Design

### kitty-bar (new mod, `place: none`, title "Session bar")
- Left: the focused agent's numbers, from the same file kitty-session reads
  (`~/.cache/kitty-herdr/sessions/<terminal>.json`, written by the status line hook). Same rules
  as kitty-session: the target is the focused agent, or the last one focused when focus is on a
  non-agent; a session with no status line yet shows the account limits from the freshest other
  session file (`newSession`), without context and cost. 5 h and weekly are colored by pace
  (`pace.js`), context by level (≥80 red, ≥50 amber), like the rings today. Reset text and the pace
  hint as in kitty-session (hint as tooltip).
- Pure code reused by copy (a mod can't import another mod's files): `pace.js` and `limits.js`
  copied from kitty-session, with a test that the copies match (like menu.js / unread.js).
- Right: the panel buttons and window buttons exactly as kitty-tabs draws them today (move the
  code; icons `session.svg`, `simulator.svg`, `win-*.svg` copied into kitty-bar). The "+" new-tab
  button (opens `new-menu`) moves with them.
- Refresh: re-read the session file when the focused agent changes and every 5 s while the window
  is shown (kitty-session's interval today, builder checks the exact value).
- The whole bar stays a window drag area (the layout block already has `window_drag: true`).
- No agent focused yet (focus on a tab-less terminal from the start): show the account limits from
  the freshest session file, like a new session (builder's call). No session files at all: the left
  side is empty.
- The bar shows no tab status, unread dots or ⌘1–9 slots: those live in Agents (builder's call).

### kitty-session
- Remove the gauges card and the cost tile. Lines changed stays (as a tile on its own).
- The "New session" note about limits coming from another agent goes too (the bar shows the
  limits now). Its other notes stay.

### Agents: tabs without an agent
- A tab with no agent in any of its panes gets a row in its space group (grouped view) or in the
  Idle section (priority view). Label: the tab's name, else its lead pane's program name or title;
  second line: space (when no header shows it) and the lead terminal's address.
- Icon: the program icon if Herdr has one, else a plain terminal glyph. No kitten.
- Click focuses the tab's lead pane. Right-click opens the shared menu (menu.js) with the tab
  items (Rename tab, New tab, Close tab) and Flag items; no unread/pin items (no agent).
- They don't get ⌘1–9 slots and don't count for the dock badge.
- A tab with an agent and another pane (e.g. agent + `flutter run`) shows only the agent's row; the
  other pane is reached through that tab (builder's call).
- Tab management without the strip (builder's call): agent rows already get Rename / New / Close tab
  from the shared menu (their tab), "+" in the bar opens new-menu. Tab drag-reorder is dropped: the
  tab order is not visible anywhere any more.

### Agents: flags
- State: shared `kitty.agentFlags` = `{ groups: [{id, name, color}], flags: {address → groupId},
  seen: {address → ms last seen live} }` (`seen` drives the 7-day cleanup; builder's call).
  Address = the agent's terminal address; for a tab-without-agent row, its lead terminal.
  Colors: the same palette as tab groups (`COLORS`/`hexOf` in kitty-tabs/groups.js), copied.
- Menu (shared menu.js, so kitty-tabs' copy stays identical; `menuItems` shows Flag items only when
  given the flags state, which kitty-tabs never passes, so its menu is unchanged): "Flag" items after a separator —
  "Add to new group…" (opens a name dialog, like kitty-tabs' group name editor, with a color),
  "Add to <group>" for each existing group, "Remove flag" when flagged. Group rename / recolor /
  delete: right-click on the group name in a row's second line? → builder's call where; must exist.
- Row: a 3 px bar in the group color on the row's left edge; the group name, in the group color,
  first in the second line ("CV · work · ⌘5 · 11m").
- Claude sub-agent rows (transcript sub-agents with no terminal of their own) get no flag.
- Start-up migration, once (a marker in kitty-agents' localStorage): every tab in a tab group (`kitty.tabGroups`) passes its group to the
  agents in that tab (and to the tab's row when it has no agent). Tab groups state is left as is.
  After that the two never sync: flags and tab groups are independent (rollback shows the old tab
  groups). Migrated groups get fresh ids; a later group with the same name stays separate.
- Flags of terminals that no longer exist are dropped after 7 days (same idea as unread marks);
  a group with no flagged terminal stays until deleted.

## Left to the builder
Exact layout and sizes in the bar (compact text with colored % vs mini rings), the name dialog's
look, where group rename/recolor/delete lives, the terminal glyph, test split.
