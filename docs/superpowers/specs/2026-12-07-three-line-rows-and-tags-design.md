# Three-line agent rows and several tags per agent

## Why
The agent rows should say more at a glance: which hc terminal an agent is (the name used in `hc attach <name>`), and every tag it belongs to. Until now an agent could carry one flag only.

## What
Every agent row in the Agents list, and every child row that has a terminal of its own, has three lines:

1. The task name (unchanged).
2. Folder or repo · hc name · `⌘N` · time since the last change. The hc name is the terminal's name. For an `hc attach` pane it is the name of the attached terminal. Without a name, that part is left out.
3. Tags as chips; a faint "No tags" when there are none, so all rows are the same height (user feedback after the first look: an empty line looked bare). Chips that don't fit end in `+N`.

```
🐱 Add dark mode toggle                  ◔
   webapp · dark-mode · ⌘8 · 3m
   [Release 2.4] [UI]
  ├ 🐱 Fix flaky login test               ◔     child with a terminal: same three lines, smaller
  │    webapp · login-flake · ⌘6 · 1m
  │    [UI]
  └ ✓ Implement Task 5               8m          Claude Code subagent: one line, as now
```

## Decisions (the user's)
- Tags are the existing flag groups (name and color). An agent can now have several.
- The third line is always there; without tags it reads "No tags".

## Approaches
- **Chosen:** the same groups, a list of group ids per agent. Old state, which holds one id, reads as a list of one.
- **Rejected:** separate tags next to the groups. The user wants one concept.

## Calls made in design
- The left bar, and the bar along the children, take the color of the first tag.
- Right-click menu: every tag, with ✓ when the agent has it (a click toggles it), then "New tag…", then "Edit X…" for each tag the agent has.
- `flags.js` stays byte-identical in kitty-agents and kitty-tabs. `groupOf` keeps returning the first tag, so kitty-tabs keeps working. A new `tagsOf` returns all of them.
- Claude Code subagents without a terminal keep their one-line row: they have no address to tag and no hc name.
- The narrow rail is unchanged.

## Non-goals
- Tags for Claude Code subagents without a terminal.
- Filtering the list by tag.
