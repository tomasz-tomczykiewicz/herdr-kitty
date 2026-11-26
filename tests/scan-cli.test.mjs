import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir, tmpdir } from "node:os";
import { mkdtempSync, writeFileSync, appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const CLI = `${homedir()}/.config/herdr-app/mods/kitty-session/scan-cli.mjs`;
const { createScanner } = await import(`${homedir()}/.config/herdr-app/mods/kitty-session/prs.js`);
const run = (t, st) => JSON.parse(execFileSync("node", [CLI, t, st], { encoding: "utf8" }));
const user = (c) => JSON.stringify({ type: "user", message: { role: "user", content: c } });

test("CLI: przyrostowo, z niedokończoną linią na końcu", () => {
  const dir = mkdtempSync(join(tmpdir(), "kitty-scan-"));
  const t = join(dir, "t.jsonl"), st = join(dir, "state.json");
  const l2 = user("i PR #2");
  writeFileSync(t, user("PR #1") + "\n" + l2.slice(0, 10)); // second line still being written
  let out = run(t, st);
  assert.deepEqual(createScanner(out.state).prs("a/b").map((p) => p.number), [1]);
  assert.ok(existsSync(st));
  appendFileSync(t, l2.slice(10) + "\n");
  out = run(t, st);
  assert.deepEqual(createScanner(out.state).prs("a/b").map((p) => p.number), [2, 1]);
});

test("CLI: plik skrócony → od nowa; brak pliku → pusty wynik", () => {
  const dir = mkdtempSync(join(tmpdir(), "kitty-scan-"));
  const t = join(dir, "t.jsonl"), st = join(dir, "state.json");
  writeFileSync(t, user("PR #1") + "\n" + user("PR #2") + "\n");
  run(t, st);
  writeFileSync(t, user("PR #3") + "\n");
  assert.deepEqual(createScanner(run(t, st).state).prs("a/b").map((p) => p.number), [3]);
  assert.deepEqual(createScanner(run(join(dir, "nope.jsonl"), st).state).prs("a/b"), []);
});
