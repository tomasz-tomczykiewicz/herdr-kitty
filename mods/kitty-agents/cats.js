// Which kitten each agent is. Pure: no Herdr imports, tested with Node.
//
// The map is address → { v: variant, seen: ms }. Agents that leave keep their
// kitten (the list is empty right after a start, and remote machines drop out
// while they reconnect), so the same address gets the same kitten back. New
// agents take a kitten nobody holds; when all are held, the one gone longest.

export const BREEDS = [
  "persian", "siamese", "mainecoon", "british", "ginger", "black", "sphynx", "tortie",
  "ragdoll", "bengal", "scottishfold", "russianblue", "abyssinian", "norwegian", "devonrex", "tuxedo",
];
export const ACCESSORIES = ["bow", "hat"];

// Every variant in the order they are handed out: plain breeds, then each with a bow, then a hat.
const VARIANTS = [...BREEDS, ...ACCESSORIES.flatMap((acc) => BREEDS.map((b) => `${b}+${acc}`))];
const KNOWN = new Set(VARIANTS);
const HOUR = 3600000;
const KEEP = 30 * 24 * HOUR;

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function entryOf(raw, now) {
  if (typeof raw === "string") return KNOWN.has(raw) ? { v: raw, seen: now } : null; // first format
  if (raw && typeof raw === "object" && KNOWN.has(raw.v) && Number.isFinite(raw.seen)) return raw;
  return null;
}

// Returns the next map; the same object when nothing changed (so callers can skip saving).
export function assign(map, live, now) {
  const prev = map && typeof map === "object" && !Array.isArray(map) ? map : {};
  let changed = prev !== map;
  const next = {};
  const liveSet = new Set(live);
  const holders = new Map(); // variant → live holders
  const fresh = [];

  for (const addr of liveSet) {
    const e = own(prev, addr) ? entryOf(prev[addr], now) : null;
    if (e && !holders.has(e.v)) {
      const seen = now - e.seen > HOUR ? now : e.seen;
      next[addr] = seen === e.seen && e === prev[addr] ? e : { v: e.v, seen };
      if (next[addr] !== prev[addr]) changed = true;
      holders.set(e.v, 1);
    } else {
      fresh.push(addr);
    }
  }

  // Gone agents keep their kitten for a while.
  const gone = new Map(); // variant → [address, seen] of the gone holder seen most recently
  for (const addr of Object.keys(prev)) {
    if (liveSet.has(addr)) continue;
    const e = entryOf(prev[addr], now);
    if (!e || now - e.seen > KEEP) { changed = true; continue; }
    if (e !== prev[addr]) changed = true;
    next[addr] = e;
    const g = gone.get(e.v);
    if (!g || e.seen > g[1]) gone.set(e.v, [addr, e.seen]);
  }

  for (const addr of fresh) {
    // Fewest live holders; then not held by a gone agent; then gone longest; then order.
    let best = null;
    let bestKey = null;
    for (const v of VARIANTS) {
      const key = [holders.get(v) ?? 0, gone.has(v) ? gone.get(v)[1] : -Infinity];
      if (!bestKey || key[0] < bestKey[0] || (key[0] === bestKey[0] && key[1] < bestKey[1])) {
        best = v;
        bestKey = key;
      }
    }
    if (gone.has(best)) {
      for (const [a, e] of Object.entries(next)) if (!liveSet.has(a) && e.v === best) delete next[a];
      gone.delete(best);
    }
    next[addr] = { v: best, seen: now };
    holders.set(best, (holders.get(best) ?? 0) + 1);
    changed = true;
  }

  return changed ? next : prev;
}

export function variantOf(map, address) {
  return map && own(map, address) && KNOWN.has(map[address]?.v) ? map[address].v : null;
}

export function catPath(variant) {
  return `mods/kitty-agents/cats/${variant.replace("+", "-")}.svg`;
}
