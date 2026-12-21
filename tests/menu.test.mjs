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

const FLAGS = { groups: [{ id: "f1", name: "CV", color: "red" }, { id: "f2", name: "Billing", color: "blue" }], flags: {}, seen: {} };

test("with the flags state: every tag (unchecked), then New tag…", () => {
  const items = menuItems(one, {}, {}, FLAGS);
  assert.deepEqual(labels(items).slice(6), ["—", "CV", "Billing", "New tag…"]);
  assert.deepEqual(items.filter((i) => i.id?.startsWith("tag:")).map((i) => i.checked), [false, false]);
});

test("a tagged agent: its tags checked, Edit for each of them", () => {
  const tagged = { ...FLAGS, flags: { t1: ["f1"] } };
  const items = menuItems(one, {}, {}, tagged);
  assert.deepEqual(labels(items).slice(6), ["—", "CV", "Billing", "New tag…", "Edit CV…"]);
  assert.deepEqual(items.filter((i) => i.id?.startsWith("tag:")).map((i) => [i.id, i.checked]), [["tag:f1", true], ["tag:f2", false]]);
  assert.deepEqual(labels(menuItems(one, {}, {}, { ...FLAGS, flags: { t1: "f2" } })).slice(-2), ["New tag…", "Edit Billing…"], "old single-id state");
});

test("a tag with an emoji shows it before its name, in the list and in Edit", () => {
  const withEmoji = { ...FLAGS, groups: [{ ...FLAGS.groups[0], emoji: "🎄" }, FLAGS.groups[1]], flags: { t1: ["f1"] } };
  assert.deepEqual(labels(menuItems(one, {}, {}, withEmoji)).slice(6), ["—", "🎄 CV", "Billing", "New tag…", "Edit 🎄 CV…"]);
});

test("a tab-less row tags its terminal", () => {
  const row = { agents: [], tab: "tb1", space: "sp1", terminal: "t7" };
  assert.deepEqual(labels(menuItems(row, {}, {}, FLAGS)), ["Rename tab", "New tab", "Close tab", "—", "CV", "Billing", "New tag…"]);
  const store = { "kitty.agentFlags": FLAGS };
  const api = { run: () => {}, shared: (k) => store[k], setShared: (k, v) => { store[k] = v; }, focusedTerminal: () => null, now: () => 5 };
  runItem("tag:f2", row, api);
  assert.deepEqual(store["kitty.agentFlags"].flags.t7, ["f2"]);
});

test("runItem: tags toggle; the dialog for new and edit", () => {
  const store = { "kitty.agentFlags": FLAGS };
  const dialogs = [];
  const api = { run: () => {}, shared: (k) => store[k], setShared: (k, v) => { store[k] = v; }, focusedTerminal: () => null, now: () => 5, openFlagDialog: (d) => dialogs.push(d) };
  runItem("tag:f1", one, api);
  runItem("tag:f2", one, api);
  assert.deepEqual(store["kitty.agentFlags"].flags.t1, ["f1", "f2"]);
  runItem("tag:f1", one, api);
  assert.deepEqual(store["kitty.agentFlags"].flags.t1, ["f2"]);
  runItem("flag-edit:f2", one, api);
  runItem("flag-new", one, api);
  assert.deepEqual(dialogs, [{ group: "f2", address: "t1" }, { group: null, address: "t1" }]);
});

test("with the parents state: Move under…, and Move out once moved", () => {
  assert.deepEqual(labels(menuItems(one, {}, {}, FLAGS, {})).slice(-2), ["—", "Move under…"]);
  assert.deepEqual(labels(menuItems(one, {}, {}, FLAGS, { t1: "t5" })).slice(-3), ["—", "Move under…", "Move out"]);
  assert.ok(!labels(menuItems(one, {}, {}, FLAGS)).includes("Move under…"), "not without the parents state");
});

test("runItem: Move under opens the picker, Move out releases", () => {
  const store = { "kitty.parents": { t1: "t5" } };
  const picks = [];
  const api = { run: () => {}, shared: (k) => store[k], setShared: (k, v) => { store[k] = v; }, focusedTerminal: () => null, now: () => 5, openParentPicker: (d) => picks.push(d) };
  runItem("move", one, api);
  assert.deepEqual(picks, [{ address: "t1" }]);
  runItem("moveout", one, api);
  assert.deepEqual(store["kitty.parents"], {});
});

test("menuHeight fits rows and separators", () => {
  assert.equal(menuHeight(menuItems(one, {})), 10 + 5 * 30 + 9);
});

// kitty-tabs can't import from another mod, so it keeps a copy: the same bytes.
test("kitty-tabs carries exact copies of menu.js, unread.js, flags.js and parents.js", () => {
  for (const f of ["menu.js", "unread.js", "flags.js", "parents.js"]) {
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

test("a tag without a name or emoji reads as 'Unnamed tag' in the menu (its chip stays empty)", () => {
  const noName = { ...FLAGS, groups: [{ ...FLAGS.groups[0], name: "" }, FLAGS.groups[1]], flags: { t1: ["f1"] } };
  assert.deepEqual(labels(menuItems(one, {}, {}, noName)).slice(6), ["—", "Unnamed tag", "Billing", "New tag…", "Edit unnamed tag…"]);
});
