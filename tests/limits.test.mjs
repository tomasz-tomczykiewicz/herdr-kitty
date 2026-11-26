import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";

const { newSession } = await import(`${homedir()}/.config/herdr-app/mods/kitty-session/limits.js`);

const NOW = 1_800_000_000;
const other = (five, fiveReset, week, weekReset) => ({
  input: { session_id: "x", cost: { total_cost_usd: 3 }, context_window: { used_percentage: 40 },
    rate_limits: { five_hour: { used_percentage: five, resets_at: fiveReset }, seven_day: { used_percentage: week, resets_at: weekReset } } },
  ctx_pct: 40, usage_pct: five, reset_epoch: fiveReset, reset: "20:00", at: NOW - 60,
});

test("nowa sesja: kontekst 0, limity konta z innego agenta, bez jego kosztów", () => {
  const s = newSession(other(30, NOW + 3600, 12, NOW + 86400), NOW);
  assert.equal(s.fresh, true);
  assert.equal(s.input.context_window.used_percentage, 0);
  assert.deepEqual(s.input.rate_limits.five_hour, { used_percentage: 30, resets_at: NOW + 3600 });
  assert.deepEqual(s.input.rate_limits.seven_day, { used_percentage: 12, resets_at: NOW + 86400 });
  assert.equal(s.input.cost, undefined);
  assert.equal(s.input.session_id, undefined);
  assert.equal(s.reset, undefined);
});

test("okno już się zresetowało → 0% i nieznany reset", () => {
  const s = newSession(other(80, NOW - 10, 50, NOW - 5), NOW);
  assert.deepEqual(s.input.rate_limits.five_hour, { used_percentage: 0, resets_at: null });
  assert.deepEqual(s.input.rate_limits.seven_day, { used_percentage: 0, resets_at: null });
});

test("bez żadnego innego agenta: sam kontekst", () => {
  const s = newSession(null, NOW);
  assert.equal(s.input.context_window.used_percentage, 0);
  assert.equal(s.input.rate_limits, undefined);
  assert.equal(newSession({ input: {} }, NOW).input.rate_limits, undefined);
});

const { liveLimits } = await import(`${homedir()}/.config/herdr-app/mods/kitty-session/limits.js`);

test("liveLimits: okno po resecie → 0% bez godziny, trwające bez zmian", () => {
  const got = liveLimits(other(80, NOW - 10, 12, NOW + 86400), NOW);
  assert.deepEqual(got.five, { used: 0, resetsAt: null, expired: true });
  assert.deepEqual(got.week, { used: 12, resetsAt: NOW + 86400, expired: false });
});

test("liveLimits: stary format pliku (usage_pct, reset_epoch) i brak danych", () => {
  assert.deepEqual(liveLimits({ input: {}, usage_pct: 20, reset_epoch: NOW + 60 }, NOW).five, { used: 20, resetsAt: NOW + 60, expired: false });
  assert.deepEqual(liveLimits({ input: {}, usage_pct: 20, reset_epoch: NOW - 60 }, NOW).five, { used: 0, resetsAt: null, expired: true });
  assert.deepEqual(liveLimits({ input: {} }, NOW), { five: null, week: null });
  assert.deepEqual(liveLimits({ input: { rate_limits: { seven_day: { used_percentage: 3 } } } }, NOW).week, { used: 3, resetsAt: null, expired: false });
});
