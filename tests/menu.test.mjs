import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";
import { readFileSync } from "node:fs";

const MODS = `${homedir()}/.config/herdr-app/mods`;
const { menuItems, runItem, menuHeight } = await import(`${MODS}/kitty-agents/menu.js`);

const labels = (items) => items.map((i) => (i.sep ? "—" : i.label));
const one = { agents: [{ address: "t1", pinned: false, status: "idle", seq: 1 }], tab: "tb1", space: "sp1" };

test("an agent in a tab gets the agent items, then the tab items", () => {
  assert.deepEqual(labels(menuItems(one, {})), ["Mark as unread", "Pin to the top", "—", "Rename tab", "New tab", "Close tab"]);
});

test("a finished agent not looked at offers Mark as read; once read, Mark as unread", () => {
  const t = { ...one, agents: [{ address: "t1", pinned: false, status: "done", seq: 4 }] };
  assert.equal(labels(menuItems(t, {}))[0], "Mark as read");
  assert.equal(labels(menuItems(t, {}, { t1: 4 }))[0], "Mark as unread");
});

test("Mark as read on a finished agent remembers it as read", () => {
  const store = { "kitty.unread": {}, "kitty.readDone": {} };
  const api = { run: () => {}, shared: (k) => store[k], setShared: (k, v) => { store[k] = v; }, focusedTerminal: () => null, now: () => 5 };
  runItem("unread", { ...one, agents: [{ address: "t1", pinned: false, status: "done", seq: 4 }] }, api);
  assert.deepEqual(store["kitty.readDone"], { t1: 4 });
  assert.deepEqual(store["kitty.unread"], {});
});

test("unread and pinned flip their labels", () => {
  const t = { ...one, agents: [{ address: "t1", pinned: true }] };
  assert.deepEqual(labels(menuItems(t, { t1: { at: 1, armed: true } })).slice(0, 2), ["Mark as read", "Unpin"]);
});

test("a tab without agents gets only tab items; an agent without a pane only agent items", () => {
  assert.deepEqual(labels(menuItems({ agents: [], tab: "tb1", space: "sp1" }, {})), ["Rename tab", "New tab", "Close tab"]);
  assert.deepEqual(labels(menuItems({ ...one, tab: null, space: null }, {})), ["Mark as unread", "Pin to the top"]);
});

test("runItem acts on every agent of the target and on its tab", () => {
  const calls = [];
  const store = {};
  const api = { run: (c, a) => calls.push([c, a]), shared: (k) => store[k], setShared: (k, v) => { store[k] = v; }, focusedTerminal: () => null, now: () => 5 };
  const two = { agents: [{ address: "t1", pinned: true }, { address: "t2", pinned: false }], tab: "tb1", space: "sp1" };
  runItem("unread", two, api);
  assert.deepEqual(Object.keys(store["kitty.unread"]), ["t1", "t2"]);
  runItem("unread", two, api);
  assert.deepEqual(store["kitty.unread"], {});
  runItem("pin", two, api);
  runItem("rename", two, api);
  runItem("new", two, api);
  runItem("close", two, api);
  assert.deepEqual(calls, [
    ["terminal.pin", { terminal: "t1", pinned: true }],
    ["terminal.pin", { terminal: "t2", pinned: true }],
    ["tab.rename", { id: "tb1" }],
    ["tab.new", { space: "sp1" }],
    ["tab.close", { id: "tb1" }],
  ]);
});

test("menuHeight fits rows and separators", () => {
  assert.equal(menuHeight(menuItems(one, {})), 10 + 5 * 30 + 9);
});

// kitty-tabs can't import from another mod, so it keeps a copy: the same bytes.
test("kitty-tabs carries an exact copy of menu.js and unread.js", () => {
  for (const f of ["menu.js", "unread.js"]) {
    assert.equal(readFileSync(`${MODS}/kitty-tabs/${f}`, "utf8"), readFileSync(`${MODS}/kitty-agents/${f}`, "utf8"), `kitty-tabs/${f} differs: copy it from kitty-agents`);
  }
});

// The guard: both right-click menus build their common part from menu.js.
test("tab bar and agents sidebar both use the shared menu", () => {
  for (const mod of ["kitty-tabs", "kitty-agents"]) {
    const src = readFileSync(`${MODS}/${mod}/main.js`, "utf8");
    assert.match(src, /menuItems\(/, `${mod} must build its right-click menu with menuItems()`);
    assert.match(src, /runItem\(/, `${mod} must run menu items with runItem()`);
  }
});
