import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";

const { badgeText } = await import(`${homedir()}/.config/herdr-app/mods/kitty-agents/badge.js`);
const a = (address, status) => ({ address, status });

test("liczy czekających, skończonych i oznaczonych jako nieprzeczytane, każdego raz", () => {
  const list = [a("t1", "blocked"), a("t2", "done"), a("t3", "working"), a("t4", "idle"), a("t5", "done")];
  assert.equal(badgeText(list, {}), "3");
  // t4 marked unread adds one; t2 marked too doesn't count twice
  assert.equal(badgeText(list, { t4: { at: 1 }, t2: { at: 1 } }), "4");
});

test("nic do zrobienia → null; zamknięty agent z oznaczeniem się nie liczy", () => {
  assert.equal(badgeText([a("t1", "working"), a("t2", "idle")], {}), null);
  assert.equal(badgeText([a("t1", "idle")], { t9: { at: 1 } }), null);
  assert.equal(badgeText([], null), null);
});
