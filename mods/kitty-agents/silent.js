// Claude Code asks the terminal once, at start, whether it takes status reports (OSC 7501),
// and waits 2 s. Started in a busy moment, it misses the answer and never reports a status:
// Herdr doesn't list it as an agent, nor a pane attached to it (`hc attach`). Such a "silent"
// session still writes its transcript, so its turn tells working from done. Pure parts are
// tested with Node.

import { HC_GET, sessionAddress } from "./attach.js";

const base = (s) => String(s ?? "").split("/").pop();
const runsClaude = (rec) => base(rec?.foreground?.argv?.[0] ?? rec?.argv?.[0]) === "claude";

// The terminal running a silent Claude that `rec` (an `hc get` record) shows: itself, or
// `target` (the `hc get` record of the terminal it attaches to). Null when either reports
// a status (Herdr lists those) or no Claude runs there.
export function claudeTarget(rec, target) {
  if (!rec?.address || rec.status) return null;
  const t = runsClaude(rec) ? rec : target;
  if (!t?.address || t.status || !runsClaude(t)) return null;
  return t.address;
}

// The last user or assistant line of a transcript (sh -c LAST_TURN last <transcript>).
export const LAST_TURN = `tail -c 400000 "$1" 2>/dev/null | grep -E '"type":"(user|assistant)"' | tail -1`;

const INTERRUPTED = /\[Request interrupted by user/;

// That line → { status, since (ms) }: a turn that ended is done, one cut short idle, else
// working. A permission prompt reads as working (the transcript doesn't show it).
export function transcriptStatus(line) {
  let o;
  try { o = JSON.parse(String(line ?? "").trim()); } catch { return null; }
  if (!o || (o.type !== "user" && o.type !== "assistant")) return null;
  const since = Date.parse(o.timestamp) || null;
  if (o.type === "assistant") return { status: o.message?.stop_reason === "end_turn" ? "done" : "working", since };
  const c = o.message?.content;
  const text = typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => x?.text ?? "").join(" ") : "";
  return { status: INTERRUPTED.test(text) ? "idle" : "working", since };
}

// An agents()-shaped record for pane `p` (PaneInfo) from its session's turn. `seenAt`: when
// someone last looked at it (ms); a done turn looked at since it ended is idle, as Herdr does.
export function silentAgent(p, spaces, turn, seenAt = 0) {
  const sp = (spaces ?? []).find((s) => s.tabs?.some((tb) => tb.id === p.tab));
  const tab = sp?.tabs.find((tb) => tb.id === p.tab);
  const status = turn.status === "done" && turn.since != null && seenAt >= turn.since ? "idle" : turn.status;
  return {
    address: p.terminal, pane: p.pane, space: sp?.id ?? null, space_name: sp?.name ?? "", tab: p.tab,
    tab_index: tab?.index ?? 0, tab_name: tab?.name ?? "", status, since: turn.since, app: "claude-code",
    program: { key: "claude", name: "Claude Code", icon: null, tint: false, tile: null },
    title: String(p.title ?? "").replace(/^[^\p{L}\p{N}]+\s+/u, ""), pane_name: p.name ?? null,
    seq: 0, pinned: false, focused: Boolean(p.focused), silent: true,
  };
}

// address → the terminal running a silent Claude it shows, or null (cached `ttl` ms).
export function createSilentProbe(exec, terminals, now = Date.now, ttl = 30000) {
  const cache = {};
  const get = async (address) => {
    try {
      const r = await exec("sh", ["-c", HC_GET, "hc", address], { timeout: 5000 });
      return r?.code === 0 ? JSON.parse(r.stdout) : null;
    } catch { return null; }
  };
  return async (address) => {
    if (!address || address.includes("/")) return null;
    const hit = cache[address];
    if (hit && now() - hit.at < ttl) return hit.own;
    let own = null;
    const rec = await get(address);
    if (rec && !rec.status) {
      const to = runsClaude(rec) ? address : sessionAddress([rec, ...(terminals() ?? []).filter((x) => x?.address !== address)], address);
      own = claudeTarget(rec, to === address ? rec : await get(to));
    }
    cache[address] = { own, at: now() };
    return own;
  };
}
