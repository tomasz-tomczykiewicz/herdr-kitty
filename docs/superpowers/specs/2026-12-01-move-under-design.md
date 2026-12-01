# Move an agent under another — design (short)

Approved by the user 2026-12-01.

**Why:** a new agent sometimes isn't started as a sub-agent of the one it belongs to, so it sits
at the top of the Agents list. The user wants to put it under its parent by hand.

**Approaches:** Herdr sets a terminal's parent at spawn and has no command to change it
(`herdr-app commands`, `hc`), so the only way is a parent kept by kitty-agents. Picked: shared
state `kitty.parents` = `{ child address: parent address }`.

**Design**
- Right click on an agent, a sub-agent with a pane, or a tab-less row → "Move under…" opens a
  list of the other agents (cat + task); a click makes it a child there.
- A moved child shows in the parent's tree like a real sub-agent (its own row goes); click
  focuses its tab; it keeps its ⌘ slot; the parent's flag bar runs along it.
- "Move out" on a moved child undoes it. When the parent (or the child) closes, the entry goes
  and the child is back on top.
- No cycles: an agent can't go under itself or under one of its own descendants.
- The menu items show only in the Agents sidebar (kitty-tabs' copy of menu.js stays unchanged).

**Anti-goals:** changing Herdr's real parent (kill-with-parent rules stay Herdr's).
