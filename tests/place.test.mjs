import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";

const { placeName, placeTip } = await import(`${homedir()}/.config/herdr-app/mods/kitty-agents/place.js`);
const HOME = "/Users/someone";

test("placeName: the folder's own name", () => {
  assert.equal(placeName(`${HOME}/repos/acme/webapp`, HOME), "webapp");
  assert.equal(placeName(`${HOME}/repos/acme/webapp/`, HOME), "webapp");
  assert.equal(placeName("/opt/tools", HOME), "tools");
});

test("placeName: ~ at home, / at the root, null when unknown", () => {
  assert.equal(placeName(HOME, HOME), "~");
  assert.equal(placeName(`${HOME}/`, HOME), "~");
  assert.equal(placeName("/", HOME), "/");
  assert.equal(placeName(null, HOME), null);
  assert.equal(placeName("", HOME), null);
});

test("placeTip: the whole path with ~ for home, then the git branch", () => {
  assert.equal(placeTip(`${HOME}/repos/acme/webapp`, "main", HOME), "~/repos/acme/webapp · main");
  assert.equal(placeTip(`${HOME}/repos/acme/webapp`, null, HOME), "~/repos/acme/webapp");
  assert.equal(placeTip(`${HOME}-other/x`, null, HOME), `${HOME}-other/x`);
  assert.equal(placeTip(HOME, null, HOME), "~");
  assert.equal(placeTip(null, "main", HOME), null);
});
