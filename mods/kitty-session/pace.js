// Is usage on pace for its window? Compares what's used with how much of the window is gone,
// the same thing the ring shows (arc vs the time marker). Pure: tested with Node.

export const FIVE_HOURS = 5 * 3600;
export const WEEK = 7 * 24 * 3600;

// used: % of the limit; resetsAt: epoch s (or null); windowSec: its length; nowSec: now.
// → { level, projected: % at reset, ahead: points past the marker, elapsed: 0..1 } (null without a reset)
//   ok: the arc isn't past the marker; warn: up to 10 points past;
//   over: more than that, or on course to run out (>100% at reset) once 80% is used.
export function pace(used, resetsAt, windowSec, nowSec) {
  if (!Number.isFinite(resetsAt) || resetsAt <= 0) {
    return { level: used >= 80 ? "over" : used >= 50 ? "warn" : "ok", projected: null, ahead: null, elapsed: null };
  }
  const left = Math.max(0, resetsAt - nowSec);
  const elapsed = Math.min(1, Math.max(0, (windowSec - left) / windowSec));
  const ahead = used - elapsed * 100;
  const projected = used / Math.max(elapsed, 0.001);
  const level = ahead <= 0 ? "ok"
    : ahead > 10 || (used >= 80 && projected > 100) ? "over"
    : "warn";
  return { level, projected, ahead, elapsed };
}
