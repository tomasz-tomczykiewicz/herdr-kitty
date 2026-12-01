# Move under Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Let the user put an agent (or a tab-less terminal) under another agent in the Agents list by hand.

**Architecture:** Pure `parents.js` in kitty-agents (state, effective parent, cycle check, prune), copied byte-identical to kitty-tabs because `menu.js` imports it; Move items in the shared `menu.js` only when the parents state is passed; kitty-agents `tree()` uses the effective parent; a picker popup lists the candidates.

**Spec:** `docs/superpowers/specs/2026-12-01-move-under-design.md`

## Global Constraints
- State: shared `kitty.parents` = `{ child: parent }` (addresses). English UI: "Move under…", "Move out".
- setShared never synchronously in render; kitty-tabs behavior unchanged (menuItems without the new arg → no Move items).
- Tests: `sh -c 'node --test ~/herdr/tests/*.test.mjs'`; `herdr-app check` on kitty-agents; commits with the noreply email, no push.

## Review Focus
- A moved child whose parent closed: back on top, no orphan row lost.
- Moving a parent under its own child: refused.
- Right after a start (no terminals known yet): entries are not dropped.

### Task 1: parents.js and menu items
**Files:** Create `kitty-agents/parents.js` (+ copy in kitty-tabs); modify `menu.js` (+ copy); tests `tests/parents.test.mjs`, `tests/menu.test.mjs`.
**Produces:** `parentOf(state, address) → address|null`; `adopt(state, child, parent, effectiveParent) → state` (same object when refused: self or cycle; `effectiveParent(addr) → addr|null`); `release(state, child)`; `effectiveParents(state, terminals) → Map(address → parent)` (manual parent if that parent is live, else core `parent`); `pruneParents(state, liveAddresses) → state` (drops entries whose child or parent isn't live; unchanged when the list is empty; same object when nothing changed). `menuItems(target, unread, readDone, flags, parents)`: with `parents` given and a flag address: `{id:"move", label:"Move under…"}` and, when moved, `{id:"moveout", label:"Move out"}`. `runItem("move")` → `api.openParentPicker({address})`; `runItem("moveout")` → release.
- [ ] Failing tests → implement → green → commit.

### Task 2: Agents UI
**Files:** modify `kitty-agents/main.js`.
- [ ] `tree()` uses the effective parent map; the parents state pruned in a spawned write (recomputed at write time); tab-less rows that are nested are left out of the top level; a moved child's row label is its tab's title; click focuses its pane when it has one.
- [ ] Picker popup (`props.parentPicker`): the other agents except the child's descendants, cat + label; click → `adopt` + close.
- [ ] Tests green, `herdr-app check`, status clean; commit.
