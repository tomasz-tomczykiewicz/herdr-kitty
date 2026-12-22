import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";
import { readFileSync } from "node:fs";

const APP = `${homedir()}/.config/herdr-app`;
const { LEVELS, newGame, neighbours, numbers, press, toggleFlag, minesLeft, restore, advance, clock, cellSize, cellAt } =
  await import(`${APP}/mods/kitty-mines/mines.js`);

// The same numbers every run.
const seeded = (s) => () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
// A game drawn as rows: "*" is a mine, "." is not.
function drawn(...rows) {
  const cells = rows.join("");
  return { level: "easy", cols: rows[0].length, rows: rows.length, mines: [...cells].filter((c) => c === "*").length, status: "playing", elapsed: 0, hit: null,
    mine: [...cells].map((c) => (c === "*" ? 1 : 0)), open: [...cells].map(() => 0), flag: [...cells].map(() => 0) };
}
const sum = (a) => a.reduce((x, y) => x + y, 0);

test("levels: the classic three, Hard standing up to fit the panel", () => {
  assert.deepEqual(LEVELS.map((l) => [l.id, l.cols, l.rows, l.mines]), [["easy", 9, 9, 10], ["medium", 16, 16, 40], ["hard", 16, 30, 99]]);
});

test("neighbours stay on the board", () => {
  const g = drawn("...", "...", "...");
  assert.deepEqual(neighbours(g, 0).sort((a, b) => a - b), [1, 3, 4]);
  assert.deepEqual(neighbours(g, 4).sort((a, b) => a - b), [0, 1, 2, 3, 5, 6, 7, 8]);
  assert.deepEqual(neighbours(g, 5).sort((a, b) => a - b), [1, 2, 4, 7, 8]);
});

test("numbers: how many mines touch each cell", () => {
  assert.deepEqual(numbers(drawn("*..", ".*.", "...")).filter((_, i) => i !== 0 && i !== 4), [2, 1, 2, 1, 1, 1, 1]);
});

test("the first press never hits a mine and opens an area, wherever it is", () => {
  for (const { id, mines, cols, rows } of LEVELS) {
    for (const i of [0, cols - 1, cols * rows - 1, Math.floor(cols * rows / 2)]) {
      for (let s = 1; s <= 20; s++) {
        const g = press(newGame(id), i, seeded(s));
        assert.equal(sum(g.mine), mines);
        assert.equal(numbers(g)[i], 0);
        assert.ok(g.open[i] && neighbours(g, i).every((n) => g.open[n]));
        assert.ok(g.status === "playing" || g.status === "won");
      }
    }
  }
});

test("an empty area opens up to its numbers, and leaves flags closed", () => {
  const g = drawn("....", "....", "...*");
  assert.deepEqual(press(g, 0).open, [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0]);
  const flagged = toggleFlag(g, 1);
  assert.equal(press(flagged, 0).open[1], 0);
});

test("a press does not change the game it got", () => {
  const g = drawn("..*");
  press(g, 0); toggleFlag(g, 1);
  assert.deepEqual([g.open, g.flag, g.status], [[0, 0, 0], [0, 0, 0], "playing"]);
});

test("a mine ends the game and remembers which", () => {
  const g = press(drawn("..*"), 2);
  assert.equal(g.status, "lost");
  assert.equal(g.hit, 2);
  assert.equal(press(g, 0), g);
  assert.equal(toggleFlag(g, 0), g);
});

test("every safe cell open wins, and the mines get their flags", () => {
  const g = press(press(drawn(".*."), 0), 2);
  assert.equal(g.status, "won");
  assert.deepEqual(g.flag, [0, 1, 0]);
  assert.equal(minesLeft(g), 0);
});

test("flags: on, off, not on an open cell, and a flagged cell can't be opened", () => {
  let g = toggleFlag(drawn("..*"), 2);
  assert.equal(minesLeft(g), 0);
  assert.equal(press(g, 2), g);
  g = toggleFlag(g, 2);
  assert.equal(minesLeft(g), 1);
  g = press(g, 1);
  assert.equal(toggleFlag(g, 1), g);
  assert.equal(minesLeft(toggleFlag(toggleFlag(drawn("..*"), 0), 1)), -1);
});

test("a flag before the first press stays", () => {
  const g = toggleFlag(newGame("easy"), 80);
  assert.equal(g.flag[80], 1);
  assert.equal(press(g, 80), g);
  assert.equal(press(g, 0, seeded(3)).flag[80], 1);
});

test("pressing a number with all its flags opens the rest around it", () => {
  let g = press(drawn("*..", "...", "..."), 4);
  assert.equal(press(g, 4), g); // no flag yet
  const right = press(toggleFlag(g, 0), 4);
  assert.equal(right.status, "won");
  const wrong = press(toggleFlag(g, 1), 4);
  assert.equal(wrong.status, "lost");
  assert.equal(wrong.hit, 0);
});

test("a saved game comes back; a broken one doesn't", () => {
  const g = press(newGame("medium"), 5, seeded(9));
  assert.deepEqual(restore(JSON.stringify(g), "medium"), g);
  assert.deepEqual(restore(JSON.stringify(newGame("easy")), "easy"), newGame("easy"));
  for (const bad of [null, "", "{", "null", "[]", JSON.stringify(g).slice(0, 50), JSON.stringify({ ...g, mine: [1] }), JSON.stringify({ ...g, status: "x" }),
    JSON.stringify({ ...g, elapsed: "9" }), JSON.stringify({ ...g, mine: g.mine.map(() => 0) })]) assert.equal(restore(bad, "medium"), null, bad);
  assert.equal(restore(JSON.stringify(g), "easy"), null);
});

test("the clock: counts from the last tick, and not a sleep of the Mac", () => {
  assert.equal(advance(5000, 10_000, 11_000), 6000);
  assert.equal(advance(5000, null, 11_000), 5000);
  assert.equal(advance(5000, 10_000, 9_000), 5000);
  assert.equal(advance(5000, 10_000, 3_600_000), 7000);
  assert.deepEqual([0, 59_999, 60_000, 754_000, 3_723_000].map(clock), ["0:00", "0:59", "1:00", "12:34", "62:03"]);
});

test("cells fill the panel within limits", () => {
  assert.equal(cellSize({ cols: 9, rows: 9 }, 342, 900), 34); // no bigger
  assert.equal(cellSize({ cols: 16, rows: 16 }, 342, 900), 21);
  assert.equal(cellSize({ cols: 16, rows: 30 }, 600, 750), 25); // the height decides
  assert.equal(cellSize({ cols: 16, rows: 30 }, 342, 300), 18); // no smaller: it scrolls
  assert.equal(cellSize({ cols: 16, rows: 16 }, 254, 900), 15); // but never wider than the panel
  assert.equal(cellSize({ cols: 9, rows: 9 }, 0, 0), 24); // before the first layout
});

test("the cell under the pointer; null outside the board", () => {
  const g = { cols: 9, rows: 9 };
  assert.equal(cellAt(g, 20, { x: 0, y: 0 }), 0);
  assert.equal(cellAt(g, 20, { x: 179.9, y: 21 }), 17);
  assert.equal(cellAt(g, 20, { x: 180, y: 21 }), null);
  assert.equal(cellAt(g, 20, { x: 5, y: -1 }), null);
  assert.equal(cellAt(g, 20, undefined), null);
});

test("wiring: a button in both top bars and an entry in the layout", () => {
  for (const mod of ["kitty-bar", "kitty-tabs"]) {
    const bar = readFileSync(`${APP}/mods/${mod}/main.js`, "utf8");
    assert.ok(bar.includes('panelButton("mines"'), `${mod} has no Minesweeper button`);
    assert.ok(/const enabled = \[([^\n]*)\];/.exec(bar)?.[1].includes('"mines"'), `${mod} \`enabled\` lacks "mines"`);
    assert.ok(readFileSync(`${APP}/mods/${mod}/mines.svg`, "utf8").startsWith("<svg"));
  }
  const find = (n, id) => (n?.id === id ? n : (n?.children ?? []).map((c) => find(c, id)).find(Boolean) ?? null);
  const body = find(JSON.parse(readFileSync(`${APP}/layouts/kitty.json`, "utf8")), "panel-body");
  assert.equal(body.children.find((c) => c.id === "mines")?.content?.mod, "kitty-mines");
});

const { mix, palette, wave, sparks, confetti } = await import(`${APP}/mods/kitty-mines/fx.js`);
const { contrast } = await import("../tools/themes.mjs");

test("mix: from one color to the other", () => {
  assert.equal(mix("#000000", "#ffffff", 0), "#000000");
  assert.equal(mix("#000000", "#ffffff", 1), "#ffffff");
  assert.equal(mix("#102030", "#30405080", 0.5), "#203040");
});

test("palette: in every theme a closed tile stands out from an open cell", () => {
  for (const name of ["atom-one-light", "catppuccin-latte", "catppuccin-mocha", "rose-pine-dawn", "rose-pine-moon", "everforest-light", "everforest-dark", "gruvbox-light", "gruvbox-dark", "tokyo-night-day", "tokyo-night-storm"]) {
    const th = JSON.parse(readFileSync(new URL(`../themes/${name}.json`, import.meta.url), "utf8"));
    const p = palette({ ...th.colors, ansi2: th.ansi[2] });
    for (const { face } of [...p.tiles, ...p.won]) assert.ok(contrast(face, p.tray) >= 1.4, `${name}: ${face} on ${p.tray} is ${contrast(face, p.tray).toFixed(2)}`);
  }
});

test("a wave starts where you pressed, spreads evenly and ends in time", () => {
  const w = wave({ cols: 5 }, [12, 13, 14, 2, 0], 12, 30, 50);
  assert.deepEqual([...w], [[12, 0], [13, 30], [14, 50], [2, 50], [0, 50]]);
});

test("sparks stay in reach; confetti starts inside and falls out of the panel", () => {
  for (const s of sparks(20, 80, seeded(4))) assert.ok(Math.hypot(s.x, s.y) <= 80 && s.size >= 3 && s.color < 3);
  for (const c of confetti(50, 360, 700, seeded(4))) assert.ok(c.x >= 0 && c.x <= 360 && c.y > 700 && c.delay + c.ms <= 3300 && c.color < 6);
});

test("Kitty mode: every picture it needs is there; paws take the theme's color and each digit differs", () => {
  const src = readFileSync(`${APP}/mods/kitty-mines/main.js`, "utf8");
  const pic = (name) => readFileSync(`${APP}/mods/kitty-mines/${name}.svg`, "utf8");
  const names = [...src.matchAll(/\{ flag: "([^"]+)", mine: "([^"]+)"/g)].flatMap((m) => [m[1], m[2]]);
  assert.deepEqual(names, ["flag", "mine", "fish", "cat-hiss"]);
  for (const name of names) assert.ok(pic(name).startsWith("<svg"), name);
  const paws = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => pic(`paw-${n}`));
  assert.equal(new Set(paws).size, 8);
  for (const p of paws) assert.deepEqual([...p.matchAll(/fill="([^"]+)"/g)].map((m) => m[1]), ["#000"]);
});
