// kitty: the top bar. Left: the focused agent's session numbers (context, 5 h, week, cost), from
// the status line file ~/.cache/kitty-herdr/sessions/<terminal>.json. Right: the panel buttons and
// the window buttons, moved here from kitty-tabs. Going back to tabs: put kitty-tabs back in the
// layout's `tabs` block; kitty-tabs is left as it was.
import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, focused, run, openOverlay, theme, window, shared, layout, settings, home, exec, checking } from "herdr";
import * as fs from "fs/promises";
import { newSession } from "./limits.js";
import { barStats } from "./stats.js";
import { pickTarget } from "./target.js";

const SESSIONS = `${home()}/.cache/kitty-herdr/sessions`;
const LEVEL = { ok: "#3fb950", warn: "#d29922", over: "#f85149" };

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export default class Bar extends View {
  init(_props, cx) {
    this.terminal = null; // the agent shown; stays when focus moves to a non-agent pane
    this.loadedFor = undefined;
    this.session = null;
    this.loading = false;
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    if (!this.panels || typeof this.panels !== "object" || Array.isArray(this.panels)) this.panels = {};
    if (checking()) return;
    cx.timer.every(5000, (cx) => this.load(cx));
  }

  // See target.js: the focused agent, else the last one; null: account limits only.
  target() {
    const f = focused();
    // Silent Claude sessions (kitty-agents/silent.js) count as agents too.
    const silent = Object.keys(shared("kitty.silent") ?? {}).map((address) => ({ address }));
    this.terminal = pickTarget({ focusedAgent: f?.agent, focusedTerminal: f?.terminal, list: [...agents(), ...silent], last: this.terminal });
    return this.terminal;
  }

  // The freshest session file of any terminal: the account's limits for a session without its own.
  async freshest() {
    try {
      const r = await exec("sh", ["-c", 'cd "$1" 2>/dev/null && ls -t -- *.json 2>/dev/null | head -1', "latest", SESSIONS], { timeout: 5000 });
      const f = r.stdout.trim();
      return f ? JSON.parse(await fs.readFile(`${SESSIONS}/${f}`, "utf8")) : null;
    } catch { return null; }
  }

  async load(cx) {
    const t = this.loadedFor;
    if (this.loading) return;
    this.loading = true;
    try {
      let s = null;
      if (t && !t.includes("/")) {
        // An `hc attach` pane (silent or not) shows another terminal: the file is that one's
        // (kitty-agents shares the map as kitty.owns).
        const own = shared("kitty.owns")?.[t] ?? shared("kitty.silent")?.[t]?.own ?? t;
        try { s = JSON.parse(await fs.readFile(`${SESSIONS}/${own.replace(/\//g, "_")}.json`, "utf8")); } catch { s = null; }
      }
      if (!s?.input) {
        const other = await this.freshest();
        s = other ? newSession(other, Date.now() / 1000) : null;
      }
      if (t === this.loadedFor) this.session = s;
    } finally {
      this.loading = false;
      // The focus moved while reading: read for the new one now, not at the next tick.
      if (t !== this.loadedFor) cx.spawn(async (cx) => this.load(cx));
      else cx.notify();
    }
  }

  // The panel shown in each space, so switching spaces brings back that space's panel.
  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space !== this.space) {
      const first = this.space === undefined;
      this.space = space; this.pending = null;
      if (!(first && !(space in this.panels))) {
        const stored = this.panels[space] ?? null, want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space] === now) return;
    this.panels[space] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  // One number: "Context 31%", "5h 21% reset 21:50"; the pace hint as tooltip.
  stat(t, id, label, w, sub = null, hint = null) {
    return h_flex().id(`stat-${id}`).flex_none().gap(5).items_center().whitespace_nowrap()
      .when(Boolean(hint), (el) => el.tooltip(hint))
      .child(div().text_size(11.5).text_color(t.dim).child(label))
      .child(div().text_size(12.5).font_semibold().text_color(LEVEL[w.level] ?? t.foreground).child(`${w.pct}%`))
      .when(Boolean(sub), (el) => el.child(div().text_size(11).text_color(t.dim).child(sub)));
  }

  render(cx) {
    const t = theme();
    const address = this.target();
    if (address !== this.loadedFor) {
      this.loadedFor = address;
      cx.spawn(async (cx) => this.load(cx));
    }
    const s = barStats(this.session, Date.now() / 1000);
    const dot = () => div().text_color(t.dim).opacity(0.5).child("·");
    const stats = [
      s.ctx && this.stat(t, "ctx", "Context", s.ctx),
      s.five && this.stat(t, "5h", "5h", s.five, s.five.sub, s.five.hint),
      s.week && this.stat(t, "week", "Week", s.week, s.week.sub, s.week.hint),
      s.cost && h_flex().flex_none().gap(5).items_center().whitespace_nowrap()
        .child(div().text_size(11.5).text_color(t.dim).child("Cost"))
        .child(div().text_size(12.5).font_semibold().text_color(t.foreground).child(s.cost)),
    ].filter(Boolean);

    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    // kitty: the Session, Simulator and Minesweeper panels are always offered, next to the shipped ones.
    const enabled = [...(shared("workspace.panels") ?? ["files", "changes"]), "session", "simulator", "mines"];
    const space = focused()?.space ?? null;
    this.syncPanel(space, panel, body, enabled);
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, label, action) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(action).child(label);
    const panelButton = (id, label, icon) => {
      const on = panel && !panel.hidden && body?.active === id;
      return h_flex().id(`panel-${id}`).h(26).px(8).gap(5).flex_none().items_center().rounded(6)
        .text_size(12).bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click(() => {
          if (on) run("layout.hide", { id: "panel" });
          else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
        }).child(svg(icon).size(14)).child(label);
    };
    return h_flex().id("session-bar").size_full().min_w(0).px(10).pl(lightsPadding).gap(3).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .child(h_flex().flex_1().min_w(0).h_full().px(6).gap(10).items_center().overflow_hidden()
        .children(stats.flatMap((el, i) => (i ? [dot(), el] : [el]))))
      .child(button("tab-new", "+", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))
      .when(enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))
      .when(enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")))
      .child(panelButton("session", "Session", "mods/kitty-bar/session.svg"))
      .child(panelButton("simulator", "Apple Simulator", "mods/kitty-bar/simulator.svg"))
      .child(panelButton("mines", "Minesweeper", "mods/kitty-bar/mines.svg"))
      .when(w?.buttons, el => el.child(button("minimize", w.platform === "windows" ? svg("mods/kitty-bar/win-min.svg").size(16) : "−", () => run("window.minimize")))
        .child(button("maximize", w.platform === "windows" ? svg(`mods/kitty-bar/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
        .child(button("close-window", w.platform === "windows" ? svg("mods/kitty-bar/win-close.svg").size(16) : svg("mods/pane/close.svg").size(13), () => run("window.close"))));
  }
}
