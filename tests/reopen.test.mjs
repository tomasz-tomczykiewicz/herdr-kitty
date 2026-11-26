import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";

const { gone, pushClosed, takeReopen, MAX_CLOSED } = await import(`${homedir()}/.config/herdr-app/mods/kitty-agents/reopen.js`);
const rec = (id, at = 1) => ({ session_id: id, cwd: "/r", space: "sp1", name: `n-${id}`, at });

test("gone: zniknięte lokalne adresy; start i zdalne pomijane", () => {
  assert.deepEqual(gone(null, ["t1"]), [], "pierwszy odczyt po starcie");
  assert.deepEqual(gone(["t1", "t2", "vps/t3"], ["t2"]), ["t1"]);
  assert.deepEqual(gone(["t1"], ["t1", "t4"]), []);
});

test("pushClosed: najnowszy na końcu, bez duplikatów sesji, limit", () => {
  let s = pushClosed([], rec("a"));
  s = pushClosed(s, rec("b"));
  s = pushClosed(s, rec("a", 5));
  assert.deepEqual(s.map((r) => r.session_id), ["b", "a"]);
  for (let i = 0; i < MAX_CLOSED + 5; i++) s = pushClosed(s, rec(`x${i}`));
  assert.equal(s.length, MAX_CLOSED);
  assert.equal(s.at(-1).session_id, `x${MAX_CLOSED + 4}`);
  assert.deepEqual(pushClosed(null, rec("z")).map((r) => r.session_id), ["z"]);
  assert.deepEqual(pushClosed([], { cwd: "/r" }), [], "bez session_id nie zapisuje");
});

test("takeReopen: ostatni zamknięty, pomija już otwarte sesje", () => {
  const s = [rec("a"), rec("b"), rec("c")];
  const r1 = takeReopen(s, new Set());
  assert.equal(r1.record.session_id, "c");
  assert.deepEqual(r1.stack.map((r) => r.session_id), ["a", "b"]);
  const r2 = takeReopen(s, new Set(["c"]));
  assert.equal(r2.record.session_id, "b");
  assert.deepEqual(r2.stack.map((r) => r.session_id), ["a"], "żywa sesja też wypada ze stosu");
  assert.equal(takeReopen([], new Set()).record, null);
});
