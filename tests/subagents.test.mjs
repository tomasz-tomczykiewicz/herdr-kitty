import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir, tmpdir } from "node:os";
import { mkdtempSync, writeFileSync, mkdirSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const { LIST_SCRIPT, parseSubagents, lastText, treeRows } = await import(`${homedir()}/.config/herdr-app/mods/kitty-agents/subagents.js`);

const NOW = 1_800_000_000;
const meta = (o) => JSON.stringify({ agentType: "general-purpose", description: "Review x", model: "opus", finished: false, ...o });
// end: "rest" when the transcript ends on the agent's finished turn (a teammate waiting for mail).
const line = (id, metaM, jsonlM, start, m, end = "") => [id, metaM, jsonlM, start, end, m].join("\t");

test("działający i świeżo skończony widoczni, stary skończony i zawieszony ukryci", () => {
  const out = [
    line("a1", NOW - 5, NOW - 2, "2027-01-15T08:00:00.000Z", meta({ description: "Działa" })),
    line("a2", NOW - 300, NOW - 300, "2027-01-15T07:50:00.000Z", meta({ description: "Skończył 5 min", finished: true })),
    line("a3", NOW - 700, NOW - 700, "2027-01-15T07:40:00.000Z", meta({ description: "Skończył 12 min", finished: true })),
    line("a4", NOW - 4000, NOW - 2000, "2027-01-15T07:00:00.000Z", meta({ description: "Zawieszony" })),
  ].join("\n");
  const got = parseSubagents(out, NOW);
  assert.deepEqual(got.map((s) => [s.id, s.running]), [["a1", true], ["a2", false]]);
  assert.equal(got[0].description, "Działa");
  assert.equal(got[0].type, "general-purpose");
  assert.equal(got[0].model, "opus");
  assert.equal(got[0].started, Date.parse("2027-01-15T08:00:00.000Z") / 1000);
  assert.equal(got[1].finishedAt, NOW - 300);
});

test("kolejność: działające, potem ostatnio aktywne", () => {
  const out = [
    line("b1", NOW - 100, NOW - 100, "", meta({ finished: true })),
    line("b2", NOW - 50, NOW - 50, "", meta({ finished: true })),
    line("b3", NOW - 9, NOW - 9, "", meta({})),
  ].join("\n");
  assert.deepEqual(parseSubagents(out, NOW).map((s) => s.id), ["b3", "b2", "b1"]);
});

test("zepsute linie i meta pomijane, pusty wynik ok", () => {
  assert.deepEqual(parseSubagents("", NOW), []);
  assert.deepEqual(parseSubagents("x\ty\n" + line("c1", NOW, NOW, "", "{zepsute"), NOW), []);
  assert.deepEqual(parseSubagents(line("c2", NOW, NOW, "", JSON.stringify({ finished: false })), NOW).map((s) => s.description), ["subagent"]);
});

test("LIST_SCRIPT na prawdziwym katalogu", () => {
  const dir = mkdtempSync(join(tmpdir(), "kitty-sub-"));
  writeFileSync(join(dir, "agent-x1.meta.json"), meta({ description: "Pierwszy" }) + "\n");
  writeFileSync(join(dir, "agent-x1.jsonl"), JSON.stringify({ type: "user", timestamp: "2027-01-15T08:00:00.000Z", message: { content: "go" } }) + "\n");
  utimesSync(join(dir, "agent-x1.meta.json"), NOW - 10, NOW - 10);
  utimesSync(join(dir, "agent-x1.jsonl"), NOW - 3, NOW - 3);
  const out = execFileSync("sh", ["-c", LIST_SCRIPT, "list", dir], { encoding: "utf8" });
  const got = parseSubagents(out, NOW);
  assert.equal(got.length, 1);
  assert.equal(got[0].id, "x1");
  assert.equal(got[0].activity, NOW - 3);
  assert.equal(got[0].started, Date.parse("2027-01-15T08:00:00.000Z") / 1000);
  assert.equal(execFileSync("sh", ["-c", LIST_SCRIPT, "list", join(dir, "brak")], { encoding: "utf8" }), "");
});

test("lastText: ostatni tekst assistant, przycięty, odporny na uciętą pierwszą linię", () => {
  const a = (t) => JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: t }] } });
  const tool = JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Bash", input: {} }] } });
  assert.equal(lastText(`ucięte"}}\n${a("pierwszy")}\n${a("Sprawdzam  plik\n main.js")}\n`), "Sprawdzam plik main.js");
  // The newest activity wins: a tool after the text means it is doing that now.
  assert.equal(lastText(`${a("Sprawdzam plik")}\n${tool}\n`), "Bash");
  assert.equal(lastText(a("x".repeat(500))).length, 241);
  assert.equal(lastText("nic\n"), null);
});

test("lastText: raport z SubagentHandback, a w trakcie ostatnie narzędzie", () => {
  const use = (name, input) => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name, input }] } });
  const think = JSON.stringify({ type: "assistant", message: { content: [{ type: "thinking", thinking: "" }] } });
  const result = JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", content: "" }] } });
  assert.equal(lastText([use("Bash", { command: "ls" }), think, use("SubagentHandback", { message: "Brak  błędów.\nOK" }), result].join("\n")), "Brak błędów. OK");
  assert.equal(lastText([use("Read", { file_path: "/a/b.js" }), result, think].join("\n")), "Read: /a/b.js");
  assert.equal(lastText([use("Bash", { command: "npm test", description: "Run tests" })].join("\n")), "Bash: Run tests");
});

test("agents_killed u rodzica: działający sprzed zdarzenia → zatrzymany", () => {
  const killedIso = new Date((NOW - 120) * 1000).toISOString();
  const out = [
    `KILLED\t${killedIso}`,
    line("k1", NOW - 900, NOW - 150, "", meta({ description: "Zabity" })),
    line("k2", NOW - 60, NOW - 5, "", meta({ description: "Po zabiciu" })),
  ].join("\n");
  const got = parseSubagents(out, NOW);
  assert.deepEqual(got.map((s) => [s.id, s.running, Boolean(s.killed)]), [["k2", true, false], ["k1", false, true]]);
  assert.equal(got[1].finishedAt, NOW - 120);
  // po 10 min od zabicia znika
  assert.deepEqual(parseSubagents(out, NOW + 700).map((s) => s.id), ["k2"]);
});

test("LIST_SCRIPT czyta ostatnie agents_killed z transkryptu rodzica", () => {
  const dir = mkdtempSync(join(tmpdir(), "kitty-sub-"));
  const parent = join(dir, "parent.jsonl");
  writeFileSync(parent, [
    JSON.stringify({ type: "system", subtype: "agents_killed", timestamp: "2027-01-15T08:00:00.000Z" }),
    JSON.stringify({ type: "system", subtype: "agents_killed", timestamp: "2027-01-15T09:00:00.000Z" }),
  ].join("\n") + "\n");
  mkdirSync(join(dir, "subagents"));
  const out = execFileSync("sh", ["-c", LIST_SCRIPT, "list", join(dir, "subagents"), parent], { encoding: "utf8" });
  assert.equal(out.trim(), "KILLED\t2027-01-15T09:00:00.000Z");
});

test("teammate po zakończonej turze (rest) to skończony, nie działający", () => {
  const tm = meta({ description: "Review+fix", taskKind: "in_process_teammate" });
  const out = [
    line("t1", NOW - 1000, NOW - 1000, "", tm, "rest"),
    line("t2", NOW - 200, NOW - 200, "", tm, "rest"),
    line("t3", NOW - 30, NOW - 30, "", tm),
  ].join("\n");
  const got = parseSubagents(out, NOW);
  assert.deepEqual(got.map((s) => [s.id, s.running]), [["t3", true], ["t2", false]]);
  assert.equal(got[1].finishedAt, NOW - 200);
});

test("LIST_SCRIPT: rest gdy transkrypt kończy się turą agenta, nie gdy przyszła nowa wiadomość", () => {
  const dir = mkdtempSync(join(tmpdir(), "kitty-sub-"));
  const user = (t) => JSON.stringify({ type: "user", timestamp: "2027-01-15T08:00:00.000Z", message: { role: "user", content: t } });
  const said = (stop) => JSON.stringify({ parentUuid: "p", message: { role: "assistant", stop_reason: stop, content: [{ type: "text", text: 'raport \"stop_reason\":\"end_turn\"' }] }, type: "assistant" });
  const blob = JSON.stringify({ type: "api-request-blob", message: { role: "assistant", content: [] } });
  const write = (id, lines) => {
    writeFileSync(join(dir, `agent-${id}.meta.json`), meta({ taskKind: "in_process_teammate" }) + "\n");
    writeFileSync(join(dir, `agent-${id}.jsonl`), lines.join("\n") + "\n");
  };
  write("r1", [user("go"), blob, said("end_turn")]);
  write("r2", [user("go"), said("end_turn"), user("jeszcze raz")]);
  write("r3", [user("go"), said("tool_use")]);
  // Stopped by TaskStop (or Esc): Claude Code writes this as the agent's last message.
  write("r4", [user("go"), said("tool_use"), user([{ type: "text", text: "[Request interrupted by user]" }])]);
  const out = execFileSync("sh", ["-c", LIST_SCRIPT, "list", dir], { encoding: "utf8" });
  const ends = Object.fromEntries(out.trim().split("\n").map((l) => l.split("\t")).map((p) => [p[0], p[4]]));
  assert.deepEqual(ends, { r1: "rest", r2: "", r3: "", r4: "stop" });
});

test("przerwany subagent (stop) to zatrzymany od ostatniego zapisu, nie działający", () => {
  const out = [
    line("s1", NOW - 600, NOW - 120, "", meta({ description: "Fix tests" }), "stop"),
    line("s2", NOW - 900, NOW - 700, "", meta({ description: "Dawno" }), "stop"),
  ].join("\n");
  const got = parseSubagents(out, NOW);
  assert.deepEqual(got.map((s) => [s.id, s.running, s.killed]), [["s1", false, true]]);
  assert.equal(got[0].finishedAt, NOW - 120);
});

test("treeRows puts each Herdr child's Claude subagents right under it, one level deeper", () => {
  const kids = [
    { t: { address: "t2k" }, lines: ["├"] },
    { t: { address: "t2m" }, lines: ["└"] },
  ];
  const subsOf = { top: [{ id: "x" }], t2k: [{ id: "a" }, { id: "b" }], t2m: [{ id: "c" }] };
  const rows = treeRows("top", kids, subsOf);
  assert.deepEqual(rows.map((r) => r.kind === "kid" ? r.s.t.address : `${r.sub.id}:${r.lead.join("")}:${r.last}`), [
    "t2k", "a:│:false", "b:│:true",
    "t2m", "c::true",
    "x::true",
  ]);
});
