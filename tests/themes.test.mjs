import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { THEMES, contrast, readable } from "../tools/themes.mjs";

const dir = new URL("../themes/", import.meta.url);

test("themes/ holds exactly what the generator writes", () => {
  assert.deepEqual(readdirSync(dir).sort(), Object.keys(THEMES).map((n) => `${n}.json`).sort());
  for (const [n, t] of Object.entries(THEMES)) assert.deepEqual(JSON.parse(readFileSync(new URL(`${n}.json`, dir))), t, n);
});

test("every theme is complete: #rrggbb only, 16 ansi colors", () => {
  for (const [n, t] of Object.entries(THEMES)) {
    assert.equal(t.ansi.length, 16, n);
    for (const c of [t.background, t.foreground, t.selection, t.cursor, ...t.ansi, ...Object.values(t.colors)]) assert.match(c, /^#[0-9a-f]{6}$/, n);
  }
});

test("text reads on every ground it sits on, selection included", () => {
  for (const [n, t] of Object.entries(THEMES)) {
    const c = t.colors;
    for (const g of [c.background, c.chrome, c.selected]) {
      assert.ok(contrast(c.foreground, g) >= 6, `${n} foreground`);
      assert.ok(contrast(c.muted, g) >= 4.5, `${n} muted`);
      assert.ok(contrast(c.dim, g) >= 3, `${n} dim`);
      for (const k of ["accent", "working", "blocked", "done"]) assert.ok(contrast(c[k], g) >= 3.5, `${n} ${k}`);
    }
    assert.ok(contrast(t.foreground, t.selection) >= 4, `${n} selection ${contrast(t.foreground, t.selection)}`);
    t.ansi.forEach((a, i) => i && assert.ok(contrast(a, t.background) >= (i === 8 ? 3 : 4), `${n} ansi${i}`));
  }
});

test("readable leaves a color that already reads alone", () => {
  assert.equal(readable("#000000", ["#ffffff"], 4.5), "#000000");
  assert.notEqual(readable("#dddddd", ["#ffffff"], 4.5), "#dddddd");
});
