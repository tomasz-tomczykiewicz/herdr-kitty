import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";
import { readFileSync } from "node:fs";

const { parseDevices, parseSessions, matchSession, pickSelected, runState, pubspecCandidates, runArgv,
  parseLaunch, schemeConfigs, pickConfig, fallbackFolders, reloadBlock, pidFilePath, execError } =
  await import(`${homedir()}/.config/herdr-app/mods/kitty-simulator/sim.js`);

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
    { pid: 101, device: "7A18-UDID", flavor: "stg", pidFile: "/p", reloadable: true },
    { pid: 104, device: "iPhone", flavor: "prod", pidFile: null, reloadable: true },
    { pid: 105, device: null, flavor: null, pidFile: null, reloadable: true },
  ]);
});

test("parseSessions: --pid-file=X form; profile, release, machine and no-hot runs are not reloadable", () => {
  const snap = "/x/bin/cache/flutter_tools.snapshot";
  const ps = [
    `  1 ${snap} run --pid-file=/tmp/a.pid -d A`,
    `  2 ${snap} run --machine -d A --pid-file /tmp/b.pid`,
    `  3 ${snap} run --profile -d A`,
    `  4 ${snap} run --release`,
    `  5 ${snap} run --no-hot --pid-file x.pid`,
    `  6 ${snap} run --debug --hot`,
  ].join("\n");
  assert.deepEqual(parseSessions(ps).map(({ pid, pidFile, reloadable }) => ({ pid, pidFile, reloadable })), [
    { pid: 1, pidFile: "/tmp/a.pid", reloadable: true },
    { pid: 2, pidFile: "/tmp/b.pid", reloadable: false },
    { pid: 3, pidFile: null, reloadable: false },
    { pid: 4, pidFile: null, reloadable: false },
    { pid: 5, pidFile: "x.pid", reloadable: false },
    { pid: 6, pidFile: null, reloadable: true },
  ]);
});

test("pidFilePath: absolute as is, relative to the run's folder, else unknown", () => {
  assert.equal(pidFilePath({ pidFile: "/c/f.pid" }, "/r"), "/c/f.pid");
  assert.equal(pidFilePath({ pidFile: "f.pid" }, "/r/"), "/r/f.pid");
  assert.equal(pidFilePath({ pidFile: "./f.pid" }, "/r"), "/r/./f.pid");
  assert.equal(pidFilePath({ pidFile: "f.pid" }, null), null);
  assert.equal(pidFilePath({ pidFile: null }, "/r"), null);
});

test("reloadBlock: ready only when the pid file holds the session's pid", () => {
  const s = { pid: 42, device: "A", flavor: null, pidFile: "/p", reloadable: true };
  assert.equal(reloadBlock(s, "42"), null);
  assert.equal(reloadBlock(s, "42\n"), null);
  assert.equal(reloadBlock(s, null), "Starting…");
  assert.equal(reloadBlock(s, ""), "Starting…");
  assert.equal(reloadBlock(s, "41"), "Starting…"); // a stale file from an earlier run
  assert.equal(reloadBlock(s, "421"), "Starting…");
  assert.equal(reloadBlock({ ...s, pidFile: null }, null), "Started without --pid-file");
  assert.equal(reloadBlock({ ...s, reloadable: false }, "42"), "No hot reload (profile/release/machine)");
  assert.equal(reloadBlock({ ...s, reloadable: false, pidFile: null }, null), "No hot reload (profile/release/machine)");
});

test("runState: only sessions that may target an iOS simulator warn", () => {
  const d = { udid: "A", name: "iPhone 17", booted: true };
  const warn = (device) => runState({ device: d, sessions: [{ pid: 1, device, flavor: null }], devices: [d], folder: "/r" }).warn;
  assert.equal(warn("emulator-5554"), null);
  assert.equal(warn("macos"), null);
  assert.equal(warn("chrome"), null);
  assert.match(warn(null), /may already/);
  assert.match(warn("all"), /may already/);
  assert.match(warn("00008110-UNKNOWN"), /may already/);
});

test("execError: a missing program, else the error's first line", () => {
  assert.equal(execError("xcrun", "spawn xcrun ENOENT"), "Xcode command line tools not found (xcrun).");
  assert.equal(execError("xcrun", "xcrun: command not found"), "Xcode command line tools not found (xcrun).");
  assert.equal(execError("kill", "kill: not found"), "kill not found.");
  assert.equal(execError("xcrun", "simctl timed out\nafter 15 s"), "simctl timed out");
  assert.equal(execError("xcrun", ""), "xcrun failed.");
  assert.equal(execError("xcrun", undefined), "xcrun failed.");
});

test("parseSessions: -dX and --device-id X forms", () => {
  const snap = "/x/bin/cache/flutter_tools.snapshot";
  const ps = [`  1 ${snap} run -dABC`, `  2 ${snap} run --device-id XYZ --flavor dev`].join("\n");
  assert.deepEqual(parseSessions(ps), [
    { pid: 1, device: "ABC", flavor: null, pidFile: null, reloadable: true },
    { pid: 2, device: "XYZ", flavor: "dev", pidFile: null, reloadable: true },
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
  assert.equal(none.enabled, false); assert.equal(none.hint, "No Flutter project found: focus a terminal in one, or choose a folder in the menu.");
  assert.equal(runState({ device: null, sessions: [], devices: [], folder: "/r" }).show, false);
});

test("pubspecCandidates: nearest first, stops before /", () => {
  assert.deepEqual(pubspecCandidates("/a/b/c"), ["/a/b/c", "/a/b", "/a"]);
  assert.deepEqual(pubspecCandidates("/a/b/"), ["/a/b", "/a"]);
});

test("runArgv: config args, device from the panel, login shell, quoted, tab stays open", () => {
  const stg = { name: "Flutter STG", args: ["--flavor", "stg"], program: "/w/app/lib/main.dart", cwd: "/w/app" };
  assert.deepEqual(runArgv(stg, "A-1", "/h/.cache/x.pid", "/w/app/.worktrees/x"), ["/bin/zsh", "-lic",
    "fvm flutter run '--flavor' 'stg' -d 'A-1' --pid-file '/h/.cache/x.pid'; exec /bin/zsh -il"]);
  assert.match(runArgv({ args: ["--flavor", "it's"] }, "A", "/p", "/r")[2], /'it'\\''s'/);
  assert.equal(runArgv({ name: "flutter run", args: [], program: null, cwd: null }, "A", "/p", "/r")[2],
    "fvm flutter run -d 'A' --pid-file '/p'; exec /bin/zsh -il");
});

test("runArgv: drops -d / --device-id from the config's args", () => {
  const c = { args: ["-d", "x", "--device-id=y", "-dz", "--device-id", "w", "--dart-define=A=1", "--flavor", "stg"] };
  assert.equal(runArgv(c, "U", "/p", "/r")[2],
    "fvm flutter run '--dart-define=A=1' '--flavor' 'stg' -d 'U' --pid-file '/p'; exec /bin/zsh -il");
});

test("runArgv: -t only for a program other than lib/main.dart, relative to the project", () => {
  const cmd = (program, folder = "/w/app") => runArgv({ args: [], program, cwd: "/w/app" }, "U", "/p", folder)[2];
  assert.match(cmd("/w/app/lib/main_dev.dart"), /run -t 'lib\/main_dev\.dart' -d/);
  // A worktree runs its own copy of the config's program.
  assert.match(cmd("/w/app/lib/main_dev.dart", "/w/app/.worktrees/x"), /run -t 'lib\/main_dev\.dart' -d/);
  assert.match(cmd("/w/app/.worktrees/x/lib/main_dev.dart", "/w/app/.worktrees/x"), /run -t 'lib\/main_dev\.dart' -d/);
  assert.match(cmd("lib/other.dart"), /run -t 'lib\/other\.dart' -d/);
  assert.match(cmd("/elsewhere/main.dart"), /run -t '\/elsewhere\/main\.dart' -d/);
  assert.doesNotMatch(cmd("/w/app/lib/main.dart"), / -t /);
  assert.doesNotMatch(cmd("lib/main.dart"), / -t /);
});

test("parseLaunch: Dart launch configs, ${workspaceFolder} substituted, JSONC tolerated", () => {
  const text = `{
    // VS Code writes comments and trailing commas
    "version": "0.2.0",
    "configurations": [
      { "name": "C#: Api", "type": "dotnet", "request": "launch", "projectPath": "\${workspaceFolder}/api/Api.csproj" },
      /* the app */
      {
        "name": "Flutter STG",
        "request": "launch",
        "type": "dart",
        "program": "\${workspaceFolder}/app/lib/main.dart",
        "cwd": "\${workspaceFolder}/app",
        "args": ["--flavor", "stg", "--dart-define=URL=https://x.io//a",],
      },
      { "name": "Attach", "type": "dart", "request": "attach" },
      { "name": "Plain", "type": "dart", "request": "launch" },
    ],
  }`;
  assert.deepEqual(parseLaunch(text, "/w"), [
    { name: "Flutter STG", args: ["--flavor", "stg", "--dart-define=URL=https://x.io//a"], program: "/w/app/lib/main.dart", cwd: "/w/app" },
    { name: "Plain", args: [], program: null, cwd: null },
  ]);
  const commented = '{"configurations": [{"name": "S", "type": "dart", "request": "launch", "args": ["--flavor", "stg"]}, // {"name": "old"}\n]}';
  assert.deepEqual(parseLaunch(commented, "/w"), [{ name: "S", args: ["--flavor", "stg"], program: null, cwd: null }]);
  assert.deepEqual(parseLaunch('{"configurations": [{"name": "S", "type": "dart", "request": "launch"}, /* x */ ], }', "/w"),
    [{ name: "S", args: [], program: null, cwd: null }]);
  assert.deepEqual(parseLaunch("{ nope", "/w"), []);
  assert.deepEqual(parseLaunch('{"version": "0.2.0"}', "/w"), []);
  assert.deepEqual(parseLaunch('{"configurations": [{"name": "s", "type": "dart", "request": "launch", "args": "x"}]}', "/w"),
    [{ name: "s", args: [], program: null, cwd: null }]);
});

test("schemeConfigs: one per Xcode scheme but Runner, else plain flutter run", () => {
  assert.deepEqual(schemeConfigs(["stg.xcscheme", "Runner.xcscheme", "local.xcscheme", "notes.txt"]), [
    { name: "local", args: ["--flavor", "local"], program: null, cwd: null },
    { name: "stg", args: ["--flavor", "stg"], program: null, cwd: null },
  ]);
  const plain = [{ name: "flutter run", args: [], program: null, cwd: null }];
  assert.deepEqual(schemeConfigs(["Runner.xcscheme"]), plain);
  assert.deepEqual(schemeConfigs([]), plain);
});

test("pickConfig: remembered name, else --flavor stg, else first", () => {
  const c = (name, args) => ({ name, args, program: null, cwd: null });
  const list = [c("Flutter PROD", ["--flavor", "prod"]), c("Flutter STG", ["--flavor", "stg"]), c("Flutter LOCAL", ["--flavor=local"])];
  assert.equal(pickConfig(list, "Flutter LOCAL").name, "Flutter LOCAL");
  assert.equal(pickConfig(list, "gone").name, "Flutter STG");
  assert.equal(pickConfig(list, null).name, "Flutter STG");
  assert.equal(pickConfig([c("A", []), c("B", ["--flavor=stg"])], null).name, "B");
  assert.equal(pickConfig([c("A", []), c("B", ["--flavor", "prod"])], null).name, "A");
  assert.equal(pickConfig([], "A"), null);
});

test("fallbackFolders: config cwd, last Run, running sessions; no blanks or repeats", () => {
  assert.deepEqual(fallbackFolders({ configCwd: "/w/app", last: "/w/b", sessions: ["/w/c", null, "/w/app"] }), ["/w/app", "/w/b", "/w/c"]);
  assert.deepEqual(fallbackFolders({ configCwd: null, last: null, sessions: [] }), []);
});

test("wiring: top-bar button and layout entry for the Apple Simulator panel", () => {
  const app = `${homedir()}/.config/herdr-app`;
  const bar = readFileSync(`${app}/mods/kitty-bar/main.js`, "utf8");
  assert.ok(bar.includes('panelButton("simulator", "Apple Simulator"'), "kitty-bar has no Apple Simulator button");
  const mod = JSON.parse(readFileSync(`${app}/mods/kitty-simulator/mod.json`, "utf8"));
  assert.equal(mod.title, "Apple Simulator");
  const enabled = /const enabled = \[([^\n]*)\];/.exec(bar);
  assert.ok(enabled && enabled[1].includes('"simulator"'), "kitty-bar `enabled` lacks \"simulator\"");
  const find = (n, id) => n?.id === id ? n : (n?.children ?? []).map((c) => find(c, id)).find(Boolean) ?? null;
  const layout = JSON.parse(readFileSync(`${app}/layouts/kitty.json`, "utf8"));
  const body = find(layout, "panel-body");
  assert.ok(body, "layout has no panel-body");
  const child = body.children.find((c) => c.id === "simulator");
  assert.equal(child?.content?.mod, "kitty-simulator");
  assert.equal(find(layout, "tabs")?.content?.mod, "kitty-bar", "the top bar block should hold kitty-bar");
});
