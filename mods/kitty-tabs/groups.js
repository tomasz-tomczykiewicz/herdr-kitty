// Chrome-style tab groups, per space. Pure: tested with Node.
// State (shared "kitty.tabGroups"):
//   { [spaceId]: { groups: [{ id, name, color, collapsed }], tabs: { [tabId]: groupId } } }
// Every function returns a new state, or the same object when nothing changed.

export const COLORS = [
  { id: "grey", hex: "#9aa0a6" },
  { id: "blue", hex: "#8ab4f8" },
  { id: "red", hex: "#f28b82" },
  { id: "yellow", hex: "#fdd663" },
  { id: "green", hex: "#81c995" },
  { id: "pink", hex: "#ff8bcb" },
  { id: "purple", hex: "#c58af9" },
  { id: "cyan", hex: "#78d9ec" },
];
export const hexOf = (colorId) => (COLORS.find((c) => c.id === colorId) ?? COLORS[0]).hex;

const EMPTY = { groups: [], tabs: {} };
const spaceOf = (state, spaceId) => {
  const s = state && typeof state === "object" ? state[spaceId] : null;
  return s && Array.isArray(s.groups) && s.tabs && typeof s.tabs === "object" ? s : EMPTY;
};
// Drops groups nobody is in.
const tidy = (sp) => {
  const used = new Set(Object.values(sp.tabs));
  return { groups: sp.groups.filter((g) => used.has(g.id)), tabs: sp.tabs };
};
const put = (state, spaceId, sp) => ({ ...(state && typeof state === "object" ? state : {}), [spaceId]: tidy(sp) });
const hasGroup = (sp, groupId) => sp.groups.some((g) => g.id === groupId);
const editGroup = (state, spaceId, groupId, change) => {
  const sp = spaceOf(state, spaceId);
  if (!hasGroup(sp, groupId)) return state;
  return put(state, spaceId, { groups: sp.groups.map((g) => (g.id === groupId ? { ...g, ...change(g) } : g)), tabs: sp.tabs });
};

export function addToNewGroup(state, spaceId, tabId, now) {
  const sp = spaceOf(state, spaceId);
  const used = new Set(sp.groups.map((g) => g.color));
  const color = (COLORS.find((c) => !used.has(c.id)) ?? COLORS[sp.groups.length % COLORS.length]).id;
  const groupId = `g${now}`;
  const next = { groups: [...sp.groups, { id: groupId, name: "", color, collapsed: false }], tabs: { ...sp.tabs, [tabId]: groupId } };
  return { state: put(state, spaceId, next), groupId };
}

export function addToGroup(state, spaceId, tabId, groupId) {
  const sp = spaceOf(state, spaceId);
  if (!hasGroup(sp, groupId) || sp.tabs[tabId] === groupId) return state;
  return put(state, spaceId, { groups: sp.groups, tabs: { ...sp.tabs, [tabId]: groupId } });
}

export function removeFromGroup(state, spaceId, tabId) {
  const sp = spaceOf(state, spaceId);
  if (!(tabId in sp.tabs)) return state;
  const tabs = { ...sp.tabs };
  delete tabs[tabId];
  return put(state, spaceId, { groups: sp.groups, tabs });
}

export const renameGroup = (state, spaceId, groupId, name) =>
  editGroup(state, spaceId, groupId, () => ({ name: String(name ?? "").trim() }));

export function recolorGroup(state, spaceId, groupId, colorId) {
  if (!COLORS.some((c) => c.id === colorId)) return state;
  return editGroup(state, spaceId, groupId, () => ({ color: colorId }));
}

export const toggleCollapsed = (state, spaceId, groupId) =>
  editGroup(state, spaceId, groupId, (g) => ({ collapsed: !g.collapsed }));

export function ungroup(state, spaceId, groupId) {
  const sp = spaceOf(state, spaceId);
  if (!hasGroup(sp, groupId)) return state;
  const tabs = Object.fromEntries(Object.entries(sp.tabs).filter(([, g]) => g !== groupId));
  return put(state, spaceId, { groups: sp.groups, tabs });
}

// Forgets tabs that are gone (closed anywhere) and the groups they emptied.
// An empty list is a momentary gap in the data (a space always has a tab): keep everything.
export function prune(state, spaceId, tabIds) {
  if (!state || typeof state !== "object" || !(spaceId in state) || !tabIds.length) return state;
  const sp = spaceOf(state, spaceId);
  const live = new Set(tabIds);
  const tabs = Object.fromEntries(Object.entries(sp.tabs).filter(([t]) => live.has(t)));
  const next = tidy({ groups: sp.groups, tabs });
  const same = Object.keys(tabs).length === Object.keys(sp.tabs).length && next.groups.length === sp.groups.length && sp === state[spaceId];
  return same ? state : { ...state, [spaceId]: next };
}

const RANK = { blocked: 3, done: 2, working: 1 };
export function groupStatus(tabs) {
  let best = null;
  for (const t of tabs) if ((RANK[t.status] ?? 0) > (RANK[best] ?? 0)) best = t.status;
  return best;
}

// The bar's items in order: each group's chip at its first tab, its tabs right after;
// a collapsed group shows only its active tab, if any.
export function layoutBar(tabs, spaceState) {
  const sp = spaceState && Array.isArray(spaceState.groups) && spaceState.tabs ? spaceState : EMPTY;
  const byId = new Map(sp.groups.map((g) => [g.id, g]));
  const groupOf = (t) => byId.get(sp.tabs[t.id]) ?? null;
  const out = [];
  const placed = new Set();
  for (const t of tabs) {
    const g = groupOf(t);
    if (!g) { out.push({ kind: "tab", tab: t, group: null }); continue; }
    if (placed.has(g.id)) continue;
    placed.add(g.id);
    const members = tabs.filter((x) => groupOf(x) === g);
    out.push({ kind: "chip", group: g, count: members.length, status: groupStatus(members) });
    for (const m of members) if (!g.collapsed || m.active) out.push({ kind: "tab", tab: m, group: g });
  }
  return out;
}

// Where `tab.move` (1 = first) should put tabId so it sits right after the last other tab
// of its group; null when the group's tabs are already side by side, or it is alone.
export function moveIndex(tabs, spaceState, tabId) {
  const sp = spaceState && spaceState.tabs ? spaceState : EMPTY;
  const groupId = sp.tabs[tabId];
  if (!groupId) return null;
  const at = tabs.map((t, i) => (sp.tabs[t.id] === groupId ? i : -1)).filter((i) => i >= 0);
  if (at.length < 2 || at[at.length - 1] - at[0] === at.length - 1) return null;
  const x = tabs.findIndex((t) => t.id === tabId);
  const last = Math.max(...at.filter((i) => i !== x));
  return x < last ? last + 1 : last + 2;
}

// The first `tab.move` (1 = first) that brings the real tab order (what Ctrl+Tab follows)
// closer to the bar's order, folded groups counted as open; null when they already match.
// Apply one move per render: each fixes one more position, so it settles.
export function normalizeMove(tabs, spaceState) {
  if (!spaceState || !Array.isArray(spaceState.groups) || !spaceState.groups.length) return null;
  const open = { ...spaceState, groups: spaceState.groups.map((g) => ({ ...g, collapsed: false })) };
  const want = layoutBar(tabs, open).filter((x) => x.kind === "tab").map((x) => x.tab.id);
  const k = want.findIndex((id, i) => tabs[i]?.id !== id);
  return k < 0 ? null : { id: want[k], index: k + 1 };
}

// Dragging a whole group onto targetId: the `tab.move` calls (1 = first), in order, that put
// the group after the target (dragged right) or before it (dragged left). A target inside
// another group counts as that whole group, so it isn't split. [] when there's nothing to do.
export function groupMoves(tabs, spaceState, groupId, targetId) {
  const sp = spaceState && spaceState.tabs ? spaceState : EMPTY;
  const ids = tabs.map((t) => t.id);
  const members = ids.filter((id) => sp.tabs[id] === groupId);
  const target = ids.indexOf(targetId);
  if (!members.length || target < 0 || sp.tabs[targetId] === groupId) return [];
  const other = sp.tabs[targetId];
  const span = other ? ids.map((id, i) => (sp.tabs[id] === other ? i : -1)).filter((i) => i >= 0) : [target];
  const right = target > ids.indexOf(members[0]);
  if (right) {
    const to = span[span.length - 1] + 1;
    return members.map((id) => ({ id, index: to }));
  }
  const to = span[0] + 1;
  return [...members].reverse().map((id) => ({ id, index: to }));
}

// Dropping one tab on targetId: → { move: {id, index} (1 = first), leave } or null.
// It lands where the target was; a target in another group counts as that whole group
// (the tab goes beside it, never inside); a grouped tab dropped outside its group leaves it.
export function tabMove(tabs, spaceState, dragId, targetId) {
  const sp = spaceState && spaceState.tabs ? spaceState : EMPTY;
  const ids = tabs.map((t) => t.id);
  const from = ids.indexOf(dragId), target = ids.indexOf(targetId);
  if (from < 0 || target < 0 || from === target) return null;
  const mine = sp.tabs[dragId], theirs = sp.tabs[targetId];
  const span = theirs && theirs !== mine ? ids.map((id, i) => (sp.tabs[id] === theirs ? i : -1)).filter((i) => i >= 0) : [target];
  const index = target > from ? span[span.length - 1] + 1 : span[0] + 1;
  return { move: { id: dragId, index }, leave: Boolean(mine) && theirs !== mine };
}

// Live dragging: the pointer is over overKey at `fraction` (0 = its left edge, 1 = right).
// The dragged unit (a tab, or a group's label and its shown tabs) takes that item's place
// once the pointer passes its middle in the direction of travel. → overKey or null.
export function liveTarget(keys, unitKeys, overKey, fraction) {
  if (unitKeys.includes(overKey)) return null;
  const over = keys.indexOf(overKey);
  const at = unitKeys.map((k) => keys.indexOf(k)).filter((i) => i >= 0);
  if (over < 0 || !at.length) return null;
  if (over > Math.max(...at) && fraction > 0.5) return overKey;
  if (over < Math.min(...at) && fraction < 0.5) return overKey;
  return null;
}
