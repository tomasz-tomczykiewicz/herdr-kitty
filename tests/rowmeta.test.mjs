import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";

const { hcName, metaLine, visibleTags } = await import(`${homedir()}/.config/herdr-app/mods/kitty-agents/rowmeta.js`);

test("hcName: the terminal's own name, else the attached one's", () => {
  assert.equal(hcName([{ address: "t74", name: "net-gross" }, { address: "t76" }], "t76", "t74"), "net-gross");
  assert.equal(hcName([{ address: "t6v", name: "dark-mode" }], "t6v", null), "dark-mode");
  assert.equal(hcName([{ address: "t6v", name: "dark-mode" }, { address: "t6w", name: null }], "t6w", "t6v"), "dark-mode");
  assert.equal(hcName([{ address: "t3" }], "t3", null), null);
  assert.equal(hcName([{ address: "t3" }], "t3", "t3"), null);
  assert.equal(hcName(null, "t3", null), null);
});

test("metaLine: folder · name · address · ⌘slot · time; the address stays beside a slot", () => {
  assert.equal(metaLine({ where: "webapp", name: "dark-mode", slot: 6, address: "t6v", ago: "1m" }), "webapp · dark-mode · t6v · ⌘6 · 1m");
  assert.equal(metaLine({ where: "webapp", name: null, slot: null, address: "t9", ago: null }), "webapp · t9");
  assert.equal(metaLine({ where: null, name: "x", slot: 2, address: "t1", ago: "" }), "x · t1 · ⌘2");
});

test("visibleTags: at most 3, the rest counted", () => {
  const T = ["A", "B", "C", "D", "E"].map((id) => ({ id }));
  assert.deepEqual(visibleTags(T), { shown: T.slice(0, 3), more: 2 });
  assert.deepEqual(visibleTags(T.slice(0, 2)), { shown: T.slice(0, 2), more: 0 });
  assert.deepEqual(visibleTags([]), { shown: [], more: 0 });
  assert.deepEqual(visibleTags(T, 1), { shown: T.slice(0, 1), more: 4 });
});
