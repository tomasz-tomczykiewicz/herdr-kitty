import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";

const { assignSlots, addressOf } = await import(`${homedir()}/.config/herdr-app/mods/kitty-agents/slots.js`);

test("najmniejszy wolny numer, żywi zachowują swój", () => {
  let s = assignSlots({}, ["t3", "t4", "t5"]);
  assert.deepEqual(s, { t3: 1, t4: 2, t5: 3 });
  s = assignSlots(s, ["t3", "t5", "t12"]); // t4 zamknięty
  assert.deepEqual(s, { t3: 1, t5: 3, t12: 2 });
});

test("pusta lista (start aplikacji) nic nie zmienia", () => {
  const s = { t3: 1, t5: 2 };
  assert.equal(assignSlots(s, []), s);
});

test("bez zmian zwraca ten sam obiekt; dziesiąty nie dostaje numeru", () => {
  const s = assignSlots({}, ["a", "b"]);
  assert.equal(assignSlots(s, ["b", "a"]), s);
  const ten = assignSlots({}, Array.from({ length: 10 }, (_, i) => `t${i}`));
  assert.equal(Object.keys(ten).length, 9);
  assert.equal(ten.t9, undefined);
});

test("śmieci i duplikaty numerów naprawiane", () => {
  assert.deepEqual(assignSlots({ t1: 0, t2: "x", t3: 4, t4: 4 }, ["t1", "t2", "t3", "t4"]), { t3: 4, t1: 1, t2: 2, t4: 3 });
  assert.deepEqual(assignSlots(null, ["t1"]), { t1: 1 });
});

test("addressOf", () => {
  assert.equal(addressOf({ t3: 1, t12: 2 }, 2), "t12");
  assert.equal(addressOf({ t3: 1 }, 5), null);
  assert.equal(addressOf(null, 1), null);
});
