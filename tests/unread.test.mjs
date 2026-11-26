import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";

const { markUnread, markRead, settle, isUnread } = await import(`${homedir()}/.config/herdr-app/mods/kitty-agents/unread.js`);
const NOW = 1_800_000_000_000;

test("oznaczony w tle znika po wejściu w niego", () => {
  let u = markUnread({}, "t7", "t5", NOW);
  assert.ok(isUnread(u, "t7"));
  u = settle(u, "t5", NOW);
  assert.ok(isUnread(u, "t7"), "patrzę na inny → zostaje");
  u = settle(u, "t7", NOW);
  assert.ok(!isUnread(u, "t7"), "wszedłem → przeczytany");
});

test("oznaczony ten, w którym jestem: zostaje, aż wyjdę i wrócę", () => {
  let u = markUnread({}, "t5", "t5", NOW);
  u = settle(u, "t5", NOW);
  assert.ok(isUnread(u, "t5"), "dalej w nim → zostaje");
  u = settle(u, "t3", NOW);
  assert.ok(isUnread(u, "t5"));
  u = settle(u, "t5", NOW);
  assert.ok(!isUnread(u, "t5"));
});

test("ręcznie jako przeczytany; settle bez zmian zwraca ten sam obiekt", () => {
  const u = markUnread({}, "t7", null, NOW);
  assert.ok(!isUnread(markRead(u, "t7"), "t7"));
  assert.equal(settle(u, null, NOW), u);
  assert.equal(settle(u, "t5", NOW), u);
});

test("stare oznaczenia (>7 dni) znikają, śmieci ignorowane", () => {
  const u = markUnread({}, "t7", null, NOW);
  assert.ok(!isUnread(settle(u, null, NOW + 8 * 86400000), "t7"));
  assert.ok(!isUnread(null, "t7"));
  assert.ok(!isUnread({ t7: "x" }, "t7"));
  assert.deepEqual(settle({ t7: "x" }, null, NOW), {});
});
