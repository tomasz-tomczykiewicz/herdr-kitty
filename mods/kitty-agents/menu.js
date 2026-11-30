// The right-click menu shared by the agents sidebar and the tab bar (kitty-tabs keeps an
// exact copy of this file and unread.js: a mod cannot import from another; a test checks the
// copies match), so both offer the same things. Add an item here, not in one of them.
// Tab-only extras (tab groups) stay in kitty-tabs. Pure: tested with Node.
// target: { agents: [{address, pinned, status, seq}], tab: tabId | null, space: spaceId | null }
import { isUnread, markRead, markUnread, readDone, seenStatus } from "./unread.js";

const UNREAD = "kitty.unread";
const READ_DONE = "kitty.readDone";
// Something new: marked unread, or finished and not looked at (nor marked read).
const anyNew = (target, unread, seen) => target.agents.some((a) => isUnread(unread, a.address) || seenStatus(a, seen) === "done");
const allPinned = (target) => target.agents.length > 0 && target.agents.every((a) => a.pinned);

// → [{id, label} | {sep: true}]
export function menuItems(target, unreadState, readDoneState) {
  const agent = target.agents.length
    ? [
        { id: "unread", label: anyNew(target, unreadState, readDoneState) ? "Mark as read" : "Mark as unread" },
        { id: "pin", label: allPinned(target) ? "Unpin" : "Pin to the top" },
      ]
    : [];
  const tab = target.tab
    ? [{ id: "rename", label: "Rename tab" }, { id: "new", label: "New tab" }, { id: "close", label: "Close tab" }]
    : [];
  return agent.length && tab.length ? [...agent, { sep: true }, ...tab] : [...agent, ...tab];
}

// api: { run, shared, setShared, focusedTerminal(), now() }
export function runItem(id, target, api) {
  if (id === "unread") {
    let state = api.shared(UNREAD);
    let seen = api.shared(READ_DONE);
    const read = anyNew(target, state, seen);
    for (const a of target.agents) {
      state = read ? markRead(state, a.address) : markUnread(state, a.address, api.focusedTerminal(), api.now());
      if (read && a.status === "done") seen = readDone(seen, a);
    }
    api.setShared(UNREAD, state);
    if (read) api.setShared(READ_DONE, seen);
  } else if (id === "pin") {
    const pinned = !allPinned(target);
    for (const a of target.agents) api.run("terminal.pin", { terminal: a.address, pinned });
  } else if (id === "rename") api.run("tab.rename", { id: target.tab });
  else if (id === "new") api.run("tab.new", { space: target.space });
  else if (id === "close") api.run("tab.close", { id: target.tab });
}

// Popup height: 30 per row, 9 per separator, 10 of padding.
export const menuHeight = (items) => 10 + items.reduce((h, i) => h + (i.sep ? 9 : 30), 0);
