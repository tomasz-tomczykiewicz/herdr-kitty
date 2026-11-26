// A short number 1–9 per live agent for Cmd+1…9 (Herdr's terminal numbers only grow).
// Each new agent takes the smallest free number; a closed one frees it. Pure: tested with Node.

export const SLOTS = 9;

const ok = (n) => Number.isInteger(n) && n >= 1 && n <= SLOTS;

// map: address → number. An empty `live` (right after a start) changes nothing.
// Returns the same object when nothing changed.
export function assignSlots(map, live) {
  const prev = map && typeof map === "object" ? map : {};
  if (!live.length) return prev;
  const next = {};
  const used = new Set();
  const fresh = [];
  for (const a of new Set(live)) {
    const n = Object.prototype.hasOwnProperty.call(prev, a) ? prev[a] : null;
    if (ok(n) && !used.has(n)) { next[a] = n; used.add(n); } else fresh.push(a);
  }
  for (const a of fresh) {
    let n = 1;
    while (n <= SLOTS && used.has(n)) n++;
    if (n > SLOTS) continue;
    next[a] = n;
    used.add(n);
  }
  const same = Object.keys(next).length === Object.keys(prev).length && Object.entries(next).every(([a, n]) => prev[a] === n);
  return same && prev === map ? prev : next;
}

export function addressOf(map, n) {
  if (!map || typeof map !== "object") return null;
  return Object.keys(map).find((a) => map[a] === n) ?? null;
}
