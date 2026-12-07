import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";
import { readFileSync } from "node:fs";

const MODS = `${homedir()}/.config/herdr-app/mods`;
const { sessionAddress } = await import(`${MODS}/kitty-session/attach.js`);

const terms = [
  { address: "t6v", name: "za06", argv: ["claude", "Implement ZA-06"] },
  { address: "t6w", argv: ["hc", "attach", "za06"] },
  { address: "t7a", argv: ["/Users/x/.local/bin/hc", "attach", "t6v"] },
  { address: "t7b", argv: ["sh", "-c", "hc attach --quiet za06"] },
  { address: "t7c", argv: ["hc", "attach", "missing"] },
  { address: "t7d", argv: ["claude"] },
  // As `hc get` shows a pane's shell: the attach is its foreground program.
  { address: "t7e", argv: ["/bin/zsh", "-l"], foreground: { argv: ["hc", "attach", "za06"] } },
];

test("sessionAddress: an `hc attach` pane reads the attached terminal's session", () => {
  assert.equal(sessionAddress(terms, "t6w"), "t6v");
  assert.equal(sessionAddress(terms, "t7a"), "t6v");
  assert.equal(sessionAddress(terms, "t7b"), "t6v");
  assert.equal(sessionAddress(terms, "t7e"), "t6v");
});

test("sessionAddress: anything else keeps its own address", () => {
  assert.equal(sessionAddress(terms, "t7c"), "t7c");
  assert.equal(sessionAddress(terms, "t7d"), "t7d");
  assert.equal(sessionAddress(terms, "nope"), "nope");
  assert.equal(sessionAddress(null, "t6w"), "t6w");
});

test("kitty-agents keeps a byte copy of attach.js", () => {
  assert.equal(readFileSync(`${MODS}/kitty-agents/attach.js`, "utf8"), readFileSync(`${MODS}/kitty-session/attach.js`, "utf8"));
});

test("createAttachResolver: asks `hc get` once per 30 s, falls back to the address", async () => {
  const { createAttachResolver } = await import(`${MODS}/kitty-session/attach.js`);
  let calls = 0, now = 1000;
  const exec = async (_cmd, args) => {
    calls++;
    if (args.at(-1) === "boom") throw new Error("no hc");
    return { code: 0, stdout: JSON.stringify({ address: args.at(-1), argv: ["/bin/zsh"], foreground: { argv: ["hc", "attach", "za06"] } }) };
  };
  const resolve = createAttachResolver(exec, () => [{ address: "t6v", name: "za06" }], () => now);
  assert.equal(await resolve("t6w"), "t6v");
  assert.equal(await resolve("t6w"), "t6v");
  assert.equal(calls, 1);
  now += 30001;
  assert.equal(await resolve("t6w"), "t6v");
  assert.equal(calls, 2);
  assert.equal(await resolve("boom"), "boom");
  assert.equal(await resolve("a/t1"), "a/t1"); // another machine: not asked
  assert.equal(calls, 3);
});
