// Agents in priority sections; parents take their most urgent sub-agent's place.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { assign, catPath, variantOf } from "./cats.js";
import { LIST_SCRIPT, parseSubagents, lastText, treeRows } from "./subagents.js";
import { CUSTOM_TITLE_SCRIPT, customTitle, renameTo } from "./rename.js";
import { createAttachResolver } from "./attach.js";
import { LAST_TURN, transcriptStatus, silentAgent, createSilentProbe } from "./silent.js";
import { menuItems, runItem, menuHeight } from "./menu.js";
import { settle, isUnread, seenStatus, pruneReadDone } from "./unread.js";
import { gone, pushClosed, takeReopen } from "./reopen.js";
import { assignSlots, addressOf } from "./slots.js";
import { badgeText } from "./badge.js";
import { COLORS, hexOf, hexColor, textOn, tagLabel, groupOf, tagsOf, newGroup, flag, renameGroup, recolorGroup, setEmoji, deleteGroup, pruneFlags, migrate } from "./flags.js";
import { hcName, metaLine as metaText, visibleTags } from "./rowmeta.js";
import { SWATCH_ROWS, EMOJI } from "./picker.js";
import { parentOf, adopt, effectiveParents, pruneParents } from "./parents.js";
import { placeName, placeTip } from "./place.js";

const UNREAD = "#3b82f6";
const FLAGS = "kitty.agentFlags";
const PARENTS = "kitty.parents";
// Claude sessions that report no status (silent.js): terminal → { status, since, own }.
const SILENT = "kitty.silent";
// Herdr's agent.focus doesn't know silent ones: their pane, then.
const focusAgent = (t) => run(shared(SILENT)?.[t] ? "pane.focus" : "agent.focus", { terminal: t });
import * as fs from "fs/promises";
import { agents, terminals, panes, focused, spaces, run, theme, shared, setShared, setAgentOrder, openOverlay, closeOverlay, props, window, layout, exec, checking, nextCommand, notify, setBadge, home } from "herdr";

const SESSIONS = `${home()}/.cache/kitty-herdr/sessions`;

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

// Drops what an agent puts before its title: a status glyph or spinner and the separator
// after it ("✦  Working", "⠋ - Thinking"), and Codex's blinking "[ ! ] " / "[ . ] " mark.
// Stops at an opening bracket or quote, so a title that starts with one ("[web] login") keeps it,
// and at an emoji ("🔴 login", "❤️ deploy"), except for known status marks.
const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

function leadPanes(all) {
  const leads = new Map();
  for (const p of all) {
    if (!p.terminal) continue;
    const current = leads.get(p.tab);
    // First agent, else first focused terminal, else first terminal in the tab.
    if (!current || (!current.program?.agent && (p.program?.agent || (!current.focused && p.focused)))) leads.set(p.tab, p);
  }
  return leads;
}

function title(tab, l) {
  const prog = l?.program?.name;
  const live = clean(l?.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((l?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== (l?.terminal ?? l?.address) && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== l?.program?.key;
  return (tab.name === prog || !tab.named) && telling ? live : tab.name;
}
const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
// A sub-agent without a pane isn't in agents(): its raw word, error counting as
// blocked. It's never done: it reports to its parent, and the parent's done is the news.
// A kept sub-agent (one with a pane) is in agents() too: it keeps its own status, done included.
const kidStatus = (k, listed) => {
  if (listed.has(k.address)) return listed.get(k.address);
  const s = k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};
const SECTION = { 4: "Needs you", 3: "Done", 2: "Working", 1: "Idle" };
const SECTION_STATUS = { 4: "blocked", 3: "done", 2: "working" };

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// The agent's icon from the app's program table: a one-color glyph or a picture.
function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

export default class Agents extends View {
  init(_props, cx) {
    if (props()?.agentMenu) return;
    if (props()?.parentPicker) {
      try { this.cats = JSON.parse(localStorage.getItem("cats") ?? "{}"); } catch { this.cats = {}; }
      return;
    }
    if (props()?.flagDialog) {
      // The group dialog: a new group for an address, or editing one (name, color, delete).
      const d = props().flagDialog;
      const g = d.group ? (shared(FLAGS)?.groups ?? []).find((x) => x?.id === d.group) ?? null : null;
      const current = g?.name ?? "";
      this.color = g?.color ?? null;
      this.input = InputState.new({ placeholder: "Tag name", value: current });
      // An emoji before the name and a color, each picked from a grid (picker.js).
      this.emoji = g?.emoji ?? "";
      this.pick = "color"; // the grid shown: "color" | "emoji"
      this.input.on("change", (_e, cx) => cx.notify());
      if (current) this.input.set_selected_range({ start: 0, end: current.length });
      this.input.on("submit", () => this.saveFlag());
      this.input.focus();
      cx.timer.after(300, () => this.input.focus());
      this.handle = cx.focus_handle();
      return;
    }
    this.folded = new Set();
    // Tab groups become flags once (see flags.js), at the first render that knows the panes.
    this.toMigrate = !checking() && !localStorage.getItem("flagsMigrated");
    // Each agent's last state and when it changed (ms), kept across restarts.
    try { this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}"); } catch { this.changed = {}; }
    if (!this.changed || typeof this.changed !== "object" || Array.isArray(this.changed)) this.changed = {};
    try { this.pendingPins = JSON.parse(localStorage.getItem("pins") ?? "[]"); } catch { this.pendingPins = []; }
    if (!Array.isArray(this.pendingPins)) this.pendingPins = [];
    if (!this.pendingPins.length) localStorage.removeItem("pins");
    this.migratingPins = new Set();
    // Which kitten each agent is (address → variant), kept across restarts.
    try { this.cats = JSON.parse(localStorage.getItem("cats") ?? "{}"); } catch { this.cats = {}; }
    if (!this.cats || typeof this.cats !== "object" || Array.isArray(this.cats)) this.cats = {};
    cx.timer.every(30000, (cx) => cx.notify());
    // Claude Code subagents (no terminal of their own), read every 5 s outside the UI thread.
    this.claudeSubs = {}; // agent address → [subagent]
    this.attachedTo = createAttachResolver(exec, terminals);
    this.silentProbe = createSilentProbe(exec, terminals);
    this.silentSeen = {}; // terminal → when it was last looked at (ms)
    this.subsKey = "";
    if (!checking()) cx.timer.every(5000, (cx) => this.refreshSubs(cx));
    // Closed Claude agents, for Cmd+Shift+T ("kitty-agents.reopen" in keys.json).
    this.prevLive = null; // addresses at the last render (null: none seen yet)
    this.lastInfo = {}; // address → { space, label } while it was listed
    if (!checking()) cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "reopen") await this.reopen();
        // Cmd+1…9: the agent holding that number (kitty-agents.go1 … go9 in keys.json).
        const m = /^go([1-9])$/.exec(c);
        if (m) {
          const t = addressOf(shared("kitty.slots"), Number(m[1]));
          if (t) focusAgent(t);
        }
      }
    });
  }

  // Stamps agents whose state changed. Done and idle count as one: looking at a
  // finished agent turns done into idle, and looking isn't the agent doing anything.
  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const s = a.status === "done" ? "idle" : a.status;
      if (this.changed[a.address]?.s === s) continue;
      this.changed[a.address] = { s, at: now };
      dirty = true;
    }
    if (!dirty) return;
    // Gone and old: the list alone is empty right after a start.
    const listed = new Set(list.map((a) => a.address));
    for (const [k, c] of Object.entries(this.changed)) if (!listed.has(k) && now - c.at > 30 * 86400000) delete this.changed[k];
    localStorage.setItem("changed", JSON.stringify(this.changed));
  }

  // Keep offline pins until their terminal returns, and keep each pending until
  // core echoes the label so a failed write doesn't erase the old pin.
  migratePins(all) {
    const listed = new Map(all.filter((t) => t.state === "live").map((t) => [t.address, t]));
    const pending = this.pendingPins.filter((address) => {
      const terminal = listed.get(address);
      if (!terminal) return true;
      if (terminal.labels?.["herdr.pinned"]) return false;
      if (!this.migratingPins.has(address)) {
        this.migratingPins.add(address);
        run("terminal.pin", { terminal: address, pinned: true });
      }
      return true;
    });
    if (pending.length === this.pendingPins.length) return;
    this.pendingPins = pending;
    if (pending.length) localStorage.setItem("pins", JSON.stringify(pending));
    else localStorage.removeItem("pins");
  }

  // Gives new agents (and their live sub-agents) a kitten; ones that left keep theirs for a while.
  syncCats(list, all) {
    const live = [...list.map((a) => a.address), ...all.filter((k) => k.parent && k.state === "live").map((k) => k.address)];
    const next = assign(this.cats, live, Date.now());
    if (next === this.cats) return;
    this.cats = next;
    localStorage.setItem("cats", JSON.stringify(next));
  }

  // Remembers agents that just left the list, if they were Claude sessions (status line file).
  noteClosed(list, label, cx) {
    const now = list.map((a) => a.address);
    const closed = gone(this.prevLive, now);
    if (list.length || this.prevLive) this.prevLive = now;
    const info = { ...this.lastInfo };
    for (const a of list) info[a.address] = { space: a.space, label: label(a) };
    this.lastInfo = info;
    if (!closed.length) return;
    cx.spawn(async () => {
      let stack = shared("kitty.closed");
      for (const address of closed) {
        let s = null;
        try { s = JSON.parse(await fs.readFile(`${SESSIONS}/${address}.json`, "utf8")); } catch { continue; }
        const i = s?.input;
        if (!i?.session_id) continue;
        const l = info[address]?.label;
        stack = pushClosed(stack, { session_id: i.session_id, cwd: i.cwd ?? null, space: info[address]?.space ?? null,
          name: (l && !/^\d+$/.test(l) ? l : null) ?? i.session_name ?? null, at: Date.now() });
      }
      setShared("kitty.closed", stack);
    });
  }

  // Cmd+Shift+T: a new tab resuming the latest closed Claude session, where it was.
  async reopen() {
    const live = new Set();
    for (const a of agents()) {
      try {
        const s = JSON.parse(await fs.readFile(`${SESSIONS}/${a.address}.json`, "utf8"));
        if (s?.input?.session_id) live.add(s.input.session_id);
      } catch {}
    }
    const { record, stack } = takeReopen(shared("kitty.closed"), live);
    setShared("kitty.closed", stack);
    if (!record) {
      notify({ title: "Nothing to reopen", body: "No closed Claude Code sessions.", level: "info", timeout: 3000 });
      return;
    }
    const args = { argv: ["claude", "--resume", record.session_id] };
    if (record.space && spaces().some((sp) => sp.id === record.space)) args.space = record.space;
    if (record.cwd) args.folder = record.cwd;
    if (record.name) args.name = record.name;
    run("tab.new", args);
  }

  // agents() plus panes showing a Claude session that reports no status (silent.js).
  allAgents() {
    const real = agents();
    const turns = shared(SILENT);
    if (!turns || !Object.keys(turns).length) return real;
    const ps = panes(), sp = spaces(), f = focused()?.terminal, terms = terminals();
    const extra = [];
    // Overlays (menus, dialogs) return from init early: no silentSeen there yet.
    const seen = (this.silentSeen ??= {});
    for (const [address, turn] of Object.entries(turns)) {
      if (real.some((a) => a.address === address)) continue;
      const p = ps.find((x) => x.terminal === address);
      if (!p) continue;
      if (f === address) seen[address] = Date.now();
      const pinned = Boolean(terms.find((k) => k.address === address)?.labels?.["herdr.pinned"]);
      extra.push({ ...silentAgent(p, sp, turn, seen[address] ?? 0), pinned });
    }
    return extra.length ? [...real, ...extra] : real;
  }

  // Panes not listed as agents that show a silent Claude session: its last turn.
  async silentTurns() {
    const listed = new Set(agents().map((a) => a.address));
    const turns = {};
    for (const p of panes()) {
      const t = p.terminal;
      if (!t || p.status || listed.has(t) || t.includes("/")) continue;
      const own = await this.silentProbe(t);
      if (!own) continue;
      let s = null;
      try { s = JSON.parse(await fs.readFile(`${SESSIONS}/${own}.json`, "utf8")); } catch { continue; }
      const tp = s?.input?.transcript_path;
      if (!tp) continue;
      let out = "";
      try { out = (await exec("sh", ["-c", LAST_TURN, "last", tp], { timeout: 5000 })).stdout; } catch { continue; }
      const turn = transcriptStatus(out);
      if (turn) turns[t] = { ...turn, own };
    }
    return turns;
  }

  // A Claude Code /rename shows on the row: the agent's named tab takes the new name, once
  // per /rename (renaming the tab by hand afterwards sticks). Read only while the terminal's
  // title and the tab's name differ.
  async carryRename(a, tp, tabsById, panesNow) {
    const tab = tabsById.get(a.tab);
    const live = clean(panesNow.find((p) => p.terminal === a.address)?.title);
    if (!tab?.named || !live || live === tab.name) return;
    // A tab with several agents already shows each one's own title.
    if (this.allAgents().filter((x) => x.tab === a.tab).length > 1) return;
    const key = `${tp}\u0000${live}`;
    if (this.renameChecked?.[a.address] === key) return;
    let custom = null;
    try { custom = customTitle((await exec("sh", ["-c", CUSTOM_TITLE_SCRIPT, "title", tp], { timeout: 10000 })).stdout); } catch { return; }
    (this.renameChecked ??= {})[a.address] = key;
    const applied = shared("kitty.renamed") ?? {};
    const name = renameTo({ tab, live, custom, applied: applied[a.address] });
    if (!name) return;
    run("tab.rename", { id: tab.id, name });
    setShared("kitty.renamed", { ...applied, [a.address]: name });
  }

  refreshSubs(cx) {
    if (this.subsBusy) return;
    this.subsBusy = true;
    cx.spawn(async (cx) => {
      try {
        const now = Date.now() / 1000;
        const picked = shared("kitty.subagent");
        const turns = await this.silentTurns();
        let silentChanged = JSON.stringify(turns) !== JSON.stringify(shared(SILENT) ?? {});
        if (silentChanged) setShared(SILENT, turns);
        // The terminal each pane shows (`hc attach`, a silent session's): its hc name is line 2's.
        const owns = {};
        for (const p of panes()) {
          const a = p.terminal;
          if (!a || a.includes("/")) continue;
          const own = turns[a]?.own ?? (await this.attachedTo(a));
          if (own && own !== a) owns[a] = own;
        }
        if (JSON.stringify(owns) !== JSON.stringify(this.owns ?? {})) {
          this.owns = owns; silentChanged = true;
          // For the bar: whose session file a pane's numbers come from.
          setShared("kitty.owns", owns);
        }
        const next = {};
        const tabsById = new Map(spaces().flatMap((sp) => sp.tabs).map((tb) => [tb.id, tb]));
        const panesNow = panes();
        for (const a of this.allAgents()) {
          if (a.app !== "claude-code" || a.address.includes("/")) continue;
          let s = null;
          try { s = JSON.parse(await fs.readFile(`${SESSIONS}/${a.address}.json`, "utf8")); } catch {
            // An `hc attach` pane shows another terminal: its subagents are that session's.
            const own = await this.attachedTo(a.address);
            if (own === a.address) continue;
            try { s = JSON.parse(await fs.readFile(`${SESSIONS}/${own}.json`, "utf8")); } catch { continue; }
          }
          const tp = s?.input?.transcript_path;
          if (!tp) continue;
          await this.carryRename(a, tp, tabsById, panesNow);
          const dir = tp.replace(/\.jsonl$/, "") + "/subagents";
          let out = "";
          try { out = (await exec("sh", ["-c", LIST_SCRIPT, "list", dir, tp], { timeout: 10000 })).stdout; } catch { continue; }
          const list = parseSubagents(out, now).map((x) => ({ ...x, dir, parent: a.address }));
          // The one shown in the Session panel also gets its latest words.
          for (const x of list) {
            if (picked?.parent !== a.address || picked?.id !== x.id) continue;
            try { x.last = lastText((await exec("tail", ["-c", "64000", `${dir}/agent-${x.id}.jsonl`], { timeout: 5000 })).stdout); } catch {}
          }
          if (list.length) next[a.address] = list;
        }
        const key = JSON.stringify(next);
        if (key === this.subsKey) { if (silentChanged) cx.notify(); return; }
        this.subsKey = key;
        this.claudeSubs = next;
        setShared("kitty.subagents", next);
        cx.notify();
      } finally {
        this.subsBusy = false;
      }
    });
  }

  // A subagent's row under its agent: spinner while it works, ✓ for a while after.
  claudeSubRow(t, sub, last, now, indent = []) {
    const lead = last ? "└" : "├";
    const time = sub.running ? (sub.started ? duration(now - sub.started * 1000) : "") : duration(now - sub.finishedAt * 1000);
    return h_flex()
      .id(`csub-${sub.parent}-${sub.id}`)
      .pl(39)
      .pr(8)
      .rounded(8)
      .h(26)
      .flex_none()
      .items_center()
      .text_size(12.5)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => {
        setShared("kitty.subagent", { parent: sub.parent, id: sub.id });
        focusAgent(sub.parent);
        run("layout.select", { stack: "panel-body", child: "session" });
        run("layout.show", { id: "panel" });
      })
      .children(indent.map((l) => div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()
        .when(Boolean(l), (el) => el.border_l(1.5).border_color(t.input))))
      .child(div().self_start().mt(-4).w(9).h(17).mr(6).flex_none().border_l(1.5).border_color(t.input)
        .border_b(1.5).rounded_bl(6))
      .child(sub.running
        ? svg("mods/workspace-chrome/spinner.svg").size(11).mr(7).flex_none().text_color(t.working).spin(900)
        : div().w(11).mr(7).flex_none().text_size(11).text_color(sub.killed ? t.dim : t.done).child(sub.killed ? "✗" : "✓"))
      // A helper, not an agent: smaller and dimmer than the rows with a terminal.
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(sub.running ? t.muted : t.dim).child(sub.description))
      .when(Boolean(time), (el) => el.child(div().flex_none().ml(6).text_size(11).text_color(t.dim).child(time)));
  }

  // What kitty-toast needs to name an agent: its task, space, folder (whereOf), state and kitten.
  publish(list, label, whereOf, cx) {
    const out = {};
    for (const a of list) {
      const l = label(a);
      out[a.address] = { label: l && !/^\d+$/.test(l) ? l : null, space: a.space_name, where: whereOf(a), tab: a.tab_name, pane: a.pane,
        status: a.status, cat: variantOf(this.cats, a.address) ? catPath(variantOf(this.cats, a.address)) : null };
    }
    const json = JSON.stringify(out);
    if (json === this.published) return;
    this.published = json;
    // Outside render: setting shared state re-renders every mod.
    cx.spawn(async () => setShared("kitty.agents", out));
  }

  // The agent's kitten; it hops while the agent works.
  cat(address, size, working) {
    const v = variantOf(this.cats, address);
    if (!v) return null;
    return div().id(`cat-${address}`).flex_none().relative().w(size).h(size)
      .when(working, (el) => el.loop("top", { from: 0, to: -2, period: 600 }))
      .child(image(catPath(v)).w(size).h(size));
  }

  since(a) {
    return this.changed[a.address]?.at ?? 0;
  }

  rank(a) {
    return RANK[a.status] ?? 0;
  }

  // What a right-click on an agent (or a sub-agent) acts on: it, and the tab it's in.
  menuTarget(address) {
    // "tab:<id>": a tab whose only pane is a mod (no terminal): its tab items only.
    if (address.startsWith("tab:")) {
      const tab = address.slice(4);
      return { agents: [], tab, space: spaces().find((s) => s.tabs.some((x) => x.id === tab))?.id ?? null };
    }
    const a = this.allAgents().find((x) => x.address === address);
    const k = a ? null : terminals().find((x) => x.address === address);
    const pane = panes().find((p) => p.terminal === address);
    const tab = a?.tab ?? pane?.tab ?? null;
    const space = a?.space ?? (tab ? spaces().find((s) => s.tabs.some((x) => x.id === tab))?.id : null) ?? null;
    // A plain terminal (a tab without an agent): only its tab and its flag.
    if (!a && !k?.parent) return { agents: [], tab, space, terminal: address };
    return { agents: [{ address, pinned: a ? a.pinned : Boolean(k?.labels?.["herdr.pinned"]), status: a?.status ?? null, seq: a?.seq ?? null }], tab, space };
  }

  openAgentMenu(address) {
    const items = menuItems(this.menuTarget(address), shared("kitty.unread"), shared("kitty.readDone"), shared(FLAGS) ?? {}, shared(PARENTS) ?? {});
    openOverlay({ mod: "kitty-agents", kind: "popup", width: 220, height: menuHeight(items), props: { agentMenu: address } });
  }

  // Right-click menu on an agent row: the menu the tab bar shows too (menu.js), plus flags.
  agentMenu(t, address) {
    const target = this.menuTarget(address);
    const api = {
      run, shared, setShared, focusedTerminal: () => focused()?.terminal ?? null, now: () => Date.now(),
      openFlagDialog: (d) => openOverlay({ mod: "kitty-agents", kind: "dialog", width: 380, height: 390, props: { flagDialog: d } }),
      openParentPicker: (d) => {
        const n = Math.max(1, Math.min(12, this.pickable(d.address).length));
        openOverlay({ mod: "kitty-agents", kind: "popup", width: 280, height: 10 + 26 + 34 * n, props: { parentPicker: d } });
      },
    };
    return v_flex().w_full().p(5).bg(t.popover).text_size(12.8)
      .children(menuItems(target, shared("kitty.unread"), shared("kitty.readDone"), shared(FLAGS) ?? {}, shared(PARENTS) ?? {}).map((item, i) => item.sep
        ? div().h(1).my(4).mx(4).flex_none().bg(t.border)
        : h_flex().id(`am-${item.id}`).h(30).px(8).flex_none().rounded(7).items_center().text_color(t.foreground)
          .hover((el) => el.bg(t.hover)).cursor_pointer()
          .on_click(() => { runItem(item.id, target, api); closeOverlay(props().overlay); })
          // A tag: ✓ when the agent has it, then its color.
          .when(item.id.startsWith("tag:"), (el) => el
            .child(div().w(14).flex_none().text_size(11).text_color(t.foreground).child(item.checked ? "\u2713" : ""))
            .child(div().size(10).mr(8).flex_none().rounded(5).bg(hexOf(item.color))))
          .child(div().flex_1().min_w(0).truncate().child(item.label))));
  }

  // "Move under…" candidates for `address`: the other agents, minus its own descendants.
  // → [{ address, label }]
  pickable(address) {
    const eff = effectiveParents(shared(PARENTS), terminals());
    const under = (a) => { for (let p = eff.get(a), n = 0; p && n < 50; p = eff.get(p), n++) if (p === address) return true; return false; };
    const tabs = new Map(spaces().flatMap((s) => s.tabs).map((tb) => [tb.id, tb]));
    const all = panes();
    const leads = leadPanes(all);
    return this.allAgents().filter((a) => a.address !== address && !under(a.address)).map((a) => {
      const tb = tabs.get(a.tab);
      const name = tb ? title(tb, leads.get(a.tab)) : a.title || "";
      const where = placeName(all.find((p) => p.pane === a.pane)?.cwd, home());
      return { address: a.address, label: !name || /^\d+$/.test(name) ? a.program?.name || a.address : name, where };
    });
  }

  // The "Move under…" list: click an agent to put `address` under it.
  parentPicker(t) {
    const { address } = props().parentPicker;
    const list = this.pickable(address);
    const eff = (a) => effectiveParents(shared(PARENTS), terminals()).get(a) ?? null;
    return v_flex().id("parent-picker").size_full().p(5).bg(t.popover).text_size(12.8)
      .child(div().px(8).pt(4).pb(6).h(26).text_size(11).text_color(t.dim).child("Move under"))
      .child(v_flex().id("pp-list").flex_1().min_h(0).overflow_y_scroll()
        .when(!list.length, (el) => el.child(div().px(8).py(6).text_color(t.dim).child("No other agents.")))
        .children(list.map((c) => {
          const v = variantOf(this.cats, c.address);
          return h_flex().id(`pp-${c.address}`).h(34).px(8).gap(9).flex_none().rounded(7).items_center()
            .hover((el) => el.bg(t.hover)).cursor_pointer()
            .on_click(() => { setShared(PARENTS, adopt(shared(PARENTS), address, c.address, eff)); closeOverlay(props().overlay); })
            .child(v ? image(catPath(v)).w(18).h(18).flex_none() : div().w(18).flex_none())
            .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(c.label))
            .child(div().flex_none().max_w(90).truncate().text_size(11).text_color(t.dim).child(c.where ?? ""));
        })));
  }

  saveFlag() {
    const d = props().flagDialog;
    let state = shared(FLAGS);
    let id = d.group;
    if (id) state = renameGroup(state, id, this.input.value());
    else ({ state, groupId: id } = newGroup(state, this.input.value(), Date.now()));
    if (this.color) state = recolorGroup(state, id, this.color);
    state = setEmoji(state, id, this.emoji);
    if (!d.group) state = flag(state, d.address, id);
    setShared(FLAGS, state);
    closeOverlay(props().overlay);
  }

  // The tag dialog (menu.js "New tag…" / "Edit <tag>…"): emoji, name, color (palette or #hex), delete.
  flagDialog(t) {
    const d = props().flagDialog;
    const g = d.group ? groupOf({ ...(shared(FLAGS) ?? {}), flags: { x: d.group } }, "x") : null;
    // Unpicked, a new tag gets the first color no tag has yet: show that one.
    const picked = this.color ?? g?.color ?? newGroup(shared(FLAGS), "x", 0).state.groups.at(-1).color;
    const preview = { name: this.input.value().trim() || "Tag", emoji: this.emoji, color: picked ?? COLORS[0].id };
    const choose = (what) => (_e, cx) => { this.pick = what; cx.notify(); };
    const tabBtn = (what, text) => div().id(`fd-tab-${what}`).px(10).h(24).flex().items_center().rounded(6).text_size(12)
      .cursor_pointer().when(this.pick === what, (el) => el.bg(t.selected).font_medium()).text_color(this.pick === what ? t.foreground : t.dim)
      .hover((st) => st.bg(t.hover)).on_click(choose(what)).child(text);
    const colorGrid = v_flex().gap(6).children(SWATCH_ROWS.map((row, r) => h_flex().gap(6).children(row.map((c, i) => {
      const hex = hexOf(c);
      return div().id(`fc-${r}-${i}`).size(22).rounded(11).flex_none().bg(hex).cursor_pointer()
        .border_2().border_color(c === picked ? t.foreground : hex === "#ffffff" ? t.input : hex)
        .on_click((_e, cx) => { this.color = c; cx.notify(); });
    }))));
    const rows = [];
    for (let i = 0; i < EMOJI.length; i += 12) rows.push(EMOJI.slice(i, i + 12));
    const emojiGrid = v_flex().gap(2).children(rows.map((row, r) => h_flex().gap(2).children(row.map((e, i) =>
      div().id(`fe-${r}-${i}`).size(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
        .when(e === this.emoji, (el) => el.bg(t.selected)).hover((st) => st.bg(t.hover))
        .text_size(e ? 16 : 12).text_color(t.dim)
        .on_click((_e, cx) => { this.emoji = e; cx.notify(); })
        .child(e || "✕")))));
    const button = (id, text, kind, action) => h_flex().id(id).h(30).px(14).items_center().rounded(8)
      .border_1().border_color(kind === "primary" ? t.solid : t.input).bg(kind === "primary" ? t.solid : t.raised)
      .text_color(kind === "primary" ? t.solid_foreground : kind === "danger" ? "#f85149" : t.foreground)
      .text_size(12.5).font_medium().cursor_pointer().hover((s) => s.opacity(0.88)).on_click(action).child(text);
    return v_flex().id("flag-dialog").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); } })
      .w_full().p(16).gap(12).bg(t.popover).text_color(t.foreground)
      .child(div().text_size(14).font_semibold().child(d.group ? "Edit tag" : "New tag"))
      .child(h_flex().gap(8)
        // The emoji, centered in its own button: opens the emoji grid.
        .child(div().id("fd-emoji").size(34).flex_none().flex().items_center().justify_center().rounded(8).border_1()
          .border_color(this.pick === "emoji" ? (t.accent ?? t.input) : t.input).bg(t.background).cursor_pointer()
          .hover((st) => st.bg(t.hover)).on_click(choose("emoji"))
          .child(div().text_size(17).when(!this.emoji, (el) => el.opacity(0.35)).child(this.emoji || "🙂")))
        .child(div().flex_1().min_w(0).child(Input.new(this.input).h(34).px(10).rounded(8).border_1().border_color(t.accent ?? t.input)
          .bg(t.background).text_size(12.8).text_color(t.foreground))))
      .child(h_flex().gap(4).child(tabBtn("color", "Color")).child(tabBtn("emoji", "Emoji")))
      .child(div().h(166).child(this.pick === "emoji" ? emojiGrid : colorGrid))
      .child(h_flex().gap(8).items_center()
        .child(div().text_size(11.5).text_color(t.dim).child("Preview"))
        .child(this.flagChip(preview, "preview", 260)))
      .child(h_flex().gap(8)
        .when(Boolean(d.group), (el) => el.child(button("fd-delete", "Delete tag", "danger", () => {
          setShared(FLAGS, deleteGroup(shared(FLAGS), d.group));
          closeOverlay(props().overlay);
        })))
        .child(div().flex_1())
        .child(button("fd-cancel", "Cancel", null, () => closeOverlay(props().overlay)))
        .child(button("fd-save", d.group ? "Save" : "Add", "primary", () => this.saveFlag())));
  }

  peek(addr) {
    run("terminal.peek", { terminal: addr });
  }

  // Live sub-agents of `addr`, depth first, each with the tree lines in front of it.
  tree(all, addr, lead = []) {
    // The parent shown: one set by hand ("Move under…", parents.js) or Herdr's.
    const kids = all.filter((k) => (this.parentMap ? this.parentMap.get(k.address) : k.parent) === addr && k.state === "live");
    return kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      return [
        { t: k, lines: [...lead, last ? "└" : "├"] },
        ...this.tree(all, k.address, [...lead, last ? "" : "│"]),
      ];
    });
  }

  // A sub-agent's name; one moved here by hand reads as its own row did (its tab's title).
  kidLabel(k) {
    const plain = k.name || k.template || k.program?.name || k.address;
    if (!parentOf(shared(PARENTS), k.address)) return plain;
    const pane = panes().find((p) => p.terminal === k.address);
    const tb = pane ? spaces().flatMap((s) => s.tabs).find((x) => x.id === pane.tab) : null;
    const name = tb ? title(tb, pane) : null;
    return name && !/^\d+$/.test(name) ? name : plain;
  }

  // A group's name as a chip: cut with … past `max` px, the whole name on hover.
  flagChip(g, id, max) {
    const bg = hexOf(g.color);
    // A nameless tag without emoji: a plain colored chip.
    return div().id(`chip-${id}`).flex_none().max_w(max).min_w(14).h(15).px(5).rounded(4).bg(bg)
      .text_size(10.5).font_medium().text_color(textOn(bg)).flex().items_center().tooltip(tagLabel(g) || "Unnamed tag")
      .child(div().min_w(0).truncate().child(tagLabel(g)));
  }

  subRow(t, s, shown, compact) {
    const k = s.t;
    const st = kidStatus(k, this.listed);
    const on = k.address === shown;
    const un = isUnread(this.unread, k.address);
    const fg = groupOf(this.flags, k.address);
    const pane = panes().find((p) => p.terminal === k.address);
    // A child with a pane of its own, or with tags: three lines, as an agent row.
    const tall = Boolean(pane) || tagsOf(this.flags, k.address).length > 0;
    const pic = this.cat(k.address, tall ? 18 : 14, st === "working");
    const at = this.changed[k.address]?.at;
    const meta = tall ? metaText({ where: placeName(pane?.cwd, home()), name: hcName(this.allTerms, k.address, this.owns?.[k.address]),
      slot: this.slots?.[k.address], address: k.address, ago: at ? duration(Date.now() - at) : null }) : null;
    // Tree lines: an elbow at line 1; in a tall row ├ and │ run on to its bottom.
    const piece = (l) => tall
      ? v_flex().self_stretch().mt(-10).w(9).mr(4).flex_none() // -10: the row's 6 px top padding, then 4 into the row above
        .child(div().h(19).flex_none().when(Boolean(l), (el) => el.border_l(1.5).border_color(t.input))
          .when(l === "└" || l === "├", (el) => el.border_b(1.5).rounded_bl(6)))
        .child(div().flex_1().when(l === "├" || l === "│", (el) => el.border_l(1.5).border_color(t.input)))
      : div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()
        .when(Boolean(l), (el) => el.border_l(1.5).border_color(t.input))
        .when(l === "└" || l === "├", (el) => el.border_b(1.5).rounded_bl(6));
    const name = div().truncate().text_color(on || un ? t.foreground : t.muted).when(un, (el) => el.font_semibold()).child(this.kidLabel(k));
    return h_flex()
      .id(`sub-${k.address}`)
      .relative()
      .when(Boolean(fg), (el) => el.child(div().absolute().left(1).top(5).bottom(5).w(3).rounded(2).bg(hexOf(fg.color))))
      .pl(39)
      .pr(8)
      .rounded(8)
      .h(tall ? 62 : 26)
      .flex_none()
      .gap(0)
      .when(tall, (el) => el.items_start().pt(6)) // with h 62: ~7 px under line 3, as much air as above line 1
      .when(!tall, (el) => el.items_center())
      .text_size(12.5)
      .when(on, (el) => el.bg(t.raised))
      .hover((s) => s.bg(t.hover))
      .on_click(() => (this.listed.has(k.address) || pane ? run("pane.focus", { terminal: k.address }) : this.peek(k.address)))
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.openAgentMenu(k.address); })
      // Middle click closes a sub-agent that has its own pane; a pane-less helper is left alone.
      .on_mouse_down("middle", (_e, cx) => {
        cx.stop_propagation();
        const p = panes().find((x) => x.terminal === k.address);
        if (p) run("pane.close", { pane: p.pane });
      })
      .children(s.lines.map(piece))
      .when(Boolean(pic), (el) => el.child(div().mr(8).when(tall, (el) => el.mt(1)).child(pic)))
      .child(tall
        ? v_flex().flex_1().min_w(0).gap(1)
          .child(name)
          .child(this.infoLine(t, meta, `sub-${k.address}`, pane ? placeTip(pane.cwd, pane.branch, home()) : null))
          .child(this.tagLine(t, k.address, `sub-${k.address}`))
        : name.flex_1())
      .when(un, (el) => el.child(div().size(8).mr(6).rounded(4).flex_none().bg(UNREAD).when(tall, (el) => el.mt(5))))
      .child(tall ? h_flex().h(18).flex_none().items_center().child(this.status(t, { status: st }, compact)) : this.status(t, { status: st }, compact));
  }

  // Line 2 of a row: smaller and dim; tip on hover.
  infoLine(t, text, id, tip) {
    return div().id(`meta-${id}`).min_w(0).truncate().text_size(11).text_color(t.dim).when(Boolean(tip), (el) => el.tooltip(tip)).child(text ?? "");
  }

  // Line 3 of a row: the tags as chips (rowmeta.js caps them, +N for the rest); "No tags" without any.
  tagLine(t, address, id) {
    const all = address ? tagsOf(this.flags, address) : [];
    // A tag with neither name nor emoji has no chip: the row's color bar already shows it.
    const { shown, more } = visibleTags(all.filter((g) => tagLabel(g)));
    if (!shown.length && all.length) return div().h(15);
    // None: a faint "No tags", so the line isn't a blank gap.
    if (!shown.length) return div().h(15).min_w(0).truncate().text_size(10.5).text_color(t.dim).opacity(0.6).child("No tags");
    // The chips narrow (each cut with …) before the +N would go: it sits beside them, not among them.
    return h_flex().h(15).min_w(0).gap(4).items_center()
      .child(h_flex().flex_1().min_w(0).gap(4).items_center().overflow_hidden()
        .children(shown.map((g) => this.flagChip(g, `${id}-${g.id}`, 90).flex_shrink(1))))
      .when(more > 0, (el) => el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(`+${more}`)));
  }

  // compact: a ! for blocked where a header already says "Needs you".
  status(t, a, compact = false) {
    const color = t[a.status] ?? t.dim;
    if (a.status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).mx(1).flex_none().text_color(t.working).spin(900);
    if (a.status === "blocked" && compact) return div().size(14).flex_none().rounded(4).bg(t.blocked + "26").text_size(10.5).font_bold().text_color(t.blocked).flex().items_center().justify_center().child("!");
    if (a.status === "blocked") return div().flex_none().px(6).h(18).rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).flex().items_center().child("Needs you");
    // Idle: a ring; done: a dot.
    if (a.status === "idle") return div().size(7).mx(3).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
    return div().size(7).mx(3).flex_none().rounded(4).bg(a.status === "done" ? color : t.dim + "00");
  }

  render(cx) {
    const t = theme();
    if (props()?.agentMenu) return this.agentMenu(t, props().agentMenu);
    if (props()?.flagDialog) return this.flagDialog(t);
    if (props()?.parentPicker) return this.parentPicker(t);
    const collapsed = narrow();
    // A finished agent marked read (menu.js) reads as idle everywhere here, badge included.
    const raw = this.allAgents();
    const readSeen = shared("kitty.readDone") ?? {};
    const keep = pruneReadDone(readSeen, raw);
    if (keep !== readSeen) cx.spawn(async () => setShared("kitty.readDone", keep));
    let list = raw.map((a) => (seenStatus(a, keep) === a.status ? a : { ...a, status: "idle" }));
    this.listed = new Map(list.map((a) => [a.address, a.status]));
    const all = terminals();
    this.allTerms = all; // for subRow's hc names
    // Parents set by hand (parents.js): shown while both live; gone ones are dropped (the write
    // recomputes from the state at that moment).
    const parentState = shared(PARENTS);
    this.parentMap = effectiveParents(parentState, all);
    const liveTerms = all.filter((k) => k.state === "live").map((k) => k.address);
    if (parentState && pruneParents(parentState, liveTerms) !== parentState) cx.spawn(async () => {
      const cur = shared(PARENTS), next = pruneParents(cur, liveTerms);
      if (next !== cur) setShared(PARENTS, next);
    });
    this.migratePins(all);
    this.syncCats(list, all);
    // Numbers 1–9 for Cmd+1…9 (see slots.js).
    const slots = shared("kitty.slots") ?? {};
    this.slots = assignSlots(slots, list.map((a) => a.address));
    if (this.slots !== slots) { const n = this.slots; cx.spawn(async () => setShared("kitty.slots", n)); }
    // Unread marks: looking at a marked agent reads it (see unread.js).
    const f = focused();
    const lookingAt = f?.terminal && this.listed.has(f.terminal) ? f.terminal : null;
    const unread = shared("kitty.unread") ?? {};
    this.unread = settle(unread, lookingAt, Date.now());
    if (this.unread !== unread) { const next = this.unread; cx.spawn(async () => setShared("kitty.unread", next)); }
    // Dock badge: agents waiting for you, finished unseen, or marked unread (see badge.js).
    const badge = badgeText(list, this.unread);
    if (badge !== this.badge && !checking()) { this.badge = badge; cx.spawn(async () => setBadge(badge)); }
    // Herdr's focused agent stays on the last one it knows: a silent one's pane wins.
    const shown = f?.terminal && this.listed.has(f.terminal) ? f.terminal : f?.agent;
    const now = Date.now();
    this.track(list, now);
    // Flags (flags.js): forget ones whose terminal is gone for a week. The write recomputes
    // from the state at that moment, so it never undoes a change made in between.
    // After the migration the two never sync. Not before the panes are known (right after a
    // start they're empty, and every tab would look memberless).
    if (this.toMigrate && panes().length) {
      this.toMigrate = false;
      cx.spawn(async () => {
        const cur = shared(FLAGS);
        if (!(cur?.groups?.length)) {
          const leads = leadPanes(panes()), now = agents();
          const membersOf = (_space, tab) => {
            const here = now.filter((a) => a.tab === tab).map((a) => a.address);
            return here.length ? here : [leads.get(tab)?.terminal].filter(Boolean);
          };
          const next = migrate(shared("kitty.tabGroups"), membersOf, Date.now());
          if (next.groups.length) setShared(FLAGS, next);
        }
        localStorage.setItem("flagsMigrated", "1");
      });
    }
    const flagState = shared(FLAGS);
    const live = [...list.map((a) => a.address), ...all.map((k) => k.address)];
    this.flags = flagState ? pruneFlags(flagState, live, now) : {};
    if (flagState && this.flags !== flagState) cx.spawn(async () => {
      const cur = shared(FLAGS), next = pruneFlags(cur, live, Date.now());
      if (next !== cur) setShared(FLAGS, next);
    });
    // A tagged row: a bar in its first tag's color on its left edge.
    const flagBar = (g) => div().absolute().left(1).top(10).bottom(10).w(3).rounded(2).bg(hexOf(g.color));
    // Line 2 (rowmeta.js); tip: the whole folder and git branch (place.js), on hover.
    const metaLine = (meta, id, tip) => this.infoLine(t, meta, id, tip);
    // Line 3: the tags (empty without any, so every row is as tall).
    const tagLine = (address, id) => this.tagLine(t, address, id);
    // The hc name: its own, else the terminal it shows (refreshSubs keeps this.owns).
    const nameOf = (address) => hcName(all, address, this.owns?.[address]);
    // A kept sub-agent (one with a pane) is in agents() too: where a tree shows
    // it, it gets no row of its own, unless it's pinned.
    const nested = new Set(collapsed ? [] : list.flatMap((a) => this.tree(all, a.address).map((s) => s.t.address)));
    // Everyone, nested ones too, for the other mods (kitty.agents: toasts, the Session panel's cat).
    const everyone = list;
    list = list.filter((a) => a.pinned || !nested.has(a.address));
    const tabCounts = new Map();
    for (const a of list) tabCounts.set(a.tab, (tabCounts.get(a.tab) ?? 0) + 1);
    // A helper's done is its own row's news: it doesn't pull a working parent out of Working.
    const kidRank = (k) => { const s = kidStatus(k, this.listed); return RANK[s === "done" ? "idle" : s] ?? 0; };
    const urgency = new Map(list.map((a) => [a.address, Math.max(this.rank(a), ...this.tree(all, a.address).map((s) => kidRank(s.t)))]));
    const rankOf = (a) => urgency.get(a.address);
    list = [...list].sort((x, y) => rankOf(y) - rankOf(x) || this.since(y) - this.since(x) || y.seq - x.seq);
    const pinned = list.filter((a) => a.pinned);
    const rest = list.filter((a) => !a.pinned);
    list = [...pinned, ...rest];
    setAgentOrder(list.map((a) => a.address));

    const withKids = (a, i) => {
      if (a.loose) return [looseRow(a)];
      const subs = collapsed ? [] : this.tree(all, a.address);
      if (this.folded.has(a.address) || collapsed) return [row(a, i, subs)];
      const kids = treeRows(a.address, subs, this.claudeSubs).map((x) => x.kind === "kid"
        ? this.subRow(t, x.s, shown, true)
        : this.claudeSubRow(t, x.sub, x.last, Date.now(), x.lead));
      const fg = kids.length ? groupOf(this.flags, a.address) : null;
      if (!fg) return [row(a, i, subs), ...kids];
      // A flagged agent with sub-agents: one bar along it and all of them (a sub-agent
      // flagged on its own draws its bar over this one).
      // The bar last, so a highlighted (focused or hovered) row's background doesn't cover it.
      return [v_flex().flex_none().relative()
        .child(row(a, i, subs, false))
        .children(kids)
        .child(div().absolute().left(1).top(10).bottom(5).w(3).rounded(2).bg(hexOf(fg.color)))];
    };

    // The fold chevron; folded, the count too, colored by the most urgent one.
    const fold = (a, subs) => {
      const sts = subs.map((s) => kidStatus(s.t, this.listed));
      const top = sts.reduce((m, s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);
      const open = !this.folded.has(a.address);
      return div()
        .id(`fold-${a.address}`)
        .h(18)
        .px(3)
        .gap(3)
        .flex()
        .items_center()
        .rounded(4)
        .text_size(11)
        .text_color(open ? t.dim : (t[top] ?? t.dim))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          open ? this.folded.add(a.address) : this.folded.delete(a.address);
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none())
        .when(!open, (el) => el.child(String(subs.length)));
    };

    // A row reads "space \u00b7 detail": the detail is a tab someone named or the
    // agent's own title, never an automatic tab number unless two rows would
    // otherwise read the same.
    // Read the pane snapshot once: every host read copies the whole list into JS.
    const allPanes = panes();
    const leads = leadPanes(allPanes);
    // Where a pane's terminal is now: the folder's name on the row, the whole path on hover.
    const paneOf = new Map(allPanes.map((p) => [p.pane, p]));
    const homeDir = home();
    const where = (p) => placeName(p?.cwd, homeDir);
    const whereTip = (p) => placeTip(p?.cwd, p?.branch, homeDir);
    const tabs = new Map(spaces().flatMap(s => s.tabs).map(tab => [tab.id, tab]));
    // Tabs without an agent (a shell, a `flutter run`): a row each, so every tab can be reached
    // with the tab bar gone. Not in the narrow rail, and not settled (put away) tabs.
    const agentTabs = new Set(raw.map((a) => a.tab));
    const loose = collapsed ? [] : spaces().flatMap((sp) => sp.tabs
      .map((tb) => ({ tb, lead: leads.get(tb.id) ?? allPanes.find((p) => p.tab === tb.id) })) // a mod-only tab: its first pane
      .filter(({ tb, lead }) => !tb.settled && !agentTabs.has(tb.id) && lead && !nested.has(lead.terminal))
      .map(({ tb, lead }) => ({ loose: true, tab: tb, space: sp.id, space_name: sp.name, lead })));
    const looseRow = (x) => {
      const l = x.lead;
      const fg = l.terminal ? groupOf(this.flags, l.terminal) : null;
      const name = title(x.tab, l);
      const hc = l.terminal ? nameOf(l.terminal) : null;
      const label = /^\d+$/.test(name) ? (l.program?.name || l.mod || "Terminal") : name;
      const on = focused()?.tab === x.tab.id;
      const meta = metaText({ where: where(l), name: hc, slot: null, address: l.terminal ?? l.mod, ago: null });
      const icon = l.program?.icon
        ? (l.program.tint ? svg(l.program.icon).size(16).text_color(t.muted) : image(l.program.icon).size(16))
        : svg("mods/workspace-chrome/terminal.svg").size(16).text_color(t.muted);
      return h_flex().id(`loose-${x.tab.id}`).relative().px(8).h(60).flex_none().rounded(8).items_center().gap(10)
        .when(on, (el) => el.bg(t.selected)).cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click(() => run("pane.focus", { pane: l.pane }))
        .on_mouse_down("middle", (_e, cx) => { cx.stop_propagation(); run("tab.close", { id: x.tab.id }); })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.openAgentMenu(l.terminal ?? `tab:${x.tab.id}`); })
        .when(Boolean(fg), (el) => el.child(flagBar(fg)))
        .child(div().size(22).flex_none().flex().items_center().justify_center().child(icon))
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(div().truncate().text_color(on ? t.foreground : t.muted).child(label))
          .child(metaLine(meta, `loose-${x.tab.id}`, whereTip(l)))
          .child(tagLine(l.terminal, `loose-${x.tab.id}`)));
    };
    const labels = new Map(everyone.map(a => {
      const tab = tabs.get(a.tab);
      const many = tabCounts.get(a.tab) > 1;
      return [a.address, tab ? title(many ? { ...tab, named: false } : tab, many ? a : leads.get(a.tab)) : (a.title || a.program?.name || "")];
    }));
    const label = (a) => labels.get(a.address);
    const detail = new Map(list.map(a => [a.address, /^\d+$/.test(label(a)) ? null : label(a)]));
    const seen = {};
    for (const a of list) { const k = `${a.space_name}\u0000${detail.get(a.address) ?? ""}`; seen[k] = (seen[k] ?? 0) + 1; }
    for (const a of list) {
      if (detail.get(a.address) == null && seen[`${a.space_name}\u0000`] > 1) detail.set(a.address, label(a));
    }
    this.publish(everyone, label, (a) => where(paneOf.get(a.pane)), cx);
    this.noteClosed(everyone, label, cx);

    // ownBar: false when withKids draws the flag bar along the agent and its sub-agents.
    const row = (a, i, subs = [], ownBar = true) => {
      const pic = this.cat(a.address, 22, a.status === "working");
      const more = detail.get(a.address);
      if (collapsed) {
        return h_flex()
          .id(`ag-${a.address}`)
          .h(26)
          .mx(6)
          .px(2)
          .rounded(6)
          .flex_none()
          .items_center()
          .gap(4)
          .when(a.focused, (el) => el.bg(t.selected))
          .hover((s) => s.bg(t.hover))
          .on_click(() => run("pane.focus", { pane: a.pane }))
          .on_mouse_down("middle", (_e, cx) => { cx.stop_propagation(); run("pane.close", { pane: a.pane }); })
          .child(div().flex_1().min_w(0).whitespace_nowrap().text_right().text_color(a.focused ? t.foreground : t.muted).child(String(i + 1)))
          .child(h_flex().w(14).flex_none().items_center().justify_center().child(this.status(t, a, true)));
      }
      const when = this.since(a);
      const idle = a.status === "idle" && !a.focused;
      const isPinned = a.pinned;
      const pin = div()
        .id(`pin-${a.address}`)
        .flex_none()
        .p(2)
        .rounded(4)
        .text_color(t.dim)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(isPinned ? "Unpin" : "Pin to the top")
        .on_click((_e, cx) => {
          cx.stop_propagation();
          run("terminal.pin", { terminal: a.address, pinned: !isPinned });
          // The row moves away from under the pointer, and no hover-out comes.
          this.hovered = null;
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/${isPinned ? "pin-off" : "pin"}.svg`).size(13));
      // kitty: three lines. The task; under it, smaller: the folder it runs in now, the hc name,
      // the terminal (t141; vps/t7 on another machine), ⌘ slot and time since its last change;
      // then its tags.
      const p = paneOf.get(a.pane);
      const task = more ?? (/^\d+$/.test(label(a)) ? a.program?.name || label(a) : label(a));
      const un = isUnread(this.unread, a.address);
      const slot = this.slots?.[a.address];
      const meta = metaText({ where: where(p), name: nameOf(a.address), slot, address: a.address, ago: when ? duration(now - when) : null });
      const fg = groupOf(this.flags, a.address);
      return h_flex()
        .id(`ag-${a.address}`)
        .relative()
        .px(8)
        .h(60)
        .flex_none()
        .rounded(8)
        .items_center()
        .gap(10)
        .when(a.focused, (el) => el.bg(t.selected))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_hover((on, cx) => {
          if (on) this.hovered = a.address;
          else if (this.hovered === a.address) this.hovered = null;
          cx.notify();
        })
        .on_click(() => run("pane.focus", { pane: a.pane }))
        // Middle click closes the agent (its pane; the tab goes with its last pane), like a tab.
        .on_mouse_down("middle", (_e, cx) => { cx.stop_propagation(); run("pane.close", { pane: a.pane }); })
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          this.openAgentMenu(a.address);
        })
        .when(Boolean(pic), el => el.child(div().id(`agent-fold-${a.address}`)
          .when(subs.length > 0, el => el.on_click((_e, cx) => {
            cx.stop_propagation();
            this.folded.has(a.address) ? this.folded.delete(a.address) : this.folded.add(a.address);
            cx.notify();
          })).child(pic)))
        .when(Boolean(fg) && ownBar, (el) => el.child(flagBar(fg)))
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(div().truncate().text_color(idle && !un ? t.muted : t.foreground).when(un, (el) => el.font_semibold()).child(task))
          .child(metaLine(meta, `ag-${a.address}`, whereTip(p)))
          .child(tagLine(a.address, `ag-${a.address}`)))
        .when(subs.length > 0, el => el.child(fold(a, subs)))
        .when(this.hovered === a.address, el => el.child(pin))
        .when(un, (el) => el.child(div().size(8).rounded(4).flex_none().bg(UNREAD)))
        .child(this.status(t, a, !isPinned));
    };

    // Priority sections in list order (the list is sorted by urgency).
    const groups = pinned.length ? [{ id: "pinned", label: "Pinned", status: null, members: pinned }] : [];
    for (const a of rest) {
      const r = rankOf(a) || RANK.idle;
      const id = `sec-${r}`;
      if (groups.at(-1)?.id === id) groups.at(-1).members.push(a);
      else groups.push({ id, label: SECTION[r], status: SECTION_STATUS[r] ?? null, members: [a] });
    }
    // Tab-less rows go last, in Idle.
    for (const x of loose) {
      const id = `sec-${RANK.idle}`;
      let g = groups.find((g) => g.id === id);
      if (!g) groups.push(g = { id, label: SECTION[RANK.idle], status: null, members: [] });
      g.members.push(x);
    }

    // A section's header, with how many; it folds the section.
    const header = (g) => {
      const open = !this.folded.has(g.id);
      return h_flex()
        .id(g.id)
        .px(8)
        .pt(8)
        .h(30)
        .flex_none()
        .gap(6)
        .items_center()
        .text_size(11)
        .font_medium()
        .cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => {
          open ? this.folded.add(g.id) : this.folded.delete(g.id);
          cx.notify();
        })
        .child(div().truncate().text_color(t[g.status] ?? t.dim).child(g.label))
        .child(div().text_color(t.dim).child(String(g.members.length)))
        .child(div().flex_1())
        .when(!open, (el) => el
          .child(svg("mods/workspace-chrome/chevron-right.svg").size(11).flex_none().text_color(t.dim)));
    };
    const rows = collapsed
      ? list.flatMap(withKids)
      : groups.flatMap((g) => [header(g), ...(this.folded.has(g.id) ? [] : g.members.flatMap(withKids))]);

    return v_flex()
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .text_size(13)
      .when(!collapsed, (el) =>
        el.child(
          h_flex()
            .px(16)
            .h(41)
            .pt(14)
            .pb(5)
            .flex_none()
            .items_center()
            .justify_between()
            .child(div().text_size(11.5).font_medium().text_color(t.dim).child("Agents")),
        ),
      )
      .when(list.length === 0 && !collapsed, (el) =>
        el.child(div().px(12).text_size(12).text_color(t.dim).child("No agent status yet. Agents show up here when they report their status. Older versions and agents inside tmux may not.")),
      )
      .child(v_flex().id("ag-list").flex_1().min_h(0).px(collapsed ? 0 : 8).overflow_y_scrollbar().mode("always").children(rows))
      .when(collapsed, (el) =>
        el.child(
          h_flex()
            .h(28)
            .items_center()
            .justify_center()
            .child(
              div()
                .id("collapse")
                .text_size(13)
                .text_color(t.dim)
                .hover((s) => s.text_color(t.foreground))
                .on_click(toggleSidebar)
                .child("»"),
            ),
        ),
      );
  }
}
