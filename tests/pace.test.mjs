import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";

const { pace, FIVE_HOURS, WEEK } = await import(`${homedir()}/.config/herdr-app/mods/kitty-session/pace.js`);
const NOW = 1_800_000_000;
// reset in `left` s; elapsed = (win - left) / win
const at = (used, elapsedPct, win = FIVE_HOURS) => pace(used, NOW + win * (1 - elapsedPct / 100), win, NOW);

test("zielony: łuk nie wychodzi za znacznik", () => {
  assert.equal(at(40, 50).level, "ok");
  assert.equal(at(50, 50).level, "ok");
  assert.equal(at(0, 0).level, "ok");
});

test("żółty: za znacznikiem do 10 pkt", () => {
  assert.equal(at(5, 4.3).level, "warn"); // przypadek z ekranu: 5h
  assert.equal(at(5, 3.6, WEEK).level, "warn"); // tydzień
  assert.equal(at(60, 50).level, "warn");
});

test("czerwony: więcej niż 10 pkt albo limit przed resetem", () => {
  assert.equal(at(25, 10).level, "over");
  assert.equal(at(95, 90).level, "over"); // 5 pkt, ale ~106% na koniec i blisko limitu
  assert.equal(at(100, 99).level, "over");
});

test("prognoza, wyprzedzenie i znacznik", () => {
  const p = at(5, 4);
  assert.equal(Math.round(p.elapsed * 100), 4);
  assert.equal(Math.round(p.projected), 125);
  assert.equal(Math.round(p.ahead), 1);
});

test("brak resetu → progi absolutne", () => {
  assert.equal(pace(30, null, FIVE_HOURS, NOW).level, "ok");
  assert.equal(pace(60, null, FIVE_HOURS, NOW).level, "warn");
  assert.equal(pace(85, null, FIVE_HOURS, NOW).level, "over");
  assert.equal(pace(30, null, FIVE_HOURS, NOW).elapsed, null);
});
