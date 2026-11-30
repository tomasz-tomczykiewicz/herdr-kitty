import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";

const { parseLog, createBuffer, startArg } =
  await import(`${homedir()}/.config/herdr-app/mods/kitty-simulator/logs.js`);

const L = (t, p, m) => `2026-11-30 ${t} Df ${p}[49994:b22fa] (Flutter) flutter: ${m}`;

test("parseLog: entries, header dropped, continuation joined", () => {
  const text = ["Timestamp               Ty Process[PID:TID]", L("10:08:27.553", "MyApp STG", "hello"), "  second line", L("10:08:28.001", "Other", "x")].join("\n");
  assert.deepEqual(parseLog(text), [
    { ts: "2026-11-30 10:08:27.553", time: "10:08:27", proc: "MyApp STG", text: "hello\n  second line" },
    { ts: "2026-11-30 10:08:28.001", time: "10:08:28", proc: "Other", text: "x" },
  ]);
});

test("buffer: overlap at --start second is not repeated", () => {
  const b = createBuffer();
  b.append(parseLog([L("10:00:00.100", "A", "one"), L("10:00:01.200", "A", "two")].join("\n")));
  b.append(parseLog([L("10:00:01.200", "A", "two"), L("10:00:01.200", "A", "twin"), L("10:00:02.000", "A", "three")].join("\n")));
  assert.deepEqual(b.entries().map((e) => e.text), ["one", "two", "twin", "three"]);
  b.append(parseLog(L("09:59:59.000", "A", "old")));
  assert.equal(b.entries().length, 4);
});

test("buffer: cap, view, processes, clear", () => {
  const b = createBuffer(3);
  b.append(parseLog(["01", "02", "03", "04"].map((s, i) => L(`10:00:${s}.000`, i % 2 ? "B" : "A", `Msg ${s}`)).join("\n")));
  assert.deepEqual(b.entries().map((e) => e.text), ["Msg 02", "Msg 03", "Msg 04"]);
  assert.deepEqual(b.processes(), ["B", "A"]);
  assert.deepEqual(b.view({ query: "msg 03", proc: null }).map((e) => e.text), ["Msg 03"]);
  assert.deepEqual(b.view({ query: "", proc: "B" }).map((e) => e.text), ["Msg 02", "Msg 04"]);
  b.clear();
  assert.equal(b.entries().length, 0);
  assert.equal(b.lastTs(), "2026-11-30 10:00:04.000"); // floor kept: cleared lines don't come back
});

test("startArg: never more than 2 minutes back", () => {
  const now = new Date(2026, 10, 30, 10, 10, 0).getTime();
  assert.equal(startArg(null, now), "2026-11-30 10:08:00");
  assert.equal(startArg("2026-11-30 10:09:30.250", now), "2026-11-30 10:09:30");
  assert.equal(startArg("2026-11-30 09:00:00.000", now), "2026-11-30 10:08:00");
});

test("parseLog: trailing newlines and blank lines are not part of the text", () => {
  const text = [L("10:00:01.200", "A", "two"), "", "", L("10:00:02.000", "A", "multi"), "  a", "", "  b", ""].join("\r\n") + "\r\n";
  assert.deepEqual(parseLog(text).map((e) => e.text), ["two", "multi\n  a\n\n  b"]);
});

test("buffer: output with trailing newline does not repeat on overlapping polls", () => {
  const b = createBuffer();
  b.append(parseLog([L("10:00:00.100", "A", "one"), L("10:00:01.200", "A", "two")].join("\n") + "\n"));
  b.append(parseLog([L("10:00:01.200", "A", "two"), L("10:00:02.000", "A", "three")].join("\n") + "\n"));
  assert.deepEqual(b.entries().map((e) => e.text), ["one", "two", "three"]);
});

test("rowLines: wrapped line count for a fixed column width", async () => {
  const { rowLines } = await import(`${homedir()}/.config/herdr-app/mods/kitty-simulator/logs.js`);
  assert.equal(rowLines("", 10), 1);
  assert.equal(rowLines("abc", 10), 1);
  assert.equal(rowLines("a".repeat(10), 10), 1);
  assert.equal(rowLines("a".repeat(11), 10), 2);
  assert.equal(rowLines("ab\n\n" + "c".repeat(25), 10), 5);
  assert.equal(rowLines("abc", 0), 1); // no width known yet: one row per line
});

test("wrapLines: chunks match rowLines", async () => {
  const { wrapLines, rowLines } = await import(`${homedir()}/.config/herdr-app/mods/kitty-simulator/logs.js`);
  assert.deepEqual(wrapLines("abcdefg\n\nxy", 3), ["abc", "def", "g", "", "xy"]);
  assert.deepEqual(wrapLines("abc", 0), ["abc"]);
  for (const [s, c] of [["", 4], ["a".repeat(9), 4], ["ab\ncd\n" + "e".repeat(13), 5]]) assert.equal(wrapLines(s, c).length, rowLines(s, c));
});

test("parseLog: color codes from logger packages are dropped", () => {
  // `log show` prints ESC as the text \134^[ (seen live from the `logger` package).
  const text = [
    L("11:53:45.412", "MyApp STG", "\\134^[[38;5;196m│ #1   _RootZone.runUnaryGuarded (dart:async/zone.dart:963:10)\\134^[[0m"),
    L("11:53:45.413", "MyApp STG", "\x1b[1;31mraw escape\x1b[0m done"),
  ].join("\n");
  assert.deepEqual(parseLog(text).map((e) => e.text), [
    "│ #1   _RootZone.runUnaryGuarded (dart:async/zone.dart:963:10)",
    "raw escape done",
  ]);
});

test("buffer: identical lines in the same millisecond are all kept, and not repeated by the next poll", () => {
  // Seen live: a `logger` box prints its border lines many times within one millisecond.
  const burst = [L("10:00:01.200", "A", "└──"), L("10:00:01.200", "A", "┌──"), L("10:00:01.200", "A", "└──")];
  const b = createBuffer();
  b.append(parseLog(burst.join("\n")));
  assert.deepEqual(b.entries().map((e) => e.text), ["└──", "┌──", "└──"]);
  b.append(parseLog([...burst, L("10:00:01.200", "A", "└──"), L("10:00:02.000", "A", "next")].join("\n")));
  assert.deepEqual(b.entries().map((e) => e.text), ["└──", "┌──", "└──", "└──", "next"]);
});

test("parseLog: octal escapes from `log show` are decoded after the color strip", () => {
  // `log show --style compact` prints some bytes as \NNN: a backslash arrives as \134.
  const text = [
    L("12:00:00.000", "A", "C:\\134path \\134^[[31mred\\134^[[0m"),
    "  next\\134line",
    L("12:00:01.000", "A", "\\134101 stays \\134101; \\342\\224\\200 is one char"),
  ].join("\n");
  assert.deepEqual(parseLog(text).map((e) => e.text), [
    "C:\\path red\n  next\\line",
    "\\101 stays \\101; ─ is one char",
  ]);
});

test("rowLines / wrapLines: cols 0 means no wrapping, one row per text line", async () => {
  const { wrapLines, rowLines } = await import(`${homedir()}/.config/herdr-app/mods/kitty-simulator/logs.js`);
  const s = "─".repeat(300) + "\n\n  at frame (file.dart:1:2)";
  assert.equal(rowLines(s, 0), 3);
  assert.deepEqual(wrapLines(s, 0), ["─".repeat(300), "", "  at frame (file.dart:1:2)"]);
});

test("longestLine: the widest text line across entries", async () => {
  const { longestLine } = await import(`${homedir()}/.config/herdr-app/mods/kitty-simulator/logs.js`);
  assert.equal(longestLine([]), 0);
  assert.equal(longestLine(["ab", "abcd\nx", "abc"]), 4);
  assert.equal(longestLine(["x\n" + "y".repeat(12)]), 12);
});
