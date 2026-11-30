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

// `ps -axo pid=,command=` text -> running `flutter run` sessions.
export function parseSessions(psText) {
  const out = [];
  for (const line of String(psText).split("\n")) {
    const t = line.trim().split(/\s+/);
    const pid = Number(t[0]);
    const i = t.findIndex((x) => x.endsWith("flutter_tools.snapshot"));
    if (!pid || i < 0 || t[i + 1] !== "run") continue;
    let device = null, flavor = null;
    for (let j = i + 2; j < t.length; j++) {
      const a = t[j];
      if (a === "-d" || a === "--device-id") device = t[++j] ?? null;
      else if (a.startsWith("--device-id=")) device = a.slice(12);
      else if (a.startsWith("-d") && !a.startsWith("--")) device = a.slice(2);
      else if (a === "--flavor") flavor = t[++j] ?? null;
      else if (a.startsWith("--flavor=")) flavor = a.slice(9);
    }
    out.push({ pid, device, flavor });
  }
  return out;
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

export function runState({ device, sessions, devices, folder }) {
  const covered = device ? sessions.some((s) => matchSession(s, device)) : false;
  const unmatched = sessions.some((s) => !devices.some((d) => matchSession(s, d)));
  return {
    show: !!device && !covered,
    enabled: !!folder,
    warn: unmatched ? "A flutter run with no matching simulator may already target this one." : null,
    hint: folder ? null : "No pubspec.yaml at or above the focused folder.",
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

export function runArgv(flavor, udid, pidFile) {
  const cmd = `fvm flutter run --flavor ${q(flavor)} -d ${q(udid)} --pid-file ${q(pidFile)}`;
  return ["/bin/zsh", "-lic", `${cmd}; exec /bin/zsh -il`];
}
