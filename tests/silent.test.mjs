import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const MODS = `${homedir()}/.config/herdr-app/mods`;
const { claudeTarget, transcriptStatus, silentAgent, createSilentProbe, LAST_TURN } = await import(`${MODS}/kitty-agents/silent.js`);

const pane = { address: "t76", argv: ["/bin/zsh", "-l"], foreground: { argv: ["hc", "attach", "net-gross"] }, status: null };
const claude = { address: "t74", name: "net-gross", argv: ["claude", "Task"], foreground: { argv: ["claude", "Task"] }, status: null };

test("claudeTarget: an attach pane showing a silent Claude gives that terminal", () => {
  assert.equal(claudeTarget(pane, claude), "t74");
});

test("claudeTarget: Claude in the terminal itself", () => {
  assert.equal(claudeTarget(claude, claude), "t74");
  assert.equal(claudeTarget({ ...claude, foreground: { argv: ["/Users/x/.local/bin/claude"] } }, null), "t74");
});

test("claudeTarget: one that reports a status, or isn't Claude, gives null", () => {
  assert.equal(claudeTarget(pane, { ...claude, status: { app: "claude-code", state: "working" } }), null);
  assert.equal(claudeTarget({ address: "t9", foreground: { argv: ["zsh"] }, status: null }, null), null);
  assert.equal(claudeTarget({ ...pane, status: { state: "working" } }, claude), null);
  assert.equal(claudeTarget(pane, { ...claude, foreground: { argv: ["zsh"] } }), null);
  assert.equal(claudeTarget(pane, null), null);
});

const ts = "2026-12-07T10:49:00.000Z";
const at = Date.parse(ts);
const L = (o) => JSON.stringify({ timestamp: ts, ...o });

test("transcriptStatus: ended turn is done, anything else working", () => {
  assert.deepEqual(transcriptStatus(L({ type: "assistant", message: { stop_reason: "end_turn" } })), { status: "done", since: at });
  assert.deepEqual(transcriptStatus(L({ type: "assistant", message: { stop_reason: "tool_use" } })), { status: "working", since: at });
  assert.deepEqual(transcriptStatus(L({ type: "user", message: { content: [{ type: "tool_result" }] } })), { status: "working", since: at });
  assert.deepEqual(transcriptStatus(L({ type: "user", message: { content: "next task" } })), { status: "working", since: at });
});

test("transcriptStatus: an interrupted turn is idle; nothing readable is null", () => {
  assert.equal(transcriptStatus(L({ type: "user", message: { content: [{ type: "text", text: "[Request interrupted by user]" }] } })).status, "idle");
  assert.equal(transcriptStatus(L({ type: "user", message: { content: "[Request interrupted by user for tool use]" } })).status, "idle");
  assert.equal(transcriptStatus(""), null);
  assert.equal(transcriptStatus("{oops"), null);
});

test("LAST_TURN prints the last user or assistant line", () => {
  const dir = mkdtempSync(join(tmpdir(), "silent-"));
  const f = join(dir, "s.jsonl");
  writeFileSync(f, [L({ type: "user", message: { content: "go" } }), L({ type: "assistant", message: { stop_reason: "end_turn" } }), L({ type: "system", subtype: "x" }), ""].join("\n"));
  const out = execFileSync("sh", ["-c", LAST_TURN, "last", f], { encoding: "utf8" });
  assert.equal(transcriptStatus(out).status, "done");
});

const spaces = [{ id: "sp1", name: "acme", tabs: [{ id: "tb4", index: 4, name: "4", named: false }] }];
const p = { pane: "p9", terminal: "t76", tab: "tb4", title: "◐ Net and gross", name: null, program: { key: "shell", name: "zsh" }, focused: false };

test("silentAgent: an agent record from the pane", () => {
  const a = silentAgent(p, spaces, { status: "working", since: at });
  assert.deepEqual(a, {
    address: "t76", pane: "p9", space: "sp1", space_name: "acme", tab: "tb4", tab_index: 4, tab_name: "4",
    status: "working", since: at, app: "claude-code", program: { key: "claude", name: "Claude Code", icon: null, tint: false, tile: null },
    title: "Net and gross", pane_name: null, seq: 0, pinned: false, focused: false, silent: true,
  });
});

test("silentAgent: a done turn you've looked at is idle", () => {
  assert.equal(silentAgent(p, spaces, { status: "done", since: at }, at).status, "idle");
  assert.equal(silentAgent(p, spaces, { status: "done", since: at }, at - 1).status, "done");
});

test("createSilentProbe: resolves the attach target once per ttl", async () => {
  const recs = { t76: pane, t74: claude };
  const calls = [];
  const exec = async (_sh, args) => { calls.push(args[3]); return { code: 0, stdout: JSON.stringify(recs[args[3]]) }; };
  let clock = 0;
  const probe = createSilentProbe(exec, () => [claude, { address: "t76" }], () => clock, 30000);
  assert.equal(await probe("t76"), "t74");
  assert.equal(await probe("t76"), "t74");
  assert.deepEqual(calls, ["t76", "t74"]);
  clock = 31000;
  recs.t74 = { ...claude, status: { state: "working" } };
  assert.equal(await probe("t76"), null);
  assert.equal(await probe("t1/x"), null);
});
