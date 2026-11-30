// "Apple Simulator" panel: the iOS Simulators (boot, shut down), every running `flutter run` on this
// Mac with Hot reload / Hot restart (SIGUSR1 / SIGUSR2, once flutter_tools listens: its --pid-file
// holds the run's pid), Run for the selected simulator with a run configuration (VS Code's
// launch.json, else the Xcode schemes), and the app's `flutter:` lines from that simulator's log.
//
// Works only while the screen is shown: hidden copies keep their timer but do nothing.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar, v_virtual_list, VirtualListScrollHandle } from "gpui-base";
import { exec, focused, layout, run, theme, home, checking, settings, openOverlay, closeOverlay, props, shared, setShared, pickFolder } from "herdr";
import * as fs from "fs/promises";
import { parseDevices, parseSessions, matchSession, pickSelected, runState, pubspecCandidates, runArgv,
  parseLaunch, schemeConfigs, pickConfig, fallbackFolders, reloadBlock, pidFilePath, execError } from "./sim.js";
import { parseLog, createBuffer, startArg, rowLines, wrapLines, longestLine } from "./logs.js";

const DEVICES_EVERY = 5000, LOGS_EVERY = 2000, START_GUARD = 15000;
const XCRUN = "Xcode command line tools not found (xcrun).";
const GREEN = "#3fb950", AMBER = "#d29922", RED = "#f85149", GREY = "#8b949e";
const PREDICATE = 'eventMessage BEGINSWITH "flutter:"';
const CONFIG = "kitty.simConfig"; // the chosen run configuration's name; the popup sets it
const FOLDER = "kitty.simFolder"; // a project folder picked in the popup ("Choose project folder…")

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

function shown() {
  const root = layout();
  const panel = find(root, "panel"), body = find(root, "panel-body");
  return Boolean(panel && !panel.hidden && body?.active === "simulator");
}

const base = (p) => String(p ?? "").split("/").filter(Boolean).pop() ?? "";
const firstLine = (s) => String(s ?? "").trim().split("\n")[0];
const load = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const save = (key, value) => { try { localStorage.setItem(key, value); } catch { /* per-viewer convenience */ } };
const remembered = () => shared(CONFIG) ?? load("config");

// The first of `dirs` that holds `file`.
async function firstWith(dirs, file) {
  for (const d of dirs) {
    try { if (await fs.exists(`${d}/${file}`)) return d; } catch { /* unreadable: skip */ }
  }
  return null;
}

// Dart configurations from the nearest .vscode/launch.json at or above `dir`.
async function launchConfigs(dir) {
  const ws = dir ? await firstWith(pubspecCandidates(dir), ".vscode/launch.json") : null;
  if (!ws) return [];
  try { return parseLaunch(await fs.readFile(`${ws}/.vscode/launch.json`, "utf8"), ws); } catch { return []; }
}

// The session's --pid-file content; null when it names none or the file is not there.
// `cat`, not fs: fs reads only in home, and a run may keep its pid file elsewhere (/tmp).
async function readPid(session, cwd) {
  const path = pidFilePath(session, cwd);
  if (!path) return null;
  try {
    const r = await exec("cat", [path], { timeout: 3000 });
    return r.code === 0 ? r.stdout : null;
  } catch { return null; }
}

async function schemes(project) {
  try { return await fs.readdir(`${project}/ios/Runner.xcodeproj/xcshareddata/xcschemes`); } catch { return []; }
}

// Runs a command; resolves to null on success or a one-line reason.
async function attempt(cmd, args, timeout = 60000) {
  try {
    const r = await exec(cmd, args, { timeout });
    if (r.code === 0) return null;
    const why = firstLine(r.stderr);
    return cmd === "xcrun" && /xcrun: error/.test(why) ? XCRUN : why || `${cmd} failed.`;
  } catch (e) {
    return execError(cmd, e?.message);
  }
}

// Opens the simulator window: Simulator.app, or DeviceHub.app where Xcode 27+ replaced it.
async function openSimulatorApp() {
  const why = await attempt("open", ["-a", "Simulator"], 15000);
  return why && !(await attempt("open", ["-a", "DeviceHub"], 15000)) ? null : why;
}

export default class Simulator extends View {
  init(_props, cx) {
    if (props()?.configMenu) return;
    this.devices = [];
    this.sessions = [];
    this.folders = {}; // pid → working folder of that flutter run
    this.blocks = {}; // pid → why Hot reload / Hot restart may not signal it yet (reloadBlock), null when they may
    this.starting = null; // { udid, until }: Run was pressed for that simulator; no second Run until its session shows
    this.folder = null; // where Run starts: nearest pubspec.yaml at or above the focused folder, else a fallback
    this.configs = []; // run configurations: launch.json's Dart ones, else one per Xcode scheme
    this.selected = null;
    this.buffer = createBuffer();
    this.query = "";
    this.proc = null;
    this.note = null; // { text, pid, color } for 2 s after a button
    this.error = null; // listing simulators failed
    this.logError = null;
    this.busy = {}; // udid → "Booting…" | "Shutting down…"
    this.showAll = false;
    this.loaded = false;
    this.devicesAt = 0;
    this.logsAt = 0;
    this.cols = 0; // characters per log row, from the list's width
    this.wrap = load("wrap") !== "0"; // long log lines wrap (default) or run on
    this.scroll = VirtualListScrollHandle.new();
    this.filterInput = InputState.new({ placeholder: "Filter" });
    this.filterInput.on("change", (_e, cx) => { this.query = this.filterInput.value(); this.scroll.scroll_to_bottom(); cx.notify(); });
    if (checking()) return;
    cx.timer.every(1000, (cx) => this.tick(cx));
  }

  tick(cx) {
    if (!shown()) return;
    const now = Date.now();
    if (now - this.devicesAt >= DEVICES_EVERY) this.refresh(cx);
    if (now - this.logsAt >= LOGS_EVERY) this.pollLogs(cx);
  }

  device() {
    return this.devices.find((d) => d.udid === this.selected) ?? null;
  }

  // --- data ---------------------------------------------------------------

  async refresh(cx) {
    if (this.refreshing) return;
    this.refreshing = true;
    this.devicesAt = Date.now();
    try {
      await Promise.all([this.readDevices(), this.readSessions(), this.readFolder()]);
      const st = this.starting, d = st && this.devices.find((x) => x.udid === st.udid);
      if (d && this.sessions.some((s) => matchSession(s, d))) this.starting = null;
    } finally {
      this.refreshing = false;
      this.loaded = true;
      this.select(pickSelected(this.devices, this.selected ?? load("selected")), cx);
      cx.notify();
    }
  }

  async readDevices() {
    try {
      const r = await exec("xcrun", ["simctl", "list", "devices", "available", "--json"], { timeout: 10000 });
      if (r.code !== 0) throw new Error(r.stderr);
      this.devices = parseDevices(r.stdout);
      this.error = null;
    } catch (e) {
      const why = firstLine(e?.message);
      this.error = !why || /xcrun: error|not found|No such file/i.test(why) ? XCRUN : why;
    }
  }

  async readSessions() {
    try {
      const r = await exec("ps", ["-axo", "pid,command"], { timeout: 5000 });
      if (r.code !== 0) return;
      const list = parseSessions(r.stdout);
      const live = new Set(list.map((s) => String(s.pid)));
      for (const pid of Object.keys(this.folders)) if (!live.has(pid)) delete this.folders[pid];
      await Promise.all(list.filter((s) => !(s.pid in this.folders)).map(async (s) => {
        try {
          const l = await exec("lsof", ["-a", "-p", String(s.pid), "-d", "cwd", "-Fn"], { timeout: 5000 });
          const n = l.stdout.split("\n").find((x) => x.startsWith("n"));
          this.folders[s.pid] = n ? n.slice(1) : null;
        } catch { this.folders[s.pid] = null; }
      }));
      const blocks = {};
      await Promise.all(list.map(async (s) => {
        blocks[s.pid] = reloadBlock(s, s.reloadable && s.pidFile ? await readPid(s, this.folders[s.pid]) : null);
      }));
      this.blocks = blocks;
      this.sessions = list;
    } catch { /* ps is always there; keep the last list */ }
  }

  config() {
    return pickConfig(this.configs, remembered());
  }

  // The focused terminal's Flutter project (a worktree runs in the worktree); without one, the
  // configuration's cwd, the last Run's folder or a running session's. Then its configurations.
  async readFolder() {
    const cwd = focused()?.cwd ?? null;
    let folder = cwd ? await firstWith(pubspecCandidates(cwd), "pubspec.yaml") : null;
    let configs = await launchConfigs(folder ?? cwd);
    if (!folder) {
      // A picked folder may be the project or the workspace above it (where launch.json lives).
      const chosen = shared(FOLDER) ?? null;
      if (chosen && !configs.length) configs = await launchConfigs(chosen);
      const configCwd = pickConfig(configs, remembered())?.cwd ?? null;
      folder = await firstWith([chosen, ...fallbackFolders({ configCwd, last: load("lastFolder"), sessions: Object.values(this.folders) })].filter(Boolean), "pubspec.yaml");
      if (folder && !configs.length) configs = await launchConfigs(folder);
    }
    // Remembered, so Run keeps working after focus moves to a non-Flutter terminal.
    if (folder) save("lastFolder", folder);
    if (!configs.length) configs = schemeConfigs(folder ? await schemes(folder) : []);
    this.folder = folder;
    this.configs = configs;
  }

  // Logs follow the selected simulator: a switch starts a fresh buffer (the last 2 minutes).
  select(udid, cx) {
    if (!udid || udid === this.selected) return;
    this.selected = udid;
    save("selected", udid);
    this.buffer = createBuffer();
    this.proc = null;
    this.logError = null;
    this.logsAt = 0;
    this.scroll.scroll_to_bottom();
    cx.spawn(async (cx) => this.pollLogs(cx));
  }

  async pollLogs(cx) {
    const d = this.device();
    if (this.polling || !d?.booted || !shown()) return;
    this.polling = true;
    this.logsAt = Date.now();
    const buf = this.buffer;
    const lastBefore = buf.entries()[buf.entries().length - 1];
    const errBefore = this.logError;
    try {
      const r = await exec("xcrun", ["simctl", "spawn", d.udid, "log", "show", "--start", startArg(buf.lastTs(), Date.now()),
        "--style", "compact", "--predicate", PREDICATE], { timeout: 15000 });
      if (buf !== this.buffer) return;
      if (r.code !== 0) { this.logError = firstLine(r.stderr) || "Reading the simulator's log failed."; return; }
      this.logError = null;
      const follow = this.atEnd();
      buf.append(parseLog(r.stdout));
      if (follow && buf.entries()[buf.entries().length - 1] !== lastBefore) this.scroll.scroll_to_bottom();
    } catch (e) {
      if (buf === this.buffer) this.logError = execError("xcrun", e?.message);
    } finally {
      this.polling = false;
      if (buf === this.buffer && (buf.entries()[buf.entries().length - 1] !== lastBefore || this.logError !== errBefore)) cx.notify();
    }
  }

  // Auto-scroll only while the list is at its end (the user did not scroll up).
  atEnd() {
    try {
      const s = this.scroll;
      return s.offset().y + s.viewport_size().height >= s.content_size().height - 4;
    } catch { return true; }
  }

  // --- actions --------------------------------------------------------------

  setWrap(on, cx) {
    const follow = this.atEnd();
    this.wrap = on;
    save("wrap", on ? "1" : "0");
    if (follow) this.scroll.scroll_to_bottom();
    cx.notify();
  }

  flash(cx, text, { pid = null, color = GREEN, ms = 2000 } = {}) {
    const note = { text, pid, color };
    this.note = note;
    cx.notify();
    cx.timer.after(ms, (cx) => { if (this.note === note) { this.note = null; cx.notify(); } });
  }

  power(d, on, cx) {
    if (this.busy[d.udid]) return;
    this.busy[d.udid] = on ? "Booting…" : "Shutting down…";
    cx.notify();
    cx.spawn(async (cx) => {
      let why = await attempt("xcrun", ["simctl", on ? "boot" : "shutdown", d.udid]);
      if (!why && on) why = await openSimulatorApp();
      delete this.busy[d.udid];
      if (why) this.flash(cx, why, { color: RED, ms: 6000 });
      this.devicesAt = 0;
      await this.refresh(cx);
    });
  }

  // Never signals a run that is not ready: until flutter_tools hooks SIGUSR1/2 (and writes the pid
  // file), those signals end it. So the pid file is read again right before `kill`.
  signal(s, sig, text, cx) {
    cx.spawn(async (cx) => {
      const block = reloadBlock(s, await readPid(s, this.folders[s.pid]));
      if (block) { this.blocks[s.pid] = block; return this.flash(cx, block, { pid: s.pid, color: AMBER }); }
      const why = await attempt("kill", [`-${sig}`, String(s.pid)], 5000);
      this.flash(cx, why ? "That flutter run has ended." : text, { pid: s.pid, color: why ? RED : GREEN });
      if (why) this.devicesAt = 0;
    });
  }

  openApp(cx) {
    cx.spawn(async (cx) => {
      const why = await openSimulatorApp();
      if (why) this.flash(cx, why, { color: RED, ms: 6000 });
    });
  }

  // Run was pressed for this simulator and its session has not shown yet.
  isStarting(udid) {
    return this.starting?.udid === udid && Date.now() < this.starting.until;
  }

  start(d, cx) {
    const config = this.config(), folder = this.folder;
    if (!config || !folder || !d?.booted || this.isStarting(d.udid)) return;
    const st = { udid: d.udid, until: Date.now() + START_GUARD };
    this.starting = st;
    cx.notify();
    const dir = `${home()}/.cache/kitty-herdr`;
    save("lastFolder", folder);
    cx.spawn(async (cx) => {
      await attempt("mkdir", ["-p", dir], 5000);
      run("tab.new", { name: "flutter run", folder, argv: runArgv(config, d.udid, `${dir}/flutter-${d.udid}.pid`, folder) });
      this.flash(cx, "Started flutter run in a new tab.");
      this.devicesAt = 0;
      cx.timer.after(Math.max(0, st.until - Date.now()), (cx) => { if (this.starting === st) { this.starting = null; cx.notify(); } });
    });
  }

  openConfigs() {
    const names = this.configs.map((c) => c.name);
    openOverlay({ mod: "kitty-simulator", kind: "popup", width: 220, height: 10 + 30 * (names.length + 1) + (names.length ? 9 : 0),
      props: { configMenu: { names, selected: this.config()?.name ?? null } } });
  }

  // --- look -----------------------------------------------------------------

  // The popup the run-configuration button opens (this mod, in an overlay).
  configMenu(t, { names, selected }) {
    return v_flex().w_full().p(5).bg(t.popover).text_size(12.8)
      .children(names.map((name, i) => h_flex().id(`cfg-${i}`).h(30).px(8).gap(8).flex_none().rounded(7).items_center()
        .text_color(t.foreground).cursor_pointer().hover((el) => el.bg(t.hover))
        .on_click(() => {
          save("config", name);
          setShared(CONFIG, name);
          closeOverlay(props().overlay);
        })
        .child(div().flex_1().min_w(0).truncate().when(name === selected, (el) => el.font_medium()).child(name))
        .when(name === selected, (el) => el.child(div().flex_none().text_size(11).text_color(t.muted).child("✓")))))
      .when(names.length > 0, (el) => el.child(div().h(1).mx(8).my(4).flex_none().bg(t.border)))
      .child(h_flex().id("cfg-folder").h(30).px(8).flex_none().rounded(7).items_center()
        .text_color(t.foreground).cursor_pointer().hover((el) => el.bg(t.hover))
        .on_click((_e, cx) => {
          const overlay = props().overlay;
          cx.spawn(async () => {
            const picked = await pickFolder({ prompt: "Use" });
            if (picked) setShared(FOLDER, picked);
            closeOverlay(overlay);
          });
        })
        .child("Choose project folder…"));
  }

  dropdown(t, config) {
    return h_flex().id("sim-config").flex_none().max_w(170).h(24).px(8).gap(6).items_center().rounded(6).text_size(11.5).font_medium()
      .bg(t.background).text_color(t.foreground).border_1().border_color(t.border)
      .cursor_pointer().hover((s) => s.bg(t.hover)).on_click(() => this.openConfigs())
      .tooltip(config.args.length ? config.args.join(" ") : "flutter run with no arguments")
      .child(div().min_w(0).truncate().child(config.name))
      .child(div().flex_none().text_size(10).text_color(t.dim).child("▾"));
  }

  pill(text, color) {
    return div().flex_none().px(7).h(18).rounded(9).flex().items_center().bg(color + "24")
      .text_size(10.5).font_medium().text_color(color).child(text);
  }

  card(t) {
    return v_flex().p(12).gap(8).rounded(12).bg(t.raised).border_1().border_color(t.border);
  }

  heading(t, text) {
    return div().px(2).text_size(10.5).font_semibold().text_color(t.dim).child(text.toUpperCase());
  }

  button(t, id, label, onClick, { primary = false, enabled = true } = {}) {
    return div().id(id).flex_none().h(24).px(9).flex().items_center().rounded(6).text_size(11.5).font_medium()
      .bg(primary && enabled ? t.solid : t.background).text_color(primary && enabled ? t.solid_foreground : enabled ? t.foreground : t.dim)
      .border_1().border_color(primary && enabled ? t.solid : t.border)
      .when(enabled, (el) => el.cursor_pointer().hover((s) => s.bg(primary ? t.solid : t.hover)).on_click((_e, cx) => onClick(cx)))
      .child(label);
  }

  // A small checkbox-look toggle; on = filled with the accent.
  toggle(t, id, label, on, onClick) {
    return div().id(id).flex_none().h(24).px(8).gap(6).flex().items_center().rounded(6).text_size(11.5).font_medium()
      .bg(t.background).text_color(on ? t.foreground : t.dim).border_1().border_color(t.border)
      .cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => onClick(cx))
      .child(div().flex_none().size(12).rounded(3).flex().items_center().justify_center()
        .when(on, (el) => el.bg(t.solid).text_color(t.solid_foreground).text_size(9).font_bold().child("✓"))
        .when(!on, (el) => el.border_1().border_color(t.dim)))
      .child(label);
  }

  field(t, id, state) {
    return div().id(id).h(24).px(8).flex().items_center().rounded(6).bg(t.background).border_1().border_color(t.border).cursor_text()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(Input.new(state).h_full().text_size(11.5).text_color(t.foreground));
  }

  simulators(t) {
    const booted = this.devices.filter((d) => d.booted || d.udid === this.selected);
    const list = this.showAll || !booted.length ? this.devices : booted;
    const more = this.devices.length - booted.length;
    return this.card(t)
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().child(this.heading(t, "Simulators")))
        .when(more > 0 && booted.length > 0, (el) => el.child(div().id("sim-more").text_size(11).text_color(t.dim).cursor_pointer()
          .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { this.showAll = !this.showAll; cx.notify(); })
          .child(this.showAll ? "Show less" : `Show all (${this.devices.length})`))))
      .when(!this.devices.length, (el) => el.child(div().px(2).text_size(12).text_color(t.dim)
        .child(this.error ? "No simulators." : this.loaded ? "No iOS simulators installed." : "Loading…")))
      .child(v_flex().gap(2).children(list.map((d) => {
        const on = d.udid === this.selected, busy = this.busy[d.udid];
        return h_flex().id(`dev-${d.udid}`).h(32).px(8).gap(8).items_center().rounded(8).cursor_pointer()
          .when(on, (el) => el.bg(t.selected)).hover((s) => s.bg(on ? t.selected : t.hover))
          .on_click((_e, cx) => { this.select(d.udid, cx); cx.notify(); })
          .child(div().flex_none().size(7).rounded(4).when(d.booted, (el) => el.bg(GREEN)).when(!d.booted, (el) => el.border_1().border_color(t.dim)))
          .child(div().flex_1().min_w(0).truncate().text_size(12.5).when(on, (el) => el.font_medium()).child(d.name))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(d.runtime))
          .child(busy ? div().flex_none().text_size(11).text_color(t.dim).child(busy)
            : this.button(t, `power-${d.udid}`, d.booted ? "Shutdown" : "Boot", (cx) => { this.select(d.udid, cx); this.power(d, !d.booted, cx); }));
      })));
  }

  sessionRow(t, s, deviceLabel) {
    const folder = this.folders[s.pid];
    const note = this.note?.pid === s.pid ? this.note : null;
    const block = this.blocks[s.pid] ?? null;
    return h_flex().id(`run-${s.pid}`).gap(8).px(8).py(6).items_center().rounded(8).bg(t.background).border_1().border_color(t.border)
      .tooltip(`pid ${s.pid}${folder ? ` · ${folder}` : ""}`)
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(h_flex().gap(6).items_center().min_w(0)
          .child(div().flex_shrink(1).min_w(0).truncate().text_size(12.5).font_medium().child(base(folder) || `pid ${s.pid}`))
          .when(Boolean(s.flavor), (el) => el.child(this.pill(s.flavor, GREY))))
        .when(Boolean(deviceLabel), (el) => el.child(div().truncate().text_size(11).text_color(t.dim).child(deviceLabel)))
        .when(Boolean(block), (el) => el.child(div().truncate().text_size(11).text_color(t.dim).child(block))))
      .when(Boolean(note), (el) => el.child(div().flex_none().text_size(11).font_medium().text_color(note.color).child(note.text)))
      .when(!note, (el) => el
        .child(this.button(t, `reload-${s.pid}`, "Hot reload", (cx) => this.signal(s, "USR1", "Reloaded", cx), { enabled: !block }))
        .child(this.button(t, `restart-${s.pid}`, "Hot restart", (cx) => this.signal(s, "USR2", "Restarting…", cx), { enabled: !block })));
  }

  sessionsCard(t, d) {
    const mine = d ? this.sessions.filter((s) => matchSession(s, d)) : [];
    const others = this.sessions.filter((s) => !mine.includes(s));
    const where = (s) => {
      const m = this.devices.find((x) => matchSession(s, x));
      return m ? `${m.name} · ${m.runtime}` : s.device ? `device ${s.device}` : "no device given";
    };
    return this.card(t)
      .child(this.heading(t, `Flutter sessions${this.sessions.length ? ` · ${this.sessions.length}` : ""}`))
      .when(!this.sessions.length, (el) => el.child(div().px(2).text_size(12).text_color(t.dim).child("No flutter run on this Mac.")))
      .children(mine.map((s) => this.sessionRow(t, s, null)))
      .when(others.length > 0, (el) => el
        .when(mine.length > 0 || Boolean(d), (el) => el.child(div().px(2).pt(2).text_size(11).text_color(t.muted).child("Other devices")))
        .children(others.map((s) => this.sessionRow(t, s, where(s)))));
  }

  runCard(t, d) {
    const rs = runState({ device: d, sessions: this.sessions, devices: this.devices, folder: this.folder });
    if (!rs.show) return null;
    const config = this.config();
    const starting = this.isStarting(d.udid);
    const enabled = rs.enabled && Boolean(config) && d.booted && !starting;
    const hint = !d.booted ? "Boot this simulator to run the app." : rs.hint;
    return this.card(t)
      .child(this.heading(t, `Run on ${d.name}`))
      .child(h_flex().gap(8).items_center()
        .when(Boolean(config), (el) => el.child(this.dropdown(t, config)))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).when(Boolean(this.folder), (el) => el.tooltip(this.folder))
          .child(this.folder ? base(this.folder) : ""))
        .child(this.button(t, "sim-run", starting ? "Starting…" : "Run", (cx) => this.start(d, cx), { primary: true, enabled })))
      .when(Boolean(rs.warn), (el) => el.child(div().px(2).text_size(11).text_color(AMBER).child(rs.warn)))
      .when(Boolean(hint), (el) => el.child(div().px(2).text_size(11).text_color(t.dim).child(hint)));
  }

  logsCard(t, d) {
    const procs = this.buffer.processes();
    if (this.proc && !procs.includes(this.proc)) this.proc = null;
    const rows = this.buffer.view({ query: this.query, proc: this.proc });
    const size = Math.max(10, Number(settings().font_size ?? 12) - 1);
    const lh = Math.ceil(size * 1.5);
    const font = String(settings().font_family ?? "JetBrains Mono");
    // Wrap off: no cuts (cols 0), and every row as wide as the widest line so the list scrolls sideways.
    const cols = this.wrap ? this.cols : 0;
    const heights = rows.map((e) => rowLines(e.text, cols) * lh + 4);
    const cw = size * 0.62;
    const rowWidth = this.wrap ? 0 : Math.ceil(16 + 8 + 8 * cw + longestLine(rows.map((e) => e.text)) * cw + 12);
    const status = !d ? null : !d.booted ? "Boot a simulator to see its logs." : this.logError;
    const chip = (label, value) => {
      const on = this.proc === value;
      return div().id(`proc-${label}`).flex_none().h(20).px(8).flex().items_center().rounded(10).text_size(11).cursor_pointer()
        .bg(on ? t.selected : t.background).text_color(on ? t.foreground : t.muted).border_1().border_color(t.border)
        .hover((s) => s.bg(t.hover)).on_click((_e, cx) => { this.proc = value; this.scroll.scroll_to_bottom(); cx.notify(); }).child(label);
    };
    return this.card(t).flex_1().min_h(220)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_none().child(this.heading(t, `Logs${rows.length ? ` · ${rows.length}` : ""}`)))
        .child(this.field(t, "sim-filter", this.filterInput).flex_1().min_w(0))
        .child(this.toggle(t, "sim-wrap", "Wrap", this.wrap, (cx) => this.setWrap(!this.wrap, cx)))
        .child(this.button(t, "sim-clear", "Clear", (cx) => { this.buffer.clear(); cx.notify(); })))
      .when(procs.length > 1, (el) => el.child(h_flex().gap(4).flex_wrap()
        .child(chip("All", null)).children(procs.map((p) => chip(p, p)))))
      .when(Boolean(status), (el) => el.child(div().px(2).text_size(11).text_color(d?.booted ? RED : t.dim).truncate().child(status)))
      .child(div().id("sim-logs-box").flex_1().min_h(0).relative().overflow_hidden().rounded(8).bg(t.background).border_1().border_color(t.border)
        .font_family(font).text_size(size)
        .on_size_change((sz, cx) => {
          // Window px → script px; the time column, gaps and padding are not text.
          const width = sz.width / Number(settings().zoom ?? 1);
          const cols = Math.max(10, Math.floor((width - 16 - 8 - 8 * size * 0.62 - 12) / (size * 0.62)));
          if (cols !== this.cols) { this.cols = cols; cx.notify(); }
        })
        .when(!rows.length, (el) => el.child(div().p(8).text_size(11.5).text_color(t.dim)
          .child(!d ? "Select a simulator." : this.buffer.entries().length ? "No lines match." : d.booted ? "No flutter: lines in the last 2 minutes." : "")))
        .when(rows.length > 0, (el) => el
          .child(v_virtual_list("sim-logs", rows.length, heights, (i) => `${rows[i].ts}-${i}`,
            (range) => rows.slice(range.start, range.end).map((e) => h_flex().items_start().gap(8).px(8).pt(2).overflow_hidden()
              .when(!this.wrap, (el) => el.min_w(rowWidth))
              .child(div().flex_none().text_color(t.dim).line_height(`${lh}px`).child(e.time))
              .child(v_flex().flex_1().min_w(0)
                .children(wrapLines(e.text, cols).map((line) => div().whitespace_nowrap().line_height(`${lh}px`).child(line || " "))))))
            .track_scroll(this.scroll).size_full())
          .child((this.wrap ? Scrollbar.vertical("sim-logs") : Scrollbar.new("sim-logs")).absolute().inset_0())));
  }

  render(cx) {
    const t = theme();
    if (props()?.configMenu) return this.configMenu(t, props().configMenu);
    // Opened again after being hidden: refresh now, not on the next tick.
    const isShown = shown();
    if (isShown && !this.wasShown && !checking()) {
      this.devicesAt = 0;
      this.logsAt = 0;
      cx.spawn(async (cx) => this.tick(cx));
    }
    this.wasShown = isShown;
    // A folder was just picked in the popup: look for the project now.
    const chosen = shared(FOLDER) ?? null;
    if (chosen !== this.chosenSeen) {
      if (this.chosenSeen !== undefined && isShown) { this.devicesAt = 0; cx.spawn(async (cx) => this.tick(cx)); }
      this.chosenSeen = chosen;
    }
    const d = this.device();
    const note = this.note && this.note.pid == null ? this.note : null;
    const runCard = this.runCard(t, d);
    return v_flex().id("kitty-simulator").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().font_semibold().child("Apple Simulator"))
        .child(div().flex_1())
        .child(this.button(t, "sim-open", "Open Simulator", (cx) => this.openApp(cx))))
      .when(Boolean(this.error) || Boolean(note), (el) => el.child(div().flex_none().px(14).py(6).truncate().text_size(11.5).border_b(1).border_color(t.border)
        .text_color(note ? note.color : RED).child(note ? note.text : this.error)))
      .child(v_flex().flex_1().min_h(0).p(12).gap(12)
        .child(v_flex().id("sim-top").flex_initial().min_h(0).overflow_y_scroll().gap(12)
          .child(this.simulators(t))
          .child(this.sessionsCard(t, d))
          .when(Boolean(runCard), (el) => el.child(runCard)))
        .child(this.logsCard(t, d)));
  }
}
