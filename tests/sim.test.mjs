import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";
import { readFileSync } from "node:fs";

const { parseDevices, parseSessions, matchSession, pickSelected, runState, pubspecCandidates, runArgv } =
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
    { pid: 101, device: "7A18-UDID", flavor: "stg" },
    { pid: 104, device: "iPhone", flavor: "prod" },
    { pid: 105, device: null, flavor: null },
  ]);
});

test("parseSessions: -dX and --device-id X forms", () => {
  const snap = "/x/bin/cache/flutter_tools.snapshot";
  const ps = [`  1 ${snap} run -dABC`, `  2 ${snap} run --device-id XYZ --flavor dev`].join("\n");
  assert.deepEqual(parseSessions(ps), [
    { pid: 1, device: "ABC", flavor: null },
    { pid: 2, device: "XYZ", flavor: "dev" },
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

test("wiring: top-bar button and layout entry for the Simulator panel", () => {
  const app = `${homedir()}/.config/herdr-app`;
  const tabs = readFileSync(`${app}/mods/kitty-tabs/main.js`, "utf8");
  assert.ok(tabs.includes('panelButton("simulator", "Simulator"'), "kitty-tabs has no Simulator button");
  const enabled = /const enabled = \[([^\n]*)\];/.exec(tabs);
  assert.ok(enabled && enabled[1].includes('"simulator"'), "kitty-tabs `enabled` lacks \"simulator\"");
  const find = (n, id) => n?.id === id ? n : (n?.children ?? []).map((c) => find(c, id)).find(Boolean) ?? null;
  const layout = JSON.parse(readFileSync(`${app}/layouts/kitty.json`, "utf8"));
  const body = find(layout, "panel-body");
  assert.ok(body, "layout has no panel-body");
  const child = body.children.find((c) => c.id === "simulator");
  assert.equal(child?.content?.mod, "kitty-simulator");
});
