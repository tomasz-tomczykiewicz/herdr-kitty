# Simulator panel (kitty-simulator) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Simulator" right-panel screen in Herdr.app with iOS Simulator management, hot reload / hot restart of any running `flutter run`, Run, and the app's `flutter:` logs.

**Architecture:** New mod `kitty-simulator` (gpui-kit JS in QuickJS), a block in the `panel-body` stack of `layouts/kitty.json`, opened by a "Simulator" button in kitty-tabs' top bar. Pure logic lives in `sim.js` (devices, sessions, Run) and `logs.js` (log parsing and buffer), tested with `node --test`; `main.js` only polls with `exec`, renders and sends signals.

**Tech Stack:** Herdr mod API (`herdr`, `gpui-kit`, `gpui-base`), `xcrun simctl`, `ps`, `lsof`, `kill`, `fvm flutter run`, Node test runner.

**Spec:** `docs/superpowers/specs/2026-11-30-kitty-simulator-design.md`

## Global Constraints

- All UI text in English.
- No work while the screen is hidden: every poll starts with `shown()` (panel visible and `panel-body` active child is `"simulator"`).
- A mod cannot import files outside its own folder.
- `exec(cmd, args, {cwd, timeout})`, timeout ≤ 600000; no streaming.
- `setShared` / state changes that re-render only from handlers, `cx.spawn` or `cx.timer` callbacks.
- Never signal or kill a process except on the user's button press.
- Refresh simulators and sessions every 5 s while shown; logs every 2 s while shown.
- Keep the last 2,000 log lines; a log poll never reaches back more than 2 minutes.
- Live mods: `~/.config/herdr-app/mods/kitty-simulator/`; repo copy via `~/herdr/sync.sh`. Tests in `~/herdr/tests/`, run with `sh -c 'node --test ~/herdr/tests/*.test.mjs'`.
- Commits in `~/herdr` use `-c user.email=129832903+tomasz-tomczykiewicz@users.noreply.github.com`. No push without the user's say-so.

## Review Focus

- `flutter daemon` (VS Code's) and other flutter_tools commands also run `flutter_tools.snapshot`: only the `run` command is a session (pinned in Task 1).
- `log show` prints a header (`Timestamp  Ty Process[PID:TID]`) and `getpwuid_r…` noise, and multi-line messages continue on lines without a timestamp: headers are dropped, continuations join the previous entry (Task 2).
- Two polls overlap at the `--start` second: lines already in the buffer must not repeat (Task 2).
- `fvm` not on Herdr's PATH when Herdr was opened from Finder: Run goes through a login shell so the user's PATH applies (Task 1, `runArgv`).
- No simulator booted / `xcrun` missing / no `pubspec.yaml` above the focused folder: the panel shows a one-line hint instead of failing (Task 3, checked by hand in Task 4).

---

### Task 1: Devices, sessions and Run logic (`sim.js`)

**Files:**
- Create: `~/.config/herdr-app/mods/kitty-simulator/sim.js`
- Test: `~/herdr/tests/sim.test.mjs` (import via `${homedir()}/.config/herdr-app/mods/kitty-simulator/sim.js`, like `prs.test.mjs`)

**Interfaces:**
- Produces:
  - `parseDevices(json: string) → Device[]`, `Device = {udid, name, runtime, booted}`; `runtime` from the key (`com.apple.CoreSimulator.SimRuntime.iOS-27-1` → `"iOS 27.1"`); only iOS runtimes; booted first, then by runtime descending, then name. Bad JSON → `[]`.
  - `parseSessions(psText: string) → Session[]`, `Session = {pid: number, device: string|null, flavor: string|null}`; a line is a session only when it contains `flutter_tools.snapshot` and the first argument after it is `run`. `-d X`, `-dX`, `--device-id X`, `--device-id=X`; `--flavor X`, `--flavor=X`.
  - `matchSession(session, device) → boolean`: `session.device` equals `device.udid` or `device.name` (case-insensitive name).
  - `pickSelected(devices, remembered: string|null) → string|null`: remembered udid if present, else first booted, else null.
  - `runState({device, sessions, devices, folder}) → {show: boolean, enabled: boolean, warn: string|null, hint: string|null}`.
  - `pubspecCandidates(cwd: string) → string[]`: `cwd` and each parent up to (excluding) `/`, nearest first.
  - `runArgv(flavor, udid, pidFile) → string[]`: `["/bin/zsh", "-lic", "<cmd>; exec /bin/zsh -il"]`, `<cmd>` = `fvm flutter run --flavor <flavor> -d <udid> --pid-file <pidFile>`, each value single-quoted (`'` → `'\''`).

- [ ] **Step 1: Write the failing tests** in `sim.test.mjs`:

```js
test("parseDevices: iOS only, booted first, runtime label", () => {
  const json = JSON.stringify({ devices: {
    "com.apple.CoreSimulator.SimRuntime.iOS-27-1": [{ udid: "B", name: "iPhone Duo", state: "Shutdown", isAvailable: true }],
    "com.apple.CoreSimulator.SimRuntime.iOS-27-0": [{ udid: "A", name: "iPhone 17", state: "Booted", isAvailable: true }],
    "com.apple.CoreSimulator.SimRuntime.watchOS-12-0": [{ udid: "W", name: "Watch", state: "Booted", isAvailable: true }],
  } });
  assert.deepEqual(parseDevices(json), [
    { udid: "A", name: "iPhone 17", runtime: "iOS 27.0", booted: true },
    { udid: "B", name: "iPhone Duo", runtime: "iOS 27.1", booted: false },
  ]);
  assert.deepEqual(parseDevices("nope"), []);
});

test("parseSessions: only `run`, reads device and flavor", () => {
  const snap = "/x/dart-sdk/bin/dartvm --packages=/x/.dart_tool/package_config.json /x/bin/cache/flutter_tools.snapshot";
  const ps = [
    `  101 ${snap} run --flavor stg -d 7A18-UDID --pid-file /p`,
    `  102 ${snap} daemon`,
    `  103 /Users/u/fvm/bin/fvm flutter run --flavor stg -d 7A18-UDID`,
    `  104 ${snap} run --flavor=prod --device-id=iPhone 17`,
    `  105 ${snap} run`,
  ].join("\n");
  assert.deepEqual(parseSessions(ps), [
    { pid: 101, device: "7A18-UDID", flavor: "stg" },
    { pid: 104, device: "iPhone", flavor: "prod" },
    { pid: 105, device: null, flavor: null },
  ]);
});

test("matchSession: by udid or name", () => {
  const d = { udid: "A", name: "iPhone 17", runtime: "iOS 27.0", booted: true };
  assert.equal(matchSession({ pid: 1, device: "A", flavor: null }, d), true);
  assert.equal(matchSession({ pid: 1, device: "iphone 17", flavor: null }, d), true);
  assert.equal(matchSession({ pid: 1, device: null, flavor: null }, d), false);
});

test("pickSelected: remembered, else first booted, else null", () => {
  const ds = [{ udid: "A", booted: true }, { udid: "B", booted: false }];
  assert.equal(pickSelected(ds, "B"), "B");
  assert.equal(pickSelected(ds, "gone"), "A");
  assert.equal(pickSelected([{ udid: "B", booted: false }], null), null);
});

test("runState", () => {
  const d = { udid: "A", name: "iPhone 17", booted: true };
  const s = (device) => ({ pid: 1, device, flavor: null });
  assert.deepEqual(runState({ device: d, sessions: [], devices: [d], folder: "/r" }), { show: true, enabled: true, warn: null, hint: null });
  assert.equal(runState({ device: d, sessions: [s("A")], devices: [d], folder: "/r" }).show, false);
  assert.match(runState({ device: d, sessions: [s(null)], devices: [d], folder: "/r" }).warn, /may already/);
  const none = runState({ device: d, sessions: [], devices: [d], folder: null });
  assert.equal(none.enabled, false); assert.match(none.hint, /pubspec\.yaml/);
  assert.equal(runState({ device: null, sessions: [], devices: [], folder: "/r" }).show, false);
});

test("pubspecCandidates: nearest first, stops before /", () => {
  assert.deepEqual(pubspecCandidates("/a/b/c"), ["/a/b/c", "/a/b", "/a"]);
  assert.deepEqual(pubspecCandidates("/a/b/"), ["/a/b", "/a"]);
});

test("runArgv: login shell, quoted, tab stays open", () => {
  assert.deepEqual(runArgv("stg", "A-1", "/h/.cache/x.pid"), ["/bin/zsh", "-lic",
    "fvm flutter run --flavor 'stg' -d 'A-1' --pid-file '/h/.cache/x.pid'; exec /bin/zsh -il"]);
  assert.match(runArgv("it's", "A", "/p")[2], /'it'\\''s'/);
});
```

A session whose `-d` is unmatched (no `-d`, `all`, a phone) is "unmatched": `runState.warn` is `"A flutter run with no matching simulator may already target this one."` when any session matches no device in `devices`. `hint` when `folder` is null: `"No pubspec.yaml at or above the focused folder."`. `show` is false when `device` is null or a session matches it.

- [ ] **Step 2: Run** `sh -c 'node --test ~/herdr/tests/sim.test.mjs'` — expected FAIL (module not found).
- [ ] **Step 3: Implement** the functions above in `sim.js` (ES module, no imports).
- [ ] **Step 4: Run** `sh -c 'node --test ~/herdr/tests/*.test.mjs'` — expected all pass (108 + new).
- [ ] **Step 5: Commit** — after `~/herdr/sync.sh` gains `kitty-simulator` (add it to the `for m in …` lists in `sync.sh` and `install.sh` now), run `./sync.sh`, then `git add sync.sh install.sh mods/kitty-simulator tests/sim.test.mjs && git commit -m "Simulator panel: devices, sessions and Run logic"`.

### Task 2: Log parsing and buffer (`logs.js`)

**Files:**
- Create: `~/.config/herdr-app/mods/kitty-simulator/logs.js`
- Test: `~/herdr/tests/simlogs.test.mjs`

**Interfaces:**
- Produces:
  - `parseLog(text: string) → Entry[]`, `Entry = {ts: string, time: string, proc: string, text: string}`. A line starting with `YYYY-MM-DD HH:MM:SS.mmm` is an entry: `ts` = that 23-char stamp, `time` = `HH:MM:SS`, `proc` = text between the type column and `[pid:tid]`, `text` = message with the leading `flutter: ` removed. Any other line joins the previous entry's text with `\n`; with no previous entry it is dropped (header, `getpwuid_r…`).
  - `createBuffer(cap = 2000) → Buffer` with `append(entries: Entry[])`, `clear()`, `entries() → Entry[]`, `lastTs() → string|null`, `processes() → string[]` (distinct, first-seen order), `view({query, proc}) → Entry[]` (case-insensitive substring on `text`; `proc` null = all).
  - `append` drops entries whose `ts` < `lastTs()`, and entries with `ts` equal to `lastTs()` whose `proc + text` is already among the entries at that `ts` (the `--start` overlap); then caps to the last `cap`.
  - `startArg(lastTs: string|null, nowMs: number) → string`: local time `YYYY-MM-DD HH:MM:SS`, the later of `lastTs` (seconds part) and `nowMs - 120000`.

- [ ] **Step 1: Write the failing tests**:

```js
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
```

`clear()` empties the entries but keeps `lastTs()` as a floor, so cleared lines don't come back on the next poll. A fresh `createBuffer()` (simulator switch) has `lastTs() === null`.

- [ ] **Step 2: Run** `sh -c 'node --test ~/herdr/tests/simlogs.test.mjs'` — expected FAIL.
- [ ] **Step 3: Implement** `logs.js` (ES module, no imports).
- [ ] **Step 4: Run** all tests — expected pass.
- [ ] **Step 5: Commit** (`./sync.sh`, then `git add mods/kitty-simulator tests/simlogs.test.mjs && git commit -m "Simulator panel: log parsing and buffer"`).

### Task 3: The panel (`main.js`, layout, top-bar button)

**Files:**
- Create: `~/.config/herdr-app/mods/kitty-simulator/main.js`, `mod.json` (`{ "place": "none", "title": "Simulator" }`)
- Create: `~/.config/herdr-app/mods/kitty-tabs/simulator.svg` (16×16 phone outline, `stroke="currentColor"`, same style as `session.svg`)
- Modify: `~/.config/herdr-app/mods/kitty-tabs/main.js:403` (`enabled` gets `"simulator"`) and `:433` (add `.child(panelButton("simulator", "Simulator", "mods/kitty-tabs/simulator.svg"))` after Session)
- Modify: `~/.config/herdr-app/layouts/kitty.json` — `panel-body` children gain `{ "id": "simulator", "type": "block", "content": { "mod": "kitty-simulator" } }`
- Test: `~/herdr/tests/sim.test.mjs` (wiring guard)

**Interfaces:**
- Consumes: everything Task 1 and Task 2 produce.
- From herdr: `exec, focused, layout, run, theme, home, checking`; `localStorage` keys `selected` (udid) and `flavor`.

- [ ] **Step 1: Write the failing wiring test** (in `sim.test.mjs`): reads `kitty-tabs/main.js` and asserts it contains `panelButton("simulator", "Simulator"` and that `enabled` includes `"simulator"`; reads `layouts/kitty.json` and asserts `panel-body` has a child `{id: "simulator", content: {mod: "kitty-simulator"}}`.
- [ ] **Step 2: Run** it — expected FAIL.
- [ ] **Step 3: Wire** the button, icon and layout entry (files above).
- [ ] **Step 4: Implement `main.js`** — `export default class Simulator extends View`:
  - `shown()` as in `kitty-session/main.js:37`, with `"simulator"`.
  - `init`: state (`devices`, `sessions`, `folders` pid→cwd, `selected`, `flavor` default `"stg"`, `buffer = createBuffer()`, `query`, `proc`, `note`, `error`); return early on `checking()`; one `cx.timer.every(1000)` that, only when `shown()`, refreshes devices + sessions when ≥5 s old and polls logs when ≥2 s old and no poll is in flight. When the screen becomes shown (or `selected` changes), poll at once; on a simulator switch, `this.buffer = createBuffer()` so the next read is the last 2 min.
  - Devices: `exec("xcrun", ["simctl", "list", "devices", "available", "--json"], {timeout: 10000})` → `parseDevices`. Sessions: `exec("ps", ["-axo", "pid,command"], {timeout: 5000})` → `parseSessions`; for new pids, `exec("lsof", ["-a", "-p", pid, "-d", "cwd", "-Fn"])`, the line starting with `n` is the folder.
  - Logs (selected device booted): `exec("xcrun", ["simctl", "spawn", udid, "log", "show", "--start", startArg(buffer.lastTs(), Date.now()), "--style", "compact", "--predicate", 'eventMessage BEGINSWITH "flutter:"'], {timeout: 15000})` → `buffer.append(parseLog(stdout))`.
  - Folder for Run: for `pubspecCandidates(focused()?.cwd)` the first with `pubspec.yaml` (one `exec("sh", ["-c", 'for d; do [ -f "$d/pubspec.yaml" ] && { echo "$d"; exit; }; done', "x", ...candidates])`), refreshed with devices.
  - Buttons: Boot → `simctl boot <udid>` then `open -a Simulator`; Shutdown → `simctl shutdown <udid>`; Open Simulator.app; per session Hot reload → `kill -USR1 <pid>` + note "Reloaded", Hot restart → `kill -USR2 <pid>` + note "Restarting…" (note clears after 2 s); Run → `run("tab.new", {name: "flutter run", folder, argv: runArgv(flavor, udid, `${home()}/.cache/kitty-herdr/flutter-${udid}.pid`)})`; Clear → `buffer.clear()`.
  - Layout top to bottom, cards like kitty-session: Simulators (rows: name, runtime, Booted pill, Boot/Shutdown; click selects, selected row highlighted), Sessions (matched to the selected simulator first, folder basename, flavor, two buttons; others under "Other devices"), Run row (flavor `Input` like `changes/main.js:94`, Run button, `warn`/`hint` line), Logs (filter `Input`, process chips when `processes().length > 1`, Clear, `v_virtual_list` of `time  text`, auto-scroll to the end unless the user scrolled up).
  - Errors: a failed `xcrun` → one-line "Xcode command line tools not found (xcrun)."; no booted selected simulator → "Boot a simulator to see its logs."
- [ ] **Step 5: Verify**: all tests pass; `herdr-app check ~/.config/herdr-app/mods/kitty-simulator` and `… /kitty-tabs` clean; `herdr-app status` → `"errors": []`; click "Simulator" in the top bar, `herdr-app shot` the window and look: simulators listed, the booted one selected, logs area present.
- [ ] **Step 6: Commit** (`./sync.sh`, `git add -A mods layouts tests && git commit -m "Simulator panel in the right sidebar"`).

### Task 4: Live check and README

**Files:**
- Modify: `~/herdr/README.md` (one line in the mods list: Simulator panel; add `herdr-app check ~/.config/herdr-app/mods/kitty-simulator` next to the kitty-session line)

- [ ] **Step 1:** With a booted simulator and a running `fvm flutter run` (start one with the panel's Run in `~/repos/work/mobile-app` if none): press Hot reload and Hot restart; confirm in the `flutter run` tab that it printed "Reloaded" / "Restarted". Confirm `flutter:` lines appear in Logs within ~2 s and that filter, process chips (if any) and Clear work.
- [ ] **Step 2:** Shutdown and Boot a simulator from the panel; confirm the list follows within 5 s. Hide the panel and confirm with `ps` over ~10 s that no `simctl … log show` runs.
- [ ] **Step 3:** Fix what Steps 1–2 found (tests first for pure-logic bugs).
- [ ] **Step 4: Commit** (`./sync.sh`, `git add -A && git commit -m "Simulator panel: README"`). Ask the user before pushing.
