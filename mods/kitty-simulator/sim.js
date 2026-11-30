// Pure logic for the iOS Simulator panel. No imports, no host APIs.

const versionKey = (rt) => rt.replace(/^iOS /, "").split(".").map(Number);

function cmpVersionDesc(a, b) {
  const x = versionKey(a), y = versionKey(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (y[i] || 0) - (x[i] || 0);
    if (d) return d;
  }
  return 0;
}

// `xcrun simctl list devices -j` output -> iOS devices, booted first.
export function parseDevices(json) {
  let data;
  try { data = JSON.parse(json); } catch { return []; }
  const out = [];
  for (const [key, list] of Object.entries((data && data.devices) || {})) {
    const m = /SimRuntime\.iOS-(\d+(?:-\d+)*)$/.exec(key);
    if (!m || !Array.isArray(list)) continue;
    const runtime = "iOS " + m[1].replace(/-/g, ".");
    for (const d of list) {
      if (!d || d.isAvailable === false) continue;
      out.push({ udid: d.udid, name: d.name, runtime, booted: d.state === "Booted" });
    }
  }
  return out.sort((a, b) =>
    (b.booted - a.booted) || cmpVersionDesc(a.runtime, b.runtime) || a.name.localeCompare(b.name));
}

// Runs flutter_tools never hooks SIGUSR1/2 for (no hot reload; VS Code's debug adapter uses --machine).
const NOT_RELOADABLE = new Set(["--machine", "--profile", "--release", "--no-hot"]);

// `ps -axo pid=,command=` text -> running `flutter run` sessions.
export function parseSessions(psText) {
  const out = [];
  for (const line of String(psText).split("\n")) {
    const t = line.trim().split(/\s+/);
    const pid = Number(t[0]);
    const i = t.findIndex((x) => x.endsWith("flutter_tools.snapshot"));
    if (!pid || i < 0 || t[i + 1] !== "run") continue;
    let device = null, flavor = null, pidFile = null, reloadable = true;
    for (let j = i + 2; j < t.length; j++) {
      const a = t[j];
      if (a === "-d" || a === "--device-id") device = t[++j] ?? null;
      else if (a.startsWith("--device-id=")) device = a.slice(12);
      else if (a.startsWith("-d") && !a.startsWith("--")) device = a.slice(2);
      else if (a === "--flavor") flavor = t[++j] ?? null;
      else if (a.startsWith("--flavor=")) flavor = a.slice(9);
      else if (a === "--pid-file") pidFile = t[++j] ?? null;
      else if (a.startsWith("--pid-file=")) pidFile = a.slice(11) || null;
      else if (NOT_RELOADABLE.has(a)) reloadable = false;
    }
    out.push({ pid, device, flavor, pidFile, reloadable });
  }
  return out;
}

// The session's --pid-file as an absolute path (a relative one is under the run's folder); null if unknown.
export function pidFilePath(session, cwd) {
  const p = session?.pidFile;
  if (!p) return null;
  if (p.startsWith("/")) return p;
  return cwd ? `${String(cwd).replace(/\/+$/, "")}/${p}` : null;
}

// Why Hot reload / Hot restart may not signal this session yet; null when they may.
// flutter_tools writes --pid-file only once its SIGUSR1/2 handlers are hooked, and until then
// those signals end the process. `pidText`: the file's content, null when it is not there.
export function reloadBlock(session, pidText) {
  if (!session.reloadable) return "No hot reload (profile/release/machine)";
  if (!session.pidFile) return "Started without --pid-file";
  if (pidText == null || String(pidText).trim() !== String(session.pid)) return "Starting…";
  return null;
}

// Why a command could not run, in one line: a missing program, else the error's own first line.
export function execError(cmd, message) {
  const line = String(message ?? "").trim().split("\n")[0].trim();
  if (/ENOENT|not found/i.test(line)) return cmd === "xcrun" ? "Xcode command line tools not found (xcrun)." : `${cmd} not found.`;
  return line || `${cmd} failed.`;
}

export function matchSession(session, device) {
  const d = session.device;
  if (!d) return false;
  return d === device.udid || d.toLowerCase() === String(device.name).toLowerCase();
}

export function pickSelected(devices, remembered) {
  if (remembered && devices.some((d) => d.udid === remembered)) return remembered;
  const b = devices.find((d) => d.booted);
  return b ? b.udid : null;
}

// Device ids that are clearly not an iOS simulator: Android emulators, desktop and web.
const NOT_IOS = /^(emulator-\d+|macos|linux|windows|chrome|edge|web-server)$/i;

export function runState({ device, sessions, devices, folder }) {
  const covered = device ? sessions.some((s) => matchSession(s, device)) : false;
  const unmatched = sessions.some((s) => !devices.some((d) => matchSession(s, d)) && !NOT_IOS.test(s.device ?? ""));
  return {
    show: !!device && !covered,
    enabled: !!folder,
    warn: unmatched ? "A flutter run with no matching simulator may already target this one." : null,
    hint: folder ? null : "No Flutter project found: focus a terminal in one, or choose a folder in the menu.",
  };
}

// cwd and each parent, nearest first, excluding "/".
export function pubspecCandidates(cwd) {
  const out = [];
  let p = String(cwd).replace(/\/+$/, "");
  while (p) {
    out.push(p);
    p = p.slice(0, p.lastIndexOf("/"));
  }
  return out;
}

const q = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";

// The config's args without a device (the panel picks it).
function withoutDevice(args) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const a = String(args[i]);
    if (a === "-d" || a === "--device-id") i++;
    else if (a.startsWith("--device-id=") || (a.startsWith("-d") && !a.startsWith("--"))) continue;
    else out.push(a);
  }
  return out;
}

// -t for the config's program, relative to the project so a worktree runs its own copy;
// null for the default lib/main.dart.
function target(program, cwd, folder) {
  if (!program) return null;
  let p = String(program);
  for (const base of [folder, cwd]) {
    const b = base ? String(base).replace(/\/+$/, "") : "";
    if (b && p.startsWith(b + "/")) { p = p.slice(b.length + 1); break; }
  }
  return p === "lib/main.dart" ? null : p;
}

// `fvm flutter run` for a run configuration in a login shell; the tab stays open after it ends.
export function runArgv(config, udid, pidFile, folder) {
  const t = target(config?.program, config?.cwd, folder);
  const words = ["fvm flutter run", ...withoutDevice(config?.args ?? []).map(q),
    ...(t ? ["-t", q(t)] : []), "-d", q(udid), "--pid-file", q(pidFile)];
  return ["/bin/zsh", "-lic", `${words.join(" ")}; exec /bin/zsh -il`];
}

// --- run configurations ---------------------------------------------------------

// Copies `s`, letting `step(s, i)` handle what lies outside strings: it returns [text to keep, next index].
function outsideStrings(s, step) {
  let out = "", i = 0;
  while (i < s.length) {
    if (s[i] === '"') {
      let j = i + 1;
      while (j < s.length && s[j] !== '"') j += s[j] === "\\" ? 2 : 1;
      out += s.slice(i, j + 1);
      i = j + 1;
    } else {
      const [keep, next] = step(s, i);
      out += keep;
      i = next;
    }
  }
  return out;
}

// JSONC -> JSON: drops // and /* */ comments, then trailing commas, leaving strings alone.
function stripJsonc(text) {
  const bare = outsideStrings(String(text), (s, i) => {
    if (s[i] === "/" && s[i + 1] === "/") { const end = s.indexOf("\n", i); return ["", end < 0 ? s.length : end]; }
    if (s[i] === "/" && s[i + 1] === "*") { const end = s.indexOf("*/", i + 2); return [" ", end < 0 ? s.length : end + 2]; }
    return [s[i], i + 1];
  });
  return outsideStrings(bare, (s, i) => {
    if (s[i] !== ",") return [s[i], i + 1];
    let j = i + 1;
    while (j < s.length && /\s/.test(s[j])) j++;
    return [s[j] === "}" || s[j] === "]" ? "" : ",", i + 1];
  });
}

// A .vscode/launch.json -> its Dart launch configurations, `${workspaceFolder}` filled in.
export function parseLaunch(text, workspaceFolder) {
  let data;
  try { data = JSON.parse(stripJsonc(text)); } catch { return []; }
  const list = Array.isArray(data?.configurations) ? data.configurations : [];
  const fill = (v) => typeof v === "string" ? v.split("${workspaceFolder}").join(workspaceFolder) : null;
  return list.filter((c) => c && c.type === "dart" && c.request === "launch").map((c) => ({
    name: String(c.name ?? "Dart"),
    args: Array.isArray(c.args) ? c.args.map((a) => fill(String(a))) : [],
    program: fill(c.program),
    cwd: fill(c.cwd),
  }));
}

// Xcode scheme files -> one configuration per flavor (Runner is not one); none -> plain `flutter run`.
export function schemeConfigs(fileNames) {
  const flavors = fileNames.filter((f) => f.endsWith(".xcscheme")).map((f) => f.slice(0, -9))
    .filter((n) => n && n !== "Runner").sort();
  if (!flavors.length) return [{ name: "flutter run", args: [], program: null, cwd: null }];
  return flavors.map((f) => ({ name: f, args: ["--flavor", f], program: null, cwd: null }));
}

const flavorOf = (args) => {
  const i = args.indexOf("--flavor");
  if (i >= 0) return args[i + 1] ?? null;
  const a = args.find((x) => String(x).startsWith("--flavor="));
  return a ? a.slice(9) : null;
};

// The remembered configuration, else the stg one, else the first.
export function pickConfig(configs, remembered) {
  return configs.find((c) => c.name === remembered) ?? configs.find((c) => flavorOf(c.args) === "stg") ?? configs[0] ?? null;
}

// Where Run may start when the focused folder has no pubspec.yaml, in order.
export function fallbackFolders({ configCwd, last, sessions }) {
  return [...new Set([configCwd, last, ...sessions].filter(Boolean))];
}
