import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";

const { BREEDS, ACCESSORIES, assign, catPath, variantOf } = await import(
  `${homedir()}/.config/herdr-app/mods/kitty-agents/cats.js`
);

const DAY = 86400000;
const NOW = 100 * DAY;
const addrs = (n) => Array.from({ length: n }, (_, i) => `t${i + 1}`);
// address → variant of the live (or kept) entries
const v = (map) => Object.fromEntries(Object.entries(map).map(([k, e]) => [k, e.v]));

test("16 ras i 2 akcesoria", () => {
  assert.equal(BREEDS.length, 16);
  assert.equal(BREEDS[0], "persian");
  assert.deepEqual(ACCESSORIES, ["bow", "hat"]);
});

test("nowi agenci dostają rasy po kolei", () => {
  assert.deepEqual(v(assign({}, ["t1", "t2"], NOW)), { t1: "persian", t2: "siamese" });
});

test("żywi zachowują rasę, nie mutuje wejścia", () => {
  const prev = assign({}, ["t1", "t2"], NOW);
  const copy = structuredClone(prev);
  assert.deepEqual(v(assign(prev, ["t2", "t3"], NOW)), { t1: "persian", t2: "siamese", t3: "mainecoon" });
  assert.deepEqual(prev, copy);
});

test("restart: pusta lista nie kasuje kotów", () => {
  const saved = assign({}, ["t1", "t2", "t3"], NOW);
  const empty = assign(saved, [], NOW + 1000);
  assert.deepEqual(v(empty), v(saved));
  assert.deepEqual(v(assign(empty, ["t3", "t1", "t2"], NOW + 2000)), { t1: "persian", t2: "siamese", t3: "mainecoon" });
});

test("zdalny agent wraca po rozłączeniu z tym samym kotem", () => {
  const a = assign({}, ["vps/t7", "t1"], NOW);
  const gone = assign(a, ["t1", "t2"], NOW + DAY);
  assert.equal(gone.t2.v, "mainecoon", "nowy nie zabiera kota rozłączonemu");
  assert.equal(assign(gone, ["vps/t7", "t1", "t2"], NOW + 2 * DAY)["vps/t7"].v, "persian");
});

test("gdy wszystko zajęte, nowy przejmuje kota nieobecnego najdłużej", () => {
  let map = {};
  addrs(48).forEach((a, i) => { map = assign(map, [a], NOW + i); });
  const next = assign(map, ["new"], NOW + 1000);
  assert.equal(next.new.v, map.t1.v);
  assert.equal(next.t1, undefined, "przejęty wpis znika");
  assert.equal(next.t2.v, map.t2.v);
});

test("wpisy starsze niż 30 dni znikają", () => {
  const map = assign({}, ["t1"], NOW);
  assert.deepEqual(assign(map, [], NOW + 31 * DAY), {});
});

test("seen odświeżane najwyżej co godzinę (bez zapisu co render)", () => {
  const map = assign({}, ["t1"], NOW);
  assert.equal(assign(map, ["t1"], NOW + 60000), map, "bez zmian zwraca tę samą mapę");
  assert.equal(assign(map, ["t1"], NOW + 2 * 3600000).t1.seen, NOW + 2 * 3600000);
});

test("17. agent dostaje akcesorium, 49. wraca do cyklu", () => {
  const m17 = assign({}, addrs(17), NOW);
  assert.equal(m17.t17.v, "persian+bow");
  assert.equal(new Set(Object.values(v(m17))).size, 17);
  assert.equal(assign({}, addrs(33), NOW).t33.v, "persian+hat");
  assert.equal(assign({}, addrs(49), NOW).t49.v, "persian");
});

test("śmieci w mapie i stary format", () => {
  assert.deepEqual(v(assign({ t1: { v: "unicorn", seen: NOW } }, ["t1"], NOW)), { t1: "persian" });
  assert.deepEqual(v(assign(null, ["t1"], NOW)), { t1: "persian" });
  assert.deepEqual(v(assign({ t1: "siamese" }, ["t1"], NOW)), { t1: "siamese" });
});

test("duplikaty i adresy jak klucze prototypu", () => {
  assert.deepEqual(v(assign({}, ["t1", "t1", "t2"], NOW)), { t1: "persian", t2: "siamese" });
  assert.deepEqual(v(assign({}, ["constructor", "t1"], NOW)), { constructor: "persian", t1: "siamese" });
});

test("variantOf i catPath", () => {
  const map = assign({}, ["t1"], NOW);
  assert.equal(variantOf(map, "t1"), "persian");
  assert.equal(variantOf(map, "toString"), null);
  assert.equal(catPath("ginger"), "mods/kitty-agents/cats/ginger.svg");
  assert.equal(catPath("ginger+hat"), "mods/kitty-agents/cats/ginger-hat.svg");
});
