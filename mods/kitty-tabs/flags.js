// Flags (shown as tags): an agent (or a tab without one, by its terminal) put in named, colored
// groups, several at once. Shared "kitty.agentFlags" = { groups: [{id, name, color, emoji?}],
// flags: {address: [groupId, …]} (an older single groupId reads as a list of one),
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
// A color as typed ("ff6a00", "#FF6A00", "#f60") → "#ff6a00", or null.
export function hexColor(text) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(text ?? "").trim());
  if (!m) return null;
  const h = m[1].toLowerCase();
  return `#${h.length === 3 ? [...h].map((c) => c + c).join("") : h}`;
}
// A group's color: a palette id or its own "#rrggbb".
const validColor = (c) => COLORS.some((x) => x.id === c) || hexColor(c) === c;
export const hexOf = (color) => (hexColor(color) === color ? color : (COLORS.find((c) => c.id === color) ?? COLORS[0]).hex);

// Text on a chip of that color: dark on light, white on dark (relative luminance).
export function textOn(hex) {
  const h = hexColor(hex) ?? COLORS[0].hex;
  const lin = (i) => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const l = 0.2126 * lin(1) + 0.7152 * lin(3) + 0.0722 * lin(5);
  return l > 0.25 ? "#202124" : "#ffffff";
}

// A tag as read: its emoji, if any, before its name.
export const tagLabel = (g) => [g?.emoji, g?.name].filter(Boolean).join(" ");

const KEEP = 7 * 24 * 3600 * 1000; // a flag whose terminal is gone this long is dropped
const SEEN_EVERY = 3600 * 1000; // how stale `seen` may get before a write refreshes it
const obj = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : {});

const ids = (v) => (typeof v === "string" ? [v] : Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);

// flags kept as the same object when every value is already a list of ids.
function norm(state) {
  const s = obj(state);
  const groups = Array.isArray(s.groups) ? s.groups.filter((g) => g && typeof g.id === "string") : [];
  let flags = obj(s.flags);
  if (Object.values(flags).some((v) => !Array.isArray(v) || v.some((x) => typeof x !== "string"))) {
    flags = Object.fromEntries(Object.entries(flags).map(([a, v]) => [a, ids(v)]).filter(([, v]) => v.length));
  }
  return { groups, flags, seen: obj(s.seen) };
}

// An address's tags, in the order they were added (ids of deleted groups skipped).
export function tagsOf(state, address) {
  const s = norm(state);
  return (s.flags[address] ?? []).map((id) => s.groups.find((g) => g.id === id)).filter(Boolean);
}

// Its first tag: the color of its bar.
export function groupOf(state, address) {
  return tagsOf(state, address)[0] ?? null;
}

export function newGroup(state, name, now) {
  const s = norm(state);
  const used = new Set(s.groups.map((g) => g.color));
  const color = (COLORS.find((c) => !used.has(c.id)) ?? COLORS[s.groups.length % COLORS.length]).id;
  const groupId = `f${now}`;
  return { state: { ...s, groups: [...s.groups, { id: groupId, name: String(name ?? "").trim(), color }] }, groupId };
}

export function flag(state, address, groupId) {
  const s = norm(state);
  if (!s.groups.some((g) => g.id === groupId)) return state;
  const now = s.flags[address] ?? [];
  return now.includes(groupId) ? s : { ...s, flags: { ...s.flags, [address]: [...now, groupId] } };
}

// Removes one tag, or all of them without groupId; with none left the address drops out.
export function unflag(state, address, groupId) {
  const s = norm(state);
  const flags = { ...s.flags }, seen = { ...s.seen };
  const left = groupId === undefined ? [] : (flags[address] ?? []).filter((g) => g !== groupId);
  if (left.length) flags[address] = left;
  else { delete flags[address]; delete seen[address]; }
  return { ...s, flags, seen };
}

export function toggleTag(state, address, groupId) {
  const s = norm(state);
  return (s.flags[address] ?? []).includes(groupId) ? unflag(s, address, groupId) : flag(s, address, groupId);
}

const editGroup = (state, groupId, change) => {
  const s = norm(state);
  return { ...s, groups: s.groups.map((g) => (g.id === groupId ? { ...g, ...change } : g)) };
};

// A blank name leaves the tag nameless: its chip shows just its color (and emoji).
export function renameGroup(state, groupId, name) {
  return editGroup(state, groupId, { name: String(name ?? "").trim() });
}

// colorId: a palette id, or a color as typed (hexColor).
export function recolorGroup(state, groupId, colorId) {
  const color = COLORS.some((c) => c.id === colorId) ? colorId : hexColor(colorId);
  return color ? editGroup(state, groupId, { color }) : state;
}

// An emoji before the tag's name (a few characters at most); blank removes it.
export function setEmoji(state, groupId, emoji) {
  const e = [...String(emoji ?? "").trim()].slice(0, 8).join("");
  const s = norm(state);
  return { ...s, groups: s.groups.map((g) => {
    if (g.id !== groupId) return g;
    const { emoji: _old, ...rest } = g;
    return e ? { ...rest, emoji: e } : rest;
  }) };
}

export function deleteGroup(state, groupId) {
  const s = norm(state);
  const flags = Object.fromEntries(Object.entries(s.flags).map(([a, l]) => [a, l.filter((g) => g !== groupId)]).filter(([, l]) => l.length));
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
  for (const [address, groupId] of Object.entries(s.flags)) { // groupId: the address's list of ids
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
      groups.push({ id, name: String(g.name ?? "").trim(), color: validColor(g.color) ? g.color : COLORS[0].id });
    }
    for (const [tabId, groupId] of Object.entries(obj(sp?.tabs))) {
      const id = ids.get(groupId);
      if (!id) continue;
      for (const address of membersOf(spaceId, tabId) ?? []) flags[address] = [...(flags[address] ?? []).filter((x) => x !== id), id];
    }
  }
  return { groups, flags, seen: {} };
}
