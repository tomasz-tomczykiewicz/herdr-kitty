import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";
import { readFileSync } from "node:fs";

const MODS = `${homedir()}/.config/herdr-app/mods`;
const F = await import(`${MODS}/kitty-agents/flags.js`);
const G = await import(`${MODS}/kitty-tabs/groups.js`);
const DAY = 24 * 3600 * 1000;

const withCV = () => {
  const { state, groupId } = F.newGroup(null, "CV", 1000);
  return { state: F.flag(state, "t1", groupId), groupId };
};

test("the palette is the tab groups' palette", () => {
  assert.deepEqual(F.COLORS, G.COLORS);
  assert.equal(F.hexOf("red"), G.hexOf("red"));
  assert.equal(F.hexOf("nope"), G.hexOf("nope"));
});

test("newGroup: fresh id, the name, the first unused color", () => {
  const a = F.newGroup(null, "CV", 1000);
  assert.equal(a.groupId, "f1000");
  assert.deepEqual(a.state.groups, [{ id: "f1000", name: "CV", color: "grey" }]);
  const b = F.newGroup(a.state, "Billing", 2000);
  assert.equal(b.state.groups[1].color, "blue");
  assert.deepEqual(a.state.groups.length, 1, "input not mutated");
});

test("garbage state reads as empty", () => {
  for (const bad of [null, undefined, "x", 3, [], { groups: "no", flags: 7 }]) {
    assert.equal(F.groupOf(bad, "t1"), null);
    assert.equal(F.newGroup(bad, "A", 5).state.groups.length, 1);
  }
});

test("flag, groupOf, unflag", () => {
  const { state, groupId } = withCV();
  assert.deepEqual(F.groupOf(state, "t1"), { id: groupId, name: "CV", color: "grey" });
  assert.equal(F.groupOf(state, "t2"), null);
  assert.equal(F.groupOf(F.unflag(state, "t1"), "t1"), null);
  assert.equal(F.flag(state, "t2", "missing"), state, "unknown group: unchanged");
});

test("a flag pointing at a deleted group reads as unflagged", () => {
  const { state } = withCV();
  assert.equal(F.groupOf({ ...state, groups: [] }, "t1"), null);
});

test("rename, recolor, delete", () => {
  const { state, groupId } = withCV();
  assert.equal(F.groupOf(F.renameGroup(state, groupId, "Resume"), "t1").name, "Resume");
  assert.equal(F.groupOf(F.renameGroup(state, groupId, "  "), "t1").name, "", "blank name: the tag has no name");
  assert.equal(F.groupOf(F.recolorGroup(state, groupId, "red"), "t1").color, "red");
  assert.equal(F.recolorGroup(state, groupId, "plaid"), state);
  const gone = F.deleteGroup(state, groupId);
  assert.deepEqual(gone.groups, []);
  assert.deepEqual(gone.flags, {});
});

test("pruneFlags keeps live and recently seen flags, drops ones unseen for 7 days", () => {
  const { groupId } = withCV();
  let s = F.flag(F.flag(F.newGroup(null, "CV", 1000).state, "t1", "f1000"), "t2", "f1000");
  s = { ...s, seen: { t1: 0, t2: 0 } };
  const now = 8 * DAY;
  const kept = F.pruneFlags({ ...s, seen: { t1: now - 6 * DAY, t2: now - 8 * DAY } }, ["t9"], now);
  assert.ok(F.groupOf(kept, "t1"));
  assert.equal(F.groupOf(kept, "t2"), null);
  assert.equal(kept.groups.length, 1, "groups stay");
  const live = F.pruneFlags(s, ["t2"], now);
  assert.equal(F.groupOf(live, "t2").id, groupId);
  assert.equal(live.seen.t2, now);
});

test("pruneFlags returns the same object when nothing changed", () => {
  const { state } = withCV();
  const once = F.pruneFlags(state, ["t1"], 5000);
  assert.notEqual(once, state, "first sight records seen");
  assert.equal(F.pruneFlags(once, ["t1"], 6000), once, "seen again within the hour: same object");
});

test("migrate: one flag group per tab group, members flagged", () => {
  const tabGroups = {
    sp1: { groups: [{ id: "g1", name: "CV", color: "red", collapsed: false }, { id: "g2", name: "", color: "blue" }], tabs: { tb1: "g1", tb2: "g1", tb3: "g2" } },
    sp2: { groups: [], tabs: {} },
  };
  const members = { tb1: ["t1"], tb2: ["t2", "t3"], tb3: ["t9"] };
  const s = F.migrate(tabGroups, (_space, tab) => members[tab] ?? [], 7000);
  assert.equal(s.groups.length, 2);
  const cv = F.groupOf(s, "t1");
  assert.equal(cv.name, "CV");
  assert.equal(cv.color, "red");
  assert.notEqual(cv.id, "g1", "fresh id");
  assert.equal(F.groupOf(s, "t3").id, cv.id);
  assert.equal(F.groupOf(s, "t9").name, "", "a nameless tab group stays nameless");
  assert.deepEqual(F.migrate(null, () => [], 1), { groups: [], flags: {}, seen: {} });
});

test("kitty-tabs carries an exact copy of flags.js", () => {
  assert.equal(readFileSync(`${MODS}/kitty-tabs/flags.js`, "utf8"), readFileSync(`${MODS}/kitty-agents/flags.js`, "utf8"));
});

test("pruneFlags with nothing live (right after a start) changes nothing", () => {
  const { state } = withCV();
  const old = { ...state, seen: { t1: 0 } };
  assert.equal(F.pruneFlags(old, [], 30 * DAY), old);
});

// Several tags per address (docs/superpowers/specs/2026-12-07-three-line-rows-and-tags-design.md).
const A = { id: "a", name: "Alpha", color: "blue" }, B = { id: "b", name: "Beta", color: "red" };
const base = { groups: [A, B], flags: {}, seen: {} };

test("tagsOf reads the old single-id shape as one tag", () => {
  assert.deepEqual(F.tagsOf({ groups: [A, B], flags: { t1: "a" } }, "t1"), [A]);
  assert.deepEqual(F.tagsOf(base, "t1"), []);
  assert.deepEqual(F.tagsOf(null, "t1"), []);
});

test("flag adds a tag (no duplicates); groupOf is the first one", () => {
  const s2 = F.flag(F.flag(base, "t1", "a"), "t1", "b");
  assert.deepEqual(F.tagsOf(s2, "t1"), [A, B]);
  assert.deepEqual(F.groupOf(s2, "t1"), A);
  assert.deepEqual(F.flag(F.flag(base, "t1", "a"), "t1", "a").flags.t1, ["a"]);
  assert.deepEqual(F.flag(F.flag({ groups: [A, B], flags: { t1: "a" } }, "t1", "b"), "t1", "a").flags.t1, ["a", "b"]);
});

test("unflag removes one tag, or all of them", () => {
  const s2 = { ...F.flag(F.flag(base, "t1", "a"), "t1", "b"), seen: { t1: 5 } };
  assert.deepEqual(F.tagsOf(F.unflag(s2, "t1", "a"), "t1"), [B]);
  assert.equal(F.unflag(s2, "t1", "a").seen.t1, 5);
  const none = F.unflag(s2, "t1");
  assert.deepEqual(F.tagsOf(none, "t1"), []);
  assert.equal("t1" in none.seen, false);
  assert.equal("t1" in F.unflag(F.unflag(s2, "t1", "a"), "t1", "b").flags, false, "the last one gone: no entry");
});

test("toggleTag adds a missing tag and removes a present one", () => {
  const on = F.toggleTag(base, "t1", "a");
  assert.deepEqual(F.tagsOf(on, "t1"), [A]);
  assert.deepEqual(F.tagsOf(F.toggleTag(on, "t1", "a"), "t1"), []);
});

test("deleteGroup keeps the other tags; an address left with none drops out", () => {
  let s = F.flag(F.flag(base, "t1", "a"), "t1", "b");
  s = { ...F.flag(s, "t2", "a"), seen: { t1: 1, t2: 2 } };
  const gone = F.deleteGroup(s, "a");
  assert.deepEqual(F.tagsOf(gone, "t1"), [B]);
  assert.equal("t2" in gone.flags, false);
  assert.equal("t2" in gone.seen, false);
  assert.equal(gone.seen.t1, 1);
});

test("pruneFlags keeps lists for live and recent addresses", () => {
  const DAY = 86400000, now = 30 * DAY;
  const s = { groups: [A, B], flags: { t1: ["a", "b"], t2: ["a"] }, seen: { t1: now - 6 * DAY, t2: now - 8 * DAY } };
  const kept = F.pruneFlags(s, ["t9"], now);
  assert.deepEqual(kept.flags.t1, ["a", "b"]);
  assert.equal("t2" in kept.flags, false);
  const same = { groups: [A], flags: { t1: ["a"] }, seen: { t1: now } };
  assert.equal(F.pruneFlags(same, ["t1"], now + 1000), same, "list shape, nothing to do: same object");
});

test("own colors: any #rrggbb (written loosely) next to the palette", () => {
  assert.equal(F.hexColor("ff6a00"), "#ff6a00");
  assert.equal(F.hexColor(" #FF6A00 "), "#ff6a00");
  assert.equal(F.hexColor("#f60"), "#ff6600");
  assert.equal(F.hexColor("orange"), null);
  assert.equal(F.hexColor("#ff6a0"), null);
  assert.equal(F.hexOf("#123abc"), "#123abc");
  assert.equal(F.hexOf("red"), "#f28b82");
  const { state, groupId } = withCV();
  assert.equal(F.recolorGroup(state, groupId, "0A1B2C").groups[0].color, "#0a1b2c");
  assert.equal(F.recolorGroup(state, groupId, "nope"), state);
});

test("a chip's text: dark on a light color, white on a dark one", () => {
  assert.equal(F.textOn("#fdd663"), "#202124");
  assert.equal(F.textOn("#9aa0a6"), "#202124");
  assert.equal(F.textOn("#1a237e"), "#ffffff");
  assert.equal(F.textOn("#000000"), "#ffffff");
});

test("a tag's emoji: set, cleared, shown before its name", () => {
  const { state, groupId } = withCV();
  const s = F.setEmoji(state, groupId, " 🎄 ");
  assert.equal(s.groups[0].emoji, "🎄");
  assert.equal(F.tagLabel(s.groups[0]), "🎄 CV");
  const cleared = F.setEmoji(s, groupId, "  ");
  assert.equal("emoji" in cleared.groups[0], false);
  assert.equal(F.tagLabel(cleared.groups[0]), "CV");
  assert.equal([...F.setEmoji(state, groupId, "🎄🎁🎅🦌⛄️❄️").groups[0].emoji].length <= 8, true, "kept short");
});

test("migrate keeps a tab group's own hex color", () => {
  const got = F.migrate({ sp: { groups: [{ id: "g", name: "X", color: "#abcdef" }], tabs: {} } }, () => [], 1);
  assert.equal(got.groups[0].color, "#abcdef");
});

test("pickers: HSL colors, rows of 12, every swatch a color the tag can keep", async () => {
  const P = await import(`${MODS}/kitty-agents/picker.js`);
  assert.equal(P.hslHex(0, 100, 50), "#ff0000");
  assert.equal(P.hslHex(120, 100, 25), "#008000");
  assert.equal(P.hslHex(0, 0, 100), "#ffffff");
  assert.ok(P.SWATCH_ROWS.every((r) => r.length === 12));
  for (const c of P.SWATCH_ROWS.flat()) assert.equal(F.hexOf(c) !== undefined && (F.COLORS.some((x) => x.id === c) || F.hexColor(c) === c), true, c);
  assert.equal(P.EMOJI.length % 12, 0);
  assert.equal(P.EMOJI[0], "");
  assert.equal(new Set(P.EMOJI).size, P.EMOJI.length);
});

test("a tag without a name: no placeholder, just its emoji (or nothing)", () => {
  const { state, groupId } = F.newGroup(null, "  ", 1000);
  assert.equal(state.groups[0].name, "");
  assert.equal(F.tagLabel(state.groups[0]), "");
  assert.equal(F.tagLabel({ ...state.groups[0], emoji: "🔥" }), "🔥");
  assert.equal(F.tagLabel({ name: "CV", emoji: "🔥" }), "🔥 CV");
  const m = F.migrate({ s1: { groups: [{ id: "g1", name: "", color: "blue" }], tabs: {} } }, () => [], 5);
  assert.equal(m.groups[0].name, "");
  assert.ok(groupId);
});
