# Three-line rows and several tags per agent: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** agent rows, and child rows that have a terminal, get three lines: the task; repo · hc name · ⌘N · time; tags. An agent can have several tags (the existing flag groups).

**Architecture:** `flags.js` (kept byte-identical in kitty-agents and kitty-tabs) stores a list of group ids per address and reads the old single-id shape as a list of one. `menu.js` (same rule) toggles tags. A new pure `rowmeta.js` in kitty-agents builds line 2 and the visible chips. `main.js` draws the rows.

**Tech Stack:** Herdr mods (gpui-kit JS in QuickJS), Node `node:test` for the pure modules.

**Spec:** `docs/superpowers/specs/2026-12-07-three-line-rows-and-tags-design.md`

## Global Constraints
- Live mods: `~/.config/herdr-app/mods/kitty-*`. Tests: `node --test tests/*.test.mjs`, run from `~/herdr`. Check: `herdr-app check ~/.config/herdr-app/mods/<mod>`.
- `flags.js` and `menu.js` stay byte-identical between kitty-agents and kitty-tabs. `tests/menu.test.mjs:115` checks this.
- All UI text is in English. No work names in tests or fixtures (use acme, webapp).
- The state key stays `kitty.agentFlags`. Old state `{flags: {addr: "gid"}}` must keep working with no migration write needed.
- No commit or push until the user says so ("dawaj do repo").

## Review Focus
1. Old single-id state: every agent keeps its flag after the update. Tested in Task 1 (`tagsOf` on the old shape).
2. Deleting a group that is one of several on an agent: the other tags stay. Tested in Task 1.
3. Pruning a gone terminal's tags after 7 days works with lists. Tested in Task 1.
4. An agent with many long tags: line 3 doesn't push the row wider. Chips are capped (Task 3 `visibleTags`) and the line is `overflow_hidden`.
5. An `hc attach` pane, including a silent one, shows the attached terminal's name. Tested in Task 3 (`hcName`).

---

### Task 1: several tags per address in `flags.js`

**Files:**
- Modify: `kitty-agents/flags.js`, then copy it byte for byte to `kitty-tabs/flags.js`
- Test: `tests/flags.test.mjs`

**Interfaces:**
- Produces:
  - `tagsOf(state, address) → Group[]` (in the order they were added)
  - `groupOf(state, address) → Group|null` (the first tag; unchanged for callers)
  - `flag(state, address, groupId)` (adds; no duplicates)
  - `unflag(state, address, groupId?)` (removes that one, or all of them when the id is left out; drops `seen` when none is left)
  - `toggleTag(state, address, groupId)`
  - `deleteGroup` and `pruneFlags` work on lists
  - Stored shape: `flags: {address: [groupId, …]}`

- [ ] **Step 1: Write failing tests in `tests/flags.test.mjs`**
  - `tagsOf({groups:[A,B], flags:{t1:"a"}}, "t1")` deep-equals `[A]` (old shape).
  - `flag(flag(s0,"t1","a"),"t1","b")` gives `tagsOf == [A,B]`, and `groupOf == A`.
  - `flag(s,"t1","a")` twice keeps a single `"a"`.
  - `unflag(s2,"t1","a")` gives `tagsOf == [B]`. `unflag(s2,"t1")` gives `[]`, and `seen.t1` is gone.
  - `toggleTag(s,"t1","a")` adds `"a"` when it's missing and removes it when it's there.
  - `deleteGroup(s2,"a")` gives `tagsOf(…,"t1") == [B]`. An address left with no tags drops out of `flags` and `seen`.
  - `pruneFlags` keeps `["a","b"]` for a live address and drops it after 7 days gone (the existing test values, with lists).
- [ ] **Step 2:** Run `node --test tests/flags.test.mjs`. Expected: FAIL, `tagsOf` is not exported.
- [ ] **Step 3: Implement.** `norm` turns a string value into `[value]` and filters each list to strings. `migrate` writes lists.
- [ ] **Step 4:** Run `cp kitty-agents/flags.js kitty-tabs/flags.js`, then `node --test tests/*.test.mjs`. Expected: all pass. Update the existing flags assertions that expect a string value so they expect a list.

### Task 2: tag items in the right-click menu (`menu.js`)

**Files:**
- Modify: `kitty-agents/menu.js`, then copy it to `kitty-tabs/menu.js`
- Test: `tests/menu.test.mjs`

**Interfaces:**
- Consumes: `tagsOf` and `toggleTag` from Task 1.
- Produces: menu items in the flags part, in this order:
  - `{id:"tag:<gid>", label:"<name>", checked:bool}` for every group;
  - `{id:"flag-new", label:"New tag…"}`;
  - `{id:"flag-edit:<gid>", label:"Edit <name>…"}` for every tag the agent has.
  - `runItem`: `tag:` toggles, `flag-edit:<gid>` opens the dialog with `{group: gid, address}`, `flag-new` as before.
  - The `unflag` and `flag:` ids are gone.

- [ ] **Step 1: Write failing tests.**
  - Groups A and B with t1 tagged A: the labels are `["A","B","New tag…","Edit A…"]`, A is `checked:true` and B is `checked:false`.
  - `runItem("tag:b", target, api)` calls `setShared` with a state where `tagsOf` is `[A,B]`.
  - `runItem("tag:a", …)` on a t1 that has A removes A.
  - `runItem("flag-edit:a", …)` calls `openFlagDialog({group:"a", address:"t1"})`.
- [ ] **Step 2:** Run `node --test tests/menu.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** Copy to kitty-tabs.
- [ ] **Step 4: Render the check.** In `kitty-agents/main.js` `agentMenu`, draw `✓` in front of a checked item and a 14 px blank in front of an unchecked tag. Keep the group color dot (`hexOf`). In the flag dialog: the "New tag…" title text, and `saveFlag` for a new group calls `flag` (it already adds).
- [ ] **Step 5:** Run all tests and `herdr-app check` for kitty-agents and kitty-tabs. Expected: pass.

### Task 3: line 2 and line 3 content (`rowmeta.js`, pure)

**Files:**
- Create: `kitty-agents/rowmeta.js`
- Test: `tests/rowmeta.test.mjs`

**Interfaces:**
- Produces:
  - `hcName(terms, address, own) → string|null`: the terminal's `name`, else the name of `own` (the attached or silent target's address), else null.
  - `metaLine({where, name, slot, address, ago}) → string`: the parts are `where`, `name`, `⌘slot` (or the address when there's no slot), and `ago`. Empty ones are dropped, the rest joined with ` · `.
  - `visibleTags(tags, max = 3) → {shown: Group[], more: number}`.

- [ ] **Step 1: Write failing tests.**
  - `hcName([{address:"t74",name:"net-gross"},{address:"t76"}], "t76", "t74") == "net-gross"`
  - `hcName([{address:"t6v",name:"dark-mode"}], "t6v", null) == "dark-mode"`
  - `hcName([{address:"t3"}], "t3", null) == null`
  - `metaLine({where:"webapp",name:"dark-mode",slot:6,address:"t6v",ago:"1m"}) == "webapp · dark-mode · ⌘6 · 1m"`
  - `metaLine({where:"webapp",name:null,slot:null,address:"t9",ago:null}) == "webapp · t9"`
  - `visibleTags([A,B,C,D,E]).shown.length == 3`, `.more == 2`. `visibleTags([]) == {shown:[], more:0}`.
- [ ] **Step 2:** Run `node --test tests/rowmeta.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS.

### Task 4: three-line rows in `kitty-agents/main.js`

**Files:**
- Modify: `kitty-agents/main.js`: `refreshSubs`, `row`, `metaLine` (the inner helper), `subRow`, `flagBar` callers, the `withKids` bar.

**Interfaces:**
- Consumes: `tagsOf`/`groupOf` (Task 1); `hcName`, `metaLine`, `visibleTags` (Task 3); `shared("kitty.silent")[t].own`; `this.attachedTo(address)`.

- [ ] **Step 1: Attach targets.** In `refreshSubs`, for every listed agent and every live child with a pane, resolve `own`. A silent session takes `shared(SILENT)[a].own`; any other address takes `await this.attachedTo(a)`, which caches for 30 s. Keep the result in `this.owns = {address: own}`. Call `cx.notify()` when it changes.
- [ ] **Step 2: Agent row.** Replace the inner `metaLine` with three children of the text column:
  1. the task (unchanged);
  2. the `metaLine({...})` text, 11 px, dim, truncated, with `whereTip` on hover;
  3. a `h_flex().h(15).gap(4).overflow_hidden()` holding `flagChip` for each of `visibleTags(tagsOf(this.flags, a.address)).shown` (max 90 px each), plus a dim `+N` when `more > 0`. It stays empty when there are no tags.

  Row height goes from 44 to 60, and the column `gap(1)`. The flag bar uses `groupOf` (the first tag), as now.
- [ ] **Step 3: Child row.** In `subRow`:
  - A child with a pane (`panes().some(p => p.terminal === k.address)`) or with tags: height 56. The text column holds `kidLabel(k)`, the `metaLine` with `slot` from `this.slots`, and the tags line. The chip after the label goes.
  - Other children stay at 26 px.
  - Tree lines: the line pieces keep their 9 px width. For a tall row, the `├`/`│` piece runs the row's whole height (`self_stretch`, no `h(17)`), and the `└` piece keeps 17 px (`mt(-4)`), so the elbow still points at line 1.
- [ ] **Step 4: Check it in the app.** Run `herdr-app check …/kitty-agents`. Then take a `herdr-app shot` and look:
  - an agent with 0 tags has an empty line 3;
  - an `hc attach` pane and a silent Claude child show their hc names;
  - a child with two tags shows two chips;
  - the tree lines line up.
- [ ] **Step 5:** Run `node --test tests/*.test.mjs`. Expected: all pass.

### Task 5: README and preview

**Files:**
- Modify: `README.md` (the "Two-line rows" and "Flags" bullets), `docs/preview/preview.html` (three-line rows, one agent with two tags, the menu with ✓ tags), then `docs/preview/render.sh`

- [ ] **Step 1:** Update the text and the mock with made-up data only. Re-render and look at both PNGs.
- [ ] **Step 2:** Run `./sync.sh`, the tests, and the privacy grep on `git diff` (work names, private email). Expected: 0. Stop and wait for the user's "dawaj do repo" before committing.
