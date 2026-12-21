// The right-click menu shared by the agents sidebar and the tab bar (kitty-tabs keeps an
// exact copy of this file, unread.js, flags.js and parents.js: a mod cannot import from another; a test checks the
// copies match), so both offer the same things. Add an item here, not in one of them.
// Tab-only extras (tab groups) stay in kitty-tabs. Pure: tested with Node.
// target: { agents: [{address, pinned, status, seq}], tab: tabId | null, space: spaceId | null,
//   terminal?: address of a tab-less row (a tab with no agent) }
import { isUnread, markRead, markUnread, readDone, seenStatus } from "./unread.js";
import { tagsOf, toggleTag, tagLabel } from "./flags.js";
import { parentOf, release } from "./parents.js";

const UNREAD = "kitty.unread";
const READ_DONE = "kitty.readDone";
const FLAGS = "kitty.agentFlags";
const PARENTS = "kitty.parents";
// What a flag goes on: the (first) agent, or a tab-less row's terminal.
const flagAddress = (target) => target.agents[0]?.address ?? target.terminal ?? null;
// Something new: marked unread, or finished and not looked at (nor marked read).
const anyNew = (target, unread, seen) => target.agents.some((a) => isUnread(unread, a.address) || seenStatus(a, seen) === "done");
const allPinned = (target) => target.agents.length > 0 && target.agents.every((a) => a.pinned);

// → [{id, label} | {sep: true}]. flagsState, parentsState: given only by the agents sidebar,
// which offers flags and "Move under…".
export function menuItems(target, unreadState, readDoneState, flagsState, parentsState) {
  const agent = target.agents.length
    ? [
        { id: "unread", label: anyNew(target, unreadState, readDoneState) ? "Mark as read" : "Mark as unread" },
        { id: "pin", label: allPinned(target) ? "Unpin" : "Pin to the top" },
      ]
    : [];
  const tab = target.tab
    ? [{ id: "rename", label: "Rename tab" }, { id: "new", label: "New tab" }, { id: "close", label: "Close tab" }]
    : [];
  const address = flagsState === undefined ? null : flagAddress(target);
  // Tags: every group, checked when it has it (a click toggles); Edit for each of its own.
  const mine = address ? tagsOf(flagsState, address) : [];
  const groups = Array.isArray(flagsState?.groups) ? flagsState.groups.filter((g) => g && typeof g.id === "string") : [];
  const flags = address
    ? [
        ...groups.map((g) => ({ id: `tag:${g.id}`, label: tagLabel(g) || "Unnamed tag", checked: mine.some((m) => m.id === g.id), color: g.color })),
        { id: "flag-new", label: "New tag\u2026" },
        ...mine.map((g) => ({ id: `flag-edit:${g.id}`, label: `Edit ${tagLabel(g) || "unnamed tag"}\u2026` })),
      ]
    : [];
  const who = parentsState === undefined ? null : flagAddress(target);
  const move = who
    ? [{ id: "move", label: "Move under…" }, ...(parentOf(parentsState, who) ? [{ id: "moveout", label: "Move out" }] : [])]
    : [];
  return [agent, tab, flags, move].filter((part) => part.length).flatMap((part, i) => (i ? [{ sep: true }, ...part] : part));
}

// api: { run, shared, setShared, focusedTerminal(), now(), openFlagDialog?({group, address}),
//   openParentPicker?({address}) }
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
  else if (id === "flag-new" || id.startsWith("flag-edit:")) {
    const address = flagAddress(target);
    const group = id === "flag-new" ? null : id.slice(10);
    if (address) api.openFlagDialog?.({ group, address });
  } else if (id.startsWith("tag:")) api.setShared(FLAGS, toggleTag(api.shared(FLAGS), flagAddress(target), id.slice(4)));
  else if (id === "move") { const address = flagAddress(target); if (address) api.openParentPicker?.({ address }); }
  else if (id === "moveout") api.setShared(PARENTS, release(api.shared(PARENTS), flagAddress(target)));
}

// Popup height: 30 per row, 9 per separator, 10 of padding.
export const menuHeight = (items) => 10 + items.reduce((h, i) => h + (i.sep ? 9 : 30), 0);
