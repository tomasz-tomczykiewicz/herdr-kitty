// A new agent has no status line yet, but the 5 h / weekly limits belong to the account:
// borrow them from the freshest other session and start the context at 0. Pure: tested with Node.

// other: another terminal's session file ({ input, ... }) or null; nowSec: now.
// → a session-like object marked `fresh`, without the other session's costs or names.
export function newSession(other, nowSec) {
  const input = { context_window: { used_percentage: 0 } };
  const rl = other?.input?.rate_limits;
  const win = (w) => {
    if (!w || !Number.isFinite(w.used_percentage)) return null;
    const live = Number.isFinite(w.resets_at) && w.resets_at > nowSec;
    return live ? { used_percentage: w.used_percentage, resets_at: w.resets_at } : { used_percentage: 0, resets_at: null };
  };
  const five = win(rl?.five_hour), week = win(rl?.seven_day);
  if (five || week) {
    input.rate_limits = {};
    if (five) input.rate_limits.five_hour = five;
    if (week) input.rate_limits.seven_day = week;
  }
  return { input, fresh: true };
}

// The 5 h and weekly windows as they are now: a window whose reset has passed is back
// at 0% (the status line hasn't run since, so its number is from the old window).
// s: a session file; → { five, week }, each { used, resetsAt, expired } or null.
export function liveLimits(s, nowSec) {
  const rl = s?.input?.rate_limits;
  const win = (used, resetsAt) => {
    if (!Number.isFinite(used)) return null;
    const known = Number.isFinite(resetsAt) && resetsAt > 0;
    if (known && resetsAt <= nowSec) return { used: 0, resetsAt: null, expired: true };
    return { used, resetsAt: known ? resetsAt : null, expired: false };
  };
  return {
    five: win(rl?.five_hour?.used_percentage ?? s?.usage_pct, rl?.five_hour?.resets_at ?? s?.reset_epoch),
    week: win(rl?.seven_day?.used_percentage, rl?.seven_day?.resets_at),
  };
}
