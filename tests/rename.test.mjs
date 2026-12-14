import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";

const { renameTo, customTitle } = await import(`${homedir()}/.config/herdr-app/mods/kitty-agents/rename.js`);
const tab = (name, named = true) => ({ id: "tb1", name, named });

test("customTitle: the latest /rename in a grep of the transcript", () => {
  const out = '"customTitle":"Stary"\n"customTitle":"Promocja \\"zimowa\\" świąteczna"\n';
  assert.equal(customTitle(out), 'Promocja "zimowa" świąteczna');
  assert.equal(customTitle(""), null);
  assert.equal(customTitle('"customTitle":"zepsu'), null);
});

test("renameTo: a /rename the tab doesn't show yet renames it, once", () => {
  // Tab named with the old AI title; Claude now titles the terminal with the new name.
  assert.equal(renameTo({ tab: tab("Monetyzacja v2"), live: "Promocja", custom: "Promocja", applied: undefined }), "Promocja");
  // Already done: the person renamed the tab by hand afterwards, keep theirs.
  assert.equal(renameTo({ tab: tab("Mój opis"), live: "Promocja", custom: "Promocja", applied: "Promocja" }), null);
  // A newer /rename wins again.
  assert.equal(renameTo({ tab: tab("Mój opis"), live: "Zima", custom: "Zima", applied: "Promocja" }), "Zima");
});

test("renameTo: nothing to do", () => {
  assert.equal(renameTo({ tab: tab("Promocja"), live: "Promocja", custom: "Promocja" }), null); // already shown
  assert.equal(renameTo({ tab: tab("2", false), live: "Promocja", custom: "Promocja" }), null); // unnamed: shows the live title anyway
  assert.equal(renameTo({ tab: tab("Opis"), live: "Promocja", custom: null }), null); // no /rename
  assert.equal(renameTo({ tab: tab("Opis"), live: "Coś innego", custom: "Promocja" }), null); // the title isn't the /rename (yet)
  assert.equal(renameTo({ tab: null, live: "Promocja", custom: "Promocja" }), null);
});
