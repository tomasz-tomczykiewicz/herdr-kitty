import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";
import { readFileSync } from "node:fs";

const MODS = `${homedir()}/.config/herdr-app/mods`;
const { barStats } = await import(`${MODS}/kitty-bar/stats.js`);
const { newSession } = await import(`${MODS}/kitty-bar/limits.js`);

const NOW = 1_800_000_000;
const session = (over = {}) => ({
  at: NOW - 60,
  input: {
    context_window: { used_percentage: 31 },
    cost: { total_cost_usd: 13.3, total_duration_ms: 3_600_000 },
    rate_limits: {
      five_hour: { used_percentage: 21, resets_at: NOW + 2 * 3600 },
      seven_day: { used_percentage: 70, resets_at: NOW + 24 * 3600 },
    },
    ...over,
  },
});

// kitty-bar can't import from kitty-session, so it keeps copies: the same bytes.
test("kitty-bar carries exact copies of pace.js and limits.js", () => {
  for (const f of ["pace.js", "limits.js"]) {
    assert.equal(readFileSync(`${MODS}/kitty-bar/${f}`, "utf8"), readFileSync(`${MODS}/kitty-session/${f}`, "utf8"), `kitty-bar/${f} differs: copy it from kitty-session`);
  }
});

test("a session: context, 5 h, week and cost", () => {
  const s = barStats(session(), NOW);
  assert.deepEqual(s.ctx, { pct: 31, level: "ok" });
  assert.equal(s.cost, "$13.30");
  assert.equal(s.five.pct, 21);
  assert.equal(s.week.pct, 70);
  assert.match(s.five.sub, /^reset (Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d\d:\d\d$/);
  assert.match(s.week.sub, /^reset (Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d\d:\d\d$/);
  assert.match(s.five.hint, /^Dot: \d+% of the window has passed, \d+% used\. At this pace: ~\d+% at reset$/);
  assert.ok(["ok", "warn", "over"].includes(s.five.level));
  assert.ok(s.five.elapsed > 0 && s.five.elapsed < 1);
});

test("context is colored by level", () => {
  assert.equal(barStats(session({ context_window: { used_percentage: 85 } }), NOW).ctx.level, "over");
  assert.equal(barStats(session({ context_window: { used_percentage: 55 } }), NOW).ctx.level, "warn");
  assert.equal(barStats(session({ context_window: { used_percentage: 49 } }), NOW).ctx.level, "ok");
});

test("a window past its reset reads 0% and 'reset passed'", () => {
  const s = barStats(session({ rate_limits: { five_hour: { used_percentage: 90, resets_at: NOW - 10 }, seven_day: { used_percentage: 70, resets_at: NOW + 3600 } } }), NOW);
  assert.equal(s.five.pct, 0);
  assert.equal(s.five.sub, "reset passed");
});

test("the old status line format: reset text from s.reset", () => {
  const s = barStats({ usage_pct: 40, reset: "21:50", input: { context_window: { used_percentage: 10 } } }, NOW);
  assert.equal(s.five.pct, 40);
  assert.equal(s.five.sub, "reset 21:50");
  assert.equal(s.week, null);
});

test("a new session borrowed from another: limits, no context and no cost", () => {
  const s = barStats(newSession(session(), NOW), NOW);
  assert.equal(s.ctx, null);
  assert.equal(s.cost, null);
  assert.equal(s.five.pct, 21);
  assert.equal(s.week.pct, 70);
});

test("nothing known: all null", () => {
  assert.deepEqual(barStats(null, NOW), { ctx: null, five: null, week: null, cost: null });
  assert.deepEqual(barStats({}, NOW), { ctx: null, five: null, week: null, cost: null });
});

const { pickTarget } = await import(`${MODS}/kitty-bar/target.js`);
const LIST = [{ address: "t1" }, { address: "t2" }];

test("pickTarget: the focused agent, else the last one, else none (account limits)", () => {
  assert.equal(pickTarget({ focusedAgent: "t2", focusedTerminal: "t2", list: LIST, last: "t1" }), "t2");
  assert.equal(pickTarget({ focusedAgent: null, focusedTerminal: "t1", list: LIST, last: null }), "t1");
  assert.equal(pickTarget({ focusedAgent: null, focusedTerminal: "t9", list: LIST, last: "t1" }), "t1", "a plain terminal keeps the last agent");
  assert.equal(pickTarget({ focusedAgent: null, focusedTerminal: "t9", list: LIST, last: null }), null, "no agent focused yet: none, not a random agent");
  assert.equal(pickTarget({ focusedAgent: null, focusedTerminal: "t9", list: LIST, last: "gone" }), null, "the last one closed: none");
  assert.equal(pickTarget({ focusedAgent: "t2", focusedTerminal: "t1", list: LIST, last: "t2" }), "t1", "a focused agent pane beats Herdr's stale agent (a silent Claude)");
});
