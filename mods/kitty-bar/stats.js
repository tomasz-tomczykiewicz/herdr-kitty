// The numbers the session bar shows for one session file, the same rules the Session panel's
// rings used: context by level, 5 h and week by pace. Pure: tested with Node.
import { pace, weekdayPace, FIVE_HOURS, WEEK } from "./pace.js";
import { liveLimits } from "./limits.js";

const LEVEL_OF = (pct) => (pct >= 80 ? "over" : pct >= 50 ? "warn" : "ok");
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const two = (n) => String(n).padStart(2, "0");
const resetDay = (epoch) => {
  if (!Number.isFinite(epoch)) return "";
  const d = new Date(epoch * 1000);
  return `reset ${DAYS[d.getDay()]} ${two(d.getHours())}:${two(d.getMinutes())}`;
};
const tempo = (p) => (p.projected == null ? "" : `pace ~${Math.round(p.projected)}%`);
// The tooltip, one fact a line; the week adds its pace with weekends left out.
const hintOf = (p, wd = null) => (p.projected == null ? null : [
  `${Math.round(p.elapsed * 100)}% of the window has passed`,
  `${Math.round(p.elapsed * 100 + p.ahead)}% used`,
  `At this pace: ~${Math.round(p.projected)}% at reset`,
  wd && (wd.projected == null ? "Weekdays only: no work day has passed yet"
    : `Weekdays only: ${Math.round(wd.elapsed * 100)}% passed, ~${Math.round(wd.projected)}% at reset`),
].filter(Boolean).join("\n"));

// s: a session file (or newSession()'s result, marked `fresh`) or null; nowSec: now.
// → { ctx: {pct, level} | null, five / week: {pct, level, sub, hint, elapsed} | null, cost: "$1.23" | null }
export function barStats(s, nowSec) {
  const i = s?.input ?? {};
  const ctxPct = s?.fresh ? null : (i.context_window?.used_percentage ?? s?.ctx_pct ?? null);
  const lim = liveLimits(s, nowSec);
  const win = (w, len, sub) => {
    if (!w) return null;
    const p = pace(w.used, w.resetsAt, len, nowSec);
    const wd = len === WEEK ? weekdayPace(w.used, w.resetsAt, nowSec) : null;
    return { pct: w.used, level: p.level, sub: w.expired ? "reset passed" : sub(w, p), hint: hintOf(p, wd), elapsed: p.elapsed };
  };
  const cost = i.cost?.total_cost_usd;
  return {
    ctx: Number.isFinite(ctxPct) ? { pct: ctxPct, level: LEVEL_OF(ctxPct) } : null,
    five: win(lim.five, FIVE_HOURS, (w, p) => (s.reset ? `reset ${s.reset}` : resetDay(w.resetsAt) || tempo(p))),
    week: win(lim.week, WEEK, (w, p) => resetDay(w.resetsAt) || tempo(p)),
    cost: !s?.fresh && Number.isFinite(cost) ? `$${cost.toFixed(2)}` : null,
  };
}
