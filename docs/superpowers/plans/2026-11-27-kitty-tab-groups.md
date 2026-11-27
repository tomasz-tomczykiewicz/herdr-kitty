# Tab Groups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chrome-style tab groups in the top tab bar (`kitty-tabs`): named, colored, collapsible, per space.

**Architecture:** Pure state logic in `mods/kitty-tabs/groups.js` (Node-tested), stored in shared state `kitty.tabGroups`. `kitty-tabs/main.js` renders the bar from `layoutBar()` and serves three popups of its own via `openOverlay({ mod: "kitty-tabs", props })`: tab menu, group menu, name editor.

**Tech Stack:** Herdr.app mods (gpui-kit JS in QuickJS), Node `node:test`.

**Spec:** `docs/2026-11-27-kitty-tab-groups-design.md`

## Global Constraints

- Live mod: `~/.config/herdr-app/mods/kitty-tabs/`; tests import it from there, like the other tests.
- No DOM/setTimeout; `setShared` only outside render (event handlers or `cx.spawn`).
- All UI text in English. No hardcoded home paths (`home()`/`appHome()`).
- Shipped tab menu items stay available: Rename (`tab.rename {id}`), New tab (`tab.new {space}`), Close (`tab.close {id}`).
- Back up `main.js` to the scratchpad before editing. Done = Node tests + `herdr-app check` + `herdr-app status` without errors + a screenshot, then `./sync.sh` and a commit in `~/herdr`.

## Review Focus

1. A grouped tab closed outside our UI (`hc`, Cmd+W) → it leaves its group; an emptied group disappears.
2. Active tab inside a collapsed group → still shown.
3. Switching spaces → groups of the other space never show or change.
4. `tab.move` index semantics (0- or 1-based) → verified live before relying on it.
5. Popup copies of kitty-tabs (props set) must not run the bar's side effects (`syncPanel`, prune writes).

---

### Task 1: `groups.js` state logic

**Files:** Create `mods/kitty-tabs/groups.js`; Test `~/herdr/tests/groups.test.mjs`

**Interfaces — Produces** (state = `{ [spaceId]: { groups: [{id, name, color, collapsed}], tabs: {[tabId]: groupId} } }`; every function is pure, returns a new state, or the same object when nothing changed):
- `COLORS`: 8 `{id, hex}`: grey `#9aa0a6`, blue `#8ab4f8`, red `#f28b82`, yellow `#fdd663`, green `#81c995`, pink `#ff8bcb`, purple `#c58af9`, cyan `#78d9ec`.
- `prune(state, spaceId, tabIds) → state`
- `addToNewGroup(state, spaceId, tabId, now) → { state, groupId }` (id `g<now>`, name `""`, first color not used in that space, else cycling)
- `addToGroup(state, spaceId, tabId, groupId)`, `removeFromGroup(state, spaceId, tabId)`
- `renameGroup(state, spaceId, groupId, name)`, `recolorGroup(state, spaceId, groupId, colorId)`, `toggleCollapsed(state, spaceId, groupId)`, `ungroup(state, spaceId, groupId)`
- `groupStatus(tabs) → "blocked" | "done" | "working" | null` (tabs: `{status}`)
- `layoutBar(tabs, spaceState) → [{kind:"chip", group, count, status} | {kind:"tab", tab, group}]`: tabs in bar order; each group's chip at its first member, members right after it in their order; collapsed members hidden except an active one; `group` is null for ungrouped tabs.
- `moveIndex(tabs, spaceState, tabId) → number | null`: the index that puts `tabId` right after the last other member of its group (null when already adjacent or alone). Expressed in the same convention `tab.move` uses (settled in Task 2, step 1).

- [ ] Step 1: write `groups.test.mjs` with one test per function above, including: prune drops a missing tab and its emptied group but keeps other spaces; color picks the first unused; layoutBar with [a(g1), b, c(g1), d(active, g2 collapsed), e(g2 collapsed)] → `chip g1(2), a, c, b, chip g2(2), d`; groupStatus picks blocked over done over working.
- [ ] Step 2: run `node --test ~/herdr/tests/groups.test.mjs` → FAIL (module missing).
- [ ] Step 3: implement `groups.js`.
- [ ] Step 4: run the whole suite → all PASS.

### Task 2: Bar rendering and menus in `kitty-tabs/main.js`

**Files:** Modify `mods/kitty-tabs/main.js`

**Interfaces — Consumes:** everything from Task 1.

- [ ] Step 1: settle `tab.move` semantics live: with 3+ tabs, `herdr-app do tab.move '{"id":"<tab>","index":N}'` and read `herdr-app ls`; put back the original order. Make `moveIndex` match (fix Task 1 test if needed, ledger the ruling).
- [ ] Step 2: bar: render `layoutBar(shown, state[space.id])`. Chip: rounded label in the group color (text dark on light colors), name or "Group" when empty; collapsed adds count and the status (spinner / dot). Member tab: a 2 px bar in the group color at its bottom. Chip click → `toggleCollapsed`; chip right-click → group menu.
- [ ] Step 3: prune: in the bar copy (no props), when `prune()` returns a new object, `cx.spawn` → `setShared("kitty.tabGroups", next)`.
- [ ] Step 4: tab right-click → `openOverlay({ mod: "kitty-tabs", kind: "popup", width: 220, props: { tabMenu: { tab, space } } })`. Items: Rename, New tab, Close, separator, Add to new group, one "Add to <name>" per other group (color dot), Remove from group (when grouped). Adding: update state, `tab.move` by `moveIndex` when not null, close the popup last; "Add to new group" then opens the name editor.
- [ ] Step 5: group menu (`props.groupMenu: {space, group}`): Rename (name editor), 8 color dots, Ungroup, Close group → first click turns the item into "Close N tabs?" (red), second click closes each tab.
- [ ] Step 6: name editor (`props.groupName: {space, group}`, `kind: "dialog"`): `InputState` created in `init` with the current name, Enter/Save → `renameGroup`, Esc/Cancel closes. Pattern from the shipped `mods/prompt/main.js`.
- [ ] Step 7: `herdr-app check` passes; `herdr-app status` no errors.

### Task 3: Live verification and backup

- [ ] Step 1: with a temp `zz-*` mod (or the real UI via `herdr-app do`), create a group of 2 tabs in the current space, screenshot expanded and collapsed; then remove the temp state and mod.
- [ ] Step 2: close a grouped tab via `herdr-app do tab.close` on a throwaway tab → it leaves the group (Review Focus 1).
- [ ] Step 3: `cd ~/herdr && ./sync.sh && git add -A && git commit` (push only if the user asks).
