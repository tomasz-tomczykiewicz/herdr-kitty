import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";
import { readFileSync } from "node:fs";

const MODS = `${homedir()}/.config/herdr-app/mods`;
const P = await import(`${MODS}/kitty-agents/parents.js`);

const none = () => null;

test("adopt and release", () => {
  const s = P.adopt(null, "t2", "t1", none);
  assert.deepEqual(s, { t2: "t1" });
  assert.equal(P.parentOf(s, "t2"), "t1");
  assert.equal(P.parentOf(s, "t1"), null);
  assert.deepEqual(P.release(s, "t2"), {});
});

test("garbage state reads as empty", () => {
  for (const bad of [null, "x", 3, [], { t2: 5 }]) assert.equal(P.parentOf(bad, "t2"), null);
});

test("adopt refuses itself and its own descendants", () => {
  const s = { t2: "t1" };
  const eff = (a) => ({ t2: "t1", t3: "t2" })[a] ?? null; // t1 → t2 → t3
  assert.equal(P.adopt(s, "t1", "t1", eff), s);
  assert.equal(P.adopt(s, "t1", "t2", eff), s, "under its child");
  assert.equal(P.adopt(s, "t1", "t3", eff), s, "under its grandchild");
  assert.deepEqual(P.adopt(s, "t3", "t1", eff), { t2: "t1", t3: "t1" });
});

test("effectiveParents: a moved parent wins while it lives, else the core parent", () => {
  const terms = [
    { address: "t1", state: "live" },
    { address: "t2", state: "live", parent: null },
    { address: "t3", state: "live", parent: "t1" },
    { address: "t4", state: "live" },
  ];
  const eff = P.effectiveParents({ t2: "t1", t3: "t4", t4: "t9" }, terms);
  assert.equal(eff.get("t2"), "t1");
  assert.equal(eff.get("t3"), "t4", "moved away from its core parent");
  assert.equal(eff.has("t4"), false, "parent t9 isn't live: back on top");
  assert.equal(eff.has("t1"), false);
});

test("pruneParents drops entries whose child or parent is gone", () => {
  const s = { t2: "t1", t3: "t9", t8: "t1" };
  assert.deepEqual(P.pruneParents(s, ["t1", "t2", "t3"]), { t2: "t1" });
  const kept = { t2: "t1" };
  assert.equal(P.pruneParents(kept, ["t1", "t2"]), kept, "same object when nothing changed");
  assert.equal(P.pruneParents(s, []), s, "nothing live yet: unchanged");
});

test("kitty-tabs carries an exact copy of parents.js", () => {
  assert.equal(readFileSync(`${MODS}/kitty-tabs/parents.js`, "utf8"), readFileSync(`${MODS}/kitty-agents/parents.js`, "utf8"));
});
