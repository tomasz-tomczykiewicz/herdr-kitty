// Flags: an agent (or a tab without one, by its terminal) put in a named, colored group.
// Shared "kitty.agentFlags" = { groups: [{id, name, color}], flags: {address: groupId},
// seen: {address: ms last seen live} }. kitty-tabs keeps an exact copy of this file (menu.js
// imports it). Pure: tested with Node. Never mutates its input; garbage state reads as empty.

// The tab groups' palette (kitty-tabs/groups.js), so a migrated group keeps its color.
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

const KEEP = 7 * 24 * 3600 * 1000; // a flag whose terminal is gone this long is dropped
const SEEN_EVERY = 3600 * 1000; // how stale `seen` may get before a write refreshes it
const obj = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : {});

function norm(state) {
  const s = obj(state);
  const groups = Array.isArray(s.groups) ? s.groups.filter((g) => g && typeof g.id === "string") : [];
  return { groups, flags: obj(s.flags), seen: obj(s.seen) };
}

export function groupOf(state, address) {
  const s = norm(state);
  const id = s.flags[address];
  return id ? s.groups.find((g) => g.id === id) ?? null : null;
}

export function newGroup(state, name, now) {
  const s = norm(state);
  const used = new Set(s.groups.map((g) => g.color));
  const color = (COLORS.find((c) => !used.has(c.id)) ?? COLORS[s.groups.length % COLORS.length]).id;
  const groupId = `f${now}`;
  return { state: { ...s, groups: [...s.groups, { id: groupId, name: String(name ?? "").trim() || "Group", color }] }, groupId };
}

export function flag(state, address, groupId) {
  const s = norm(state);
  if (!s.groups.some((g) => g.id === groupId)) return state;
  return { ...s, flags: { ...s.flags, [address]: groupId } };
}

export function unflag(state, address) {
  const s = norm(state);
  const flags = { ...s.flags }, seen = { ...s.seen };
  delete flags[address];
  delete seen[address];
  return { ...s, flags, seen };
}

const editGroup = (state, groupId, change) => {
  const s = norm(state);
  return { ...s, groups: s.groups.map((g) => (g.id === groupId ? { ...g, ...change } : g)) };
};

export function renameGroup(state, groupId, name) {
  const n = String(name ?? "").trim();
  return n ? editGroup(state, groupId, { name: n }) : state;
}

export function recolorGroup(state, groupId, colorId) {
  return COLORS.some((c) => c.id === colorId) ? editGroup(state, groupId, { color: colorId }) : state;
}

export function deleteGroup(state, groupId) {
  const s = norm(state);
  const flags = Object.fromEntries(Object.entries(s.flags).filter(([, g]) => g !== groupId));
  const seen = Object.fromEntries(Object.entries(s.seen).filter(([a]) => a in flags));
  return { groups: s.groups.filter((g) => g.id !== groupId), flags, seen };
}

// Records when flagged terminals were last live (at most once an hour) and drops flags whose
// terminal has been gone for 7 days. Returns the same object when nothing changed.
export function pruneFlags(state, liveAddresses, now) {
  // Nothing live (right after a start, before the terminals are known): nothing to go on.
  if (!liveAddresses?.length) return state;
  const s = norm(state);
  const live = new Set(liveAddresses);
  // A state not already in shape gets written back in shape.
  let changed = !(state && Array.isArray(state.groups) && s.flags === state.flags && s.seen === state.seen);
  const flags = {}, seen = {};
  for (const [address, groupId] of Object.entries(s.flags)) {
    const at = Number.isFinite(s.seen[address]) ? s.seen[address] : null;
    if (live.has(address)) {
      if (at == null || now - at > SEEN_EVERY) { seen[address] = now; changed = true; } else seen[address] = at;
      flags[address] = groupId;
    } else if (at == null) {
      seen[address] = now; flags[address] = groupId; changed = true; // first time: start the clock
    } else if (now - at > KEEP) {
      changed = true;
    } else {
      seen[address] = at; flags[address] = groupId;
    }
  }
  if (Object.keys(s.seen).some((a) => !(a in flags))) changed = true;
  return changed ? { groups: s.groups, flags, seen } : state;
}

// Tab groups ("kitty.tabGroups": {spaceId: {groups, tabs: {tabId: groupId}}}) → flags, once:
// one flag group per tab group (name and color kept, fresh id), each tab's terminals flagged.
// membersOf(spaceId, tabId) → the addresses to flag for that tab.
export function migrate(tabGroups, membersOf, now) {
  const groups = [], flags = {};
  let n = 0;
  for (const [spaceId, sp] of Object.entries(obj(tabGroups))) {
    const ids = new Map();
    for (const g of Array.isArray(sp?.groups) ? sp.groups : []) {
      if (!g || typeof g.id !== "string") continue;
      const id = `f${now}-${n++}`;
      ids.set(g.id, id);
      groups.push({ id, name: String(g.name ?? "").trim() || "Group", color: COLORS.some((c) => c.id === g.color) ? g.color : COLORS[0].id });
    }
    for (const [tabId, groupId] of Object.entries(obj(sp?.tabs))) {
      const id = ids.get(groupId);
      if (!id) continue;
      for (const address of membersOf(spaceId, tabId) ?? []) flags[address] = id;
    }
  }
  return { groups, flags, seen: {} };
}
