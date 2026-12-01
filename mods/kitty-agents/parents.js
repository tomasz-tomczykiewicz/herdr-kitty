// "Move under…": a parent set by hand, for an agent Herdr didn't start as a sub-agent (Herdr
// sets the real parent at spawn and can't change it). Shared "kitty.parents" = { child: parent }
// (terminal addresses). kitty-tabs keeps an exact copy (menu.js imports it). Pure: tested with Node.

const obj = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : {});

export function parentOf(state, address) {
  const p = obj(state)[address];
  return typeof p === "string" ? p : null;
}

// effectiveParent(address) → its parent as shown now, or null. Refuses (same object) to put an
// agent under itself or under one of its own descendants.
export function adopt(state, child, parent, effectiveParent) {
  const seen = new Set();
  for (let a = parent; a; a = effectiveParent(a)) {
    if (a === child || seen.has(a)) return state;
    seen.add(a);
  }
  return { ...obj(state), [child]: parent };
}

export function release(state, child) {
  const next = { ...obj(state) };
  delete next[child];
  return next;
}

// terminals: terminals() ({address, state, parent}). → Map(address → parent shown): the parent
// set by hand while that parent is live, else the one Herdr reports.
export function effectiveParents(state, terminals) {
  const live = new Set(terminals.filter((k) => k.state === "live").map((k) => k.address));
  const map = new Map();
  for (const k of terminals) {
    const manual = parentOf(state, k.address);
    const p = manual && live.has(manual) ? manual : k.parent ?? null;
    if (p) map.set(k.address, p);
  }
  return map;
}

// Drops entries whose child or parent is gone; the same object when nothing changed, and
// nothing at all while no terminal is known yet (right after a start).
export function pruneParents(state, liveAddresses) {
  if (!liveAddresses?.length) return state;
  const live = new Set(liveAddresses);
  const entries = Object.entries(obj(state)).filter(([c, p]) => typeof p === "string" && live.has(c) && live.has(p));
  return entries.length === Object.keys(obj(state)).length && state === obj(state) ? state : Object.fromEntries(entries);
}
