# Tab groups in kitty-tabs (short design)

Approved 2026-11-27.

## Why
The user runs many agent tabs per space and the top tab bar stops being readable. They want Chrome-style tab groups to tame it.

## Approaches
1. **Manual, like Chrome (picked):** the user assigns tabs to named, colored groups via the tab's context menu; a group chip collapses its tabs. Picked because the user asked for "like Chrome", and grouping by task is their call.
2. Automatic by folder/repo: zero clicks, but groups follow repos, not tasks.
3. Manual with inheritance (a new tab joins the group of the tab it was opened from): more behavior to learn, more work.

## Design
- **Scope:** groups are per space, stored in shared state `kitty.tabGroups` (persisted in shared.json):
  `{ [spaceId]: { groups: [{ id, name, color, collapsed }], tabs: { [tabId]: groupId } } }`.
- **Assigning:** right-click a tab → our own menu: Rename, New tab, Close (the shipped items), plus "Add to new group", "Add to → <group>", "Remove from group". A new group opens a name editor right away (TextInput popup); its color is the next of Chrome's 8 colors.
- **Order:** an assigned tab is moved next to the group's other tabs (`tab.move`), so Ctrl+Tab order matches what is seen. Rendering also draws each group's tabs together, after its chip, at the position of its first tab.
- **Chip:** colored label with the name; click toggles collapse. Collapsed: name, tab count, and the most urgent status among its tabs (blocked > done > working spinner). Right-click: Rename, Color, Ungroup, Close group (confirm first).
- **Members:** a bar in the group color under each member tab.
- **Collapsed + active:** the active tab stays visible even when its group is collapsed.
- **Cleanup:** closed tabs leave their group; an empty group is removed. Tabs from other spaces are untouched.
- **Not in scope:** dragging a tab onto a group to join it; auto-assigning new tabs.

## Left to the builder
Pure state logic in `mods/kitty-tabs/groups.js` with Node tests; menu overlays served by kitty-tabs itself (props), as kitty-agents does for its agent menu. All UI text in English.
