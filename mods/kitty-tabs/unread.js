// "Mark as unread" for agents, like mail. Pure: tested with Node.
// State: address → { at: ms marked, armed: bool }. Armed means looking at it now reads it;
// one marked while you're on it arms only after you leave it, so marking doesn't undo itself.

const KEEP = 7 * 24 * 3600 * 1000;

const valid = (e) => e && typeof e === "object" && Number.isFinite(e.at);

export function isUnread(state, address) {
  return Boolean(state && typeof state === "object" && Object.prototype.hasOwnProperty.call(state, address) && valid(state[address]));
}

export function markUnread(state, address, focusedAddress, now) {
  return { ...(state && typeof state === "object" ? state : {}), [address]: { at: now, armed: address !== focusedAddress } };
}

export function markRead(state, address) {
  const next = { ...(state && typeof state === "object" ? state : {}) };
  delete next[address];
  return next;
}

// Applies what's on screen now; returns the same object when nothing changed.
export function settle(state, focusedAddress, now) {
  const prev = state && typeof state === "object" ? state : {};
  let changed = prev !== state;
  const next = {};
  for (const [address, e] of Object.entries(prev)) {
    if (!valid(e) || now - e.at > KEEP) { changed = true; continue; }
    if (address === focusedAddress) {
      if (e.armed) { changed = true; continue; } // looked at it: read
      next[address] = e;
    } else if (!e.armed) {
      next[address] = { ...e, armed: true };
      changed = true;
    } else {
      next[address] = e;
    }
  }
  return changed ? next : prev;
}
