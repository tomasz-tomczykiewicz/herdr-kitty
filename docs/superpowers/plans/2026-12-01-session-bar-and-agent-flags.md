# Session bar and agent flags Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the tabs in Herdr.app's top bar with the focused agent's session numbers (context, 5 h, week, cost), list tab-less terminals in Agents, and let agents be flagged with a named, colored group.

**Architecture:** New mod `kitty-bar` takes the layout's `tabs` block (session numbers left, the panel buttons moved from kitty-tabs right); kitty-tabs stays untouched for rollback. kitty-session drops its rings and cost. kitty-agents gets a pure `flags.js` (state + migration), Flag items in the shared `menu.js`, flag rendering, a group dialog, and rows for tabs without an agent.

**Tech Stack:** Herdr mod API (`herdr`, `gpui-kit`, `gpui-base`; types in `~/.config/herdr-app/mods/kitty-agents/gpui-kit.d.ts`), Node test runner.

**Spec:** `docs/superpowers/specs/2026-12-01-session-bar-and-agent-flags-design.md`

## Global Constraints

- All UI text in English.
- A mod cannot import files outside its own folder; shared pure files are byte-identical copies, guarded by a test.
- `setShared` / state changes that re-render only from handlers, `cx.spawn` or `cx.timer` callbacks (never synchronously in `render`; use `cx.spawn(async () => setShared(...))` there, as kitty-agents does).
- Rollback = `layouts/kitty.json` `tabs` block content back to `{ "mod": "kitty-tabs" }`. kitty-tabs' behavior must not change: its `main.js` is not edited; its copies of `menu.js` / `unread.js` / `flags.js` only follow kitty-agents' (Flag items appear only when the flags state is passed, which kitty-tabs never does).
- Session data: `~/.cache/kitty-herdr/sessions/<terminal with / → _>.json`; refresh every 5000 ms (kitty-session's interval) plus on focus change.
- Context color by level: ≥80 `over`, ≥50 `warn`, else `ok` (`#f85149` / `#d29922` / `#3fb950`). 5 h and week colored by `pace()` level.
- Flags state: shared `kitty.agentFlags` = `{ groups: [{id, name, color}], flags: {address: groupId}, seen: {address: ms} }`; flags of addresses not live for 7 days are dropped; groups stay until deleted.
- Group colors: the `COLORS` palette of `kitty-tabs/groups.js` (same ids and hex).
- Live mods: `~/.config/herdr-app/mods/<mod>/`; repo copy via `~/herdr/sync.sh` (add `kitty-bar` to the mod list there and in `install.sh`). Tests in `~/herdr/tests/`, run with `sh -c 'node --test ~/herdr/tests/*.test.mjs'`. Check a mod with `herdr-app check <mod dir>` (2–4 min), see errors with `herdr-app status`, look with `herdr-app shot <file>.png`.
- Commits in `~/herdr` use `git -c user.email=129832903+tomasz-tomczykiewicz@users.noreply.github.com commit`. No push. No work-project names or home paths in the repo.

## Review Focus

- A focused terminal that is not an agent (plain shell, `flutter run`): the bar keeps the last agent's numbers, or account limits from the freshest session file when no agent was ever focused — never blank flicker on every focus change (Task 2).
- A session whose 5 h / week window passed its reset: shows 0% / "reset passed", like kitty-session's `liveLimits` (Task 1).
- Flag state missing, from an old shape, or with a flag pointing at a deleted group: rows render unflagged, nothing throws (Task 3).
- Migration runs once: restarting the app or rolling back and forth never duplicates groups (Task 3).
- A tab whose only pane is a mod or empty terminal (no program): its Agents row still has a readable label (Task 5).

---

### Task 1: kitty-bar pure logic

**Files:**
- Create: `~/.config/herdr-app/mods/kitty-bar/pace.js`, `limits.js` (byte copies of kitty-session's), `stats.js`
- Test: `~/herdr/tests/bar.test.mjs`

**Interfaces:**
- Produces: `barStats(session, nowSec) → { ctx: {pct, level} | null, five: {pct, level, sub, hint, elapsed} | null, week: {...same} | null, cost: string | null }` in `stats.js`. `session` is the parsed session file (or `newSession(other, now)` output); `sub` is the reset text (`"reset passed"`, `"reset 21:50"` from `s.reset`, `"reset Mon 21:50"` from `resetsAt`, or `"pace ~N%"`), `hint` the tooltip text kitty-session builds today, `cost` like `"$13.30"`.

- [ ] **Step 1: Write failing tests** in `bar.test.mjs`: copies of `pace.js` and `limits.js` equal kitty-session's; `barStats` on a session with `input.context_window.used_percentage: 31`, 5 h 21% resetting in 2 h, week 70%, `input.cost.total_cost_usd: 13.3` → `ctx {pct:31, level:"ok"}`, `cost "$13.30"`, `five.pct 21`; a 5 h window with `resetsAt` in the past → `five.pct 0`, `five.sub "reset passed"`; context 85 → level `"over"`; a `newSession` result (no input context, no cost) → `ctx null`, `cost null`, limits present; `null` session → all null.
- [ ] **Step 2: Run** `node --test ~/herdr/tests/bar.test.mjs` → FAIL (module missing).
- [ ] **Step 3: Implement** — copy the two files; write `stats.js` by moving the number logic out of `kitty-session/main.js` `gauges()` / `tiles()` (same rules, same strings).
- [ ] **Step 4: Run** the test → PASS; full suite green.
- [ ] **Step 5: Commit** (`./sync.sh` first so the repo copy exists; add `kitty-bar` to `sync.sh` / `install.sh` lists in this task).

### Task 2: kitty-bar mod and layout switch

**Files:**
- Create: `~/.config/herdr-app/mods/kitty-bar/main.js`, `mod.json` (`{ "place": "none", "title": "Session bar" }`), `jsconfig.json` + `gpui-kit.d.ts` (copy from kitty-tabs), icons `session.svg`, `simulator.svg`, `win-*.svg` (copies)
- Modify: `~/.config/herdr-app/layouts/kitty.json` (`tabs` block content → `{ "mod": "kitty-bar" }`), `~/herdr/tests/sim.test.mjs` (wiring test reads kitty-bar's main.js for the Apple Simulator button), `~/herdr/README.md` (bar line, check line)

**Interfaces:**
- Consumes: `barStats` (Task 1), `newSession` / `liveLimits`.

- [ ] **Step 1: Update the wiring test** to expect `panelButton("simulator", "Apple Simulator"` and `enabled` with `"simulator"` in `kitty-bar/main.js`, and the layout's `tabs` block on `kitty-bar`. Run → FAIL.
- [ ] **Step 2: Implement `main.js`:** right side = kitty-tabs `main.js` lines ~400–447 (traffic-light padding, `enabled`, `panelButton`, "+" new-menu button, window buttons) without the tab strip, drag and group code. Left side = Context / 5h / Week (small colored % with label and reset text, tooltip = `hint`) and cost, from `barStats`. Target terminal and fallback exactly as kitty-session's `target()` + `load()` (no agent ever focused → freshest session file via `newSession`). Read every 5000 ms and when the target changes; the file read in `cx.spawn`.
- [ ] **Step 3: Switch the layout**, run tests → PASS, `herdr-app check ~/.config/herdr-app/mods/kitty-bar` passes, `herdr-app status` has no errors, `herdr-app shot` shows the bar with numbers and the four panel buttons working.
- [ ] **Step 4: Commit.**

### Task 3: kitty-session without rings and cost

**Files:**
- Modify: `~/.config/herdr-app/mods/kitty-session/main.js`

- [ ] **Step 1:** Remove the `gauges()` card, the cost tile (lines changed stays as the only tile) and the "New session. The 5h and weekly limits…" note; drop imports that become unused (`pace`, rings images stay on disk only if still referenced — delete `rings/` if not).
- [ ] **Step 2:** Full suite green, `herdr-app check` on kitty-session passes, shot of the Session panel shows hero, recap, lines changed, artifacts, PRs.
- [ ] **Step 3: Commit.**

### Task 4: Flags state and menu items

**Files:**
- Create: `~/.config/herdr-app/mods/kitty-agents/flags.js` (copy to `kitty-tabs/flags.js`)
- Modify: `kitty-agents/menu.js` (copy to `kitty-tabs/menu.js`)
- Test: `~/herdr/tests/flags.test.mjs`, `~/herdr/tests/menu.test.mjs` (copy check covers `flags.js`)

**Interfaces:**
- Produces in `flags.js` (all pure, never mutate input, tolerate `null`/garbage state as empty):
  `COLORS`, `hexOf(colorId)` (same as groups.js);
  `groupOf(state, address) → {id, name, color} | null`;
  `newGroup(state, name, now) → { state, groupId }` (color = first unused, id `f<now>`);
  `flag(state, address, groupId)`, `unflag(state, address)`;
  `renameGroup(state, groupId, name)`, `recolorGroup(state, groupId, colorId)`, `deleteGroup(state, groupId)` (drops its flags);
  `pruneFlags(state, liveAddresses, now) → state` (same object when unchanged; updates `seen` for live flagged addresses, drops flags unseen > 7 days);
  `migrate(tabGroups, membersOf) → state` where `membersOf(spaceId, tabId) → address[]`: one flag group per tab group (name, color kept, fresh id), each member flagged.
- Produces in `menu.js`: `menuItems(target, unread, readDone, flags?)` — when `flags` is given, appends after a separator: `{id:"flag-new", label:"Add to new group…"}`, `{id:"flag:<gid>", label:"Add to <name>"}` for each group the target isn't in, and when flagged `{id:"flag-edit", label:"Edit <name>…"}`, `{id:"unflag", label:"Remove flag"}`. `runItem(id, target, api)` handles them via `api.shared/setShared("kitty.agentFlags")` and `api.openFlagDialog(groupId)` for new/edit. Target address for flags = `target.agents[0].address`, or `target.terminal` for a tab-less row (new optional field).

- [ ] **Step 1: Failing tests:** each `flags.js` function (incl. garbage input, delete drops flags, prune keeps a flag seen 6 days ago and drops one seen 8 days ago, migrate maps two tabs of one group to one flag group); `menuItems` with 3 args unchanged (existing tests), with flags → the Flag items; `runItem("flag:<g>")` writes the flag; copy check now lists `flags.js`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit.**

### Task 5: Flags and tab-less rows in Agents

**Files:**
- Modify: `~/.config/herdr-app/mods/kitty-agents/main.js`

**Interfaces:**
- Consumes: Task 4 (`flags.js`, `menuItems` 4th arg, `api.openFlagDialog`).

- [ ] **Step 1: Flags.** Pass `shared("kitty.agentFlags")` to `menuItems` (agent and sub-agent rows); `api.openFlagDialog(groupId)` opens a kitty-agents dialog overlay (`props: { flagDialog: groupId }`, like kitty-tabs' `nameEditor`: name `Input` + color swatches + Delete group button when editing). Flagged row: 3 px bar in `hexOf(color)` on the left edge, group name in that color first in the second line. `pruneFlags` in `render` with the live addresses (spawned write, like `kitty.readDone`). Migration once in `init`: if `localStorage` lacks `flagsMigrated` and `kitty.agentFlags` is empty, `migrate(shared("kitty.tabGroups"), (space, tab) → addresses of agents in that tab, or the tab's lead terminal when it has none)`, then set the marker.
- [ ] **Step 2: Tab-less rows.** For each tab (all spaces) with no agent in `panes()`: a row in its space group (grouped) or the Idle section (priority). Label: tab name if named, else lead pane's `program.name` or `title`, else `"Terminal"`; second line: space (when no header) and the lead terminal address. Program icon or a terminal glyph. Click → `pane.focus {pane}`; right-click → shared menu with `{ agents: [], tab, space, terminal }` + flags. No slot, no badge, no kitten. Flag bar/name as agent rows.
- [ ] **Step 3:** Full suite green, `herdr-app check` passes, `herdr-app status` clean; shot shows a flagged agent and a tab-less terminal row.
- [ ] **Step 4: Commit.**
