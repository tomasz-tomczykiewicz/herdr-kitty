import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle, InputState, Input } from "gpui-base";
import { spaces, panes, agents, focused, run, openOverlay, closeOverlay, theme, window, shared, setShared, layout, settings, props } from "herdr";
// The menu the agents sidebar shows too: edit kitty-agents/menu.js and copy it here.
import { menuItems, runItem, menuHeight } from "./menu.js";
import { seenStatus, isUnread } from "./unread.js";
import { COLORS, hexOf, addToNewGroup, addToGroup, removeFromGroup, renameGroup, recolorGroup, toggleCollapsed, ungroup, prune, layoutBar, moveIndex, normalizeMove, groupMoves, tabMove, liveTarget } from "./groups.js";

// kitty: Chrome-style tab groups (see groups.js), kept per space in shared state.
const GROUPS = "kitty.tabGroups";
const groupsState = () => shared(GROUPS) ?? {};
const tabsOf = (spaceId) => spaces().find((s) => s.id === spaceId)?.tabs ?? [];
// What the shared right-click menu acts on: the tab and the agents in it.
const menuTarget = (tab, space) => ({ agents: agents().filter((a) => a.tab === tab).map((a) => ({ address: a.address, pinned: a.pinned, status: a.status, seq: a.seq })), tab, space });
// A tab's dot: blocked, or done until every finished agent in it was marked read (menu.js);
// otherwise "unread" when a terminal in it is marked unread (the agents sidebar's blue dot).
const UNREAD_DOT = "#3b82f6";
const tabStatus = (tab) => {
  let st = tab.status;
  if (st === "done") {
    const seen = shared("kitty.readDone") ?? {};
    st = agents().some((a) => a.tab === tab.id && seenStatus(a, seen) === "done") ? "done" : null;
  }
  if (st === "blocked" || st === "done") return st;
  const unread = shared("kitty.unread") ?? {};
  return panes().some((p) => p.tab === tab.id && isUnread(unread, p.terminal)) ? "unread" : st;
};
const groupName = (g) => g?.name || "";
// Dark text reads on all of Chrome's light group colors.
const ON_COLOR = "#202124";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Same as the agents mod: drops a status glyph, keeps a leading bracket or quote.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

// A tab Herdr named (unnamed, or after its program) follows its agent's live
// title, as the agents list does; a name the person gave stays.
function label(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

export default class Tabs extends View {
  init(_props, cx) {
    // Popups this mod serves for itself (tab menu, group menu, group name).
    const p = props() ?? {};
    if (p.groupName) {
      const sp = groupsState()[p.groupName.space];
      const current = sp?.groups?.find((g) => g.id === p.groupName.group)?.name ?? "";
      this.input = InputState.new({ placeholder: "Name this group", value: current });
      if (current) this.input.set_selected_range({ start: 0, end: current.length });
      this.input.on("submit", () => this.saveName());
      this.input.focus();
      cx.timer.after(300, () => this.input.focus());
      this.handle = cx.focus_handle();
      return;
    }
    if (p.tabMenu || p.groupMenu) return;
    this.drag = null; // { kind: "tab" | "group", id, x, moved } while the mouse is down on a tab or a group label
    this.scroll = ScrollHandle.new();
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    if (!this.panels || typeof this.panels !== "object" || Array.isArray(this.panels)) this.panels = {};
    this.swipe = { acc: 0, steps: 0, at: 0, last: 0 };
  }

  // One tab per wheel notch. A touchpad or smooth-scrolling mouse sends many
  // small events per gesture: a short swipe or one smoothed notch (about
  // 25 px) switches one tab, a longer swipe keeps going a tab per 60 px, at
  // most one every 100 ms so each shows.
  wheel(e) {
    if (e.delta_lines) {
      if (e.delta_lines.y) run(e.delta_lines.y > 0 ? "tab.prev" : "tab.next");
      return;
    }
    const s = this.swipe, now = Date.now();
    // Phases often arrive only as moves (a macOS touchpad included): a pause
    // or a turn starts a new gesture.
    if (e.touch_phase === "started" || now - s.at > 250 || e.delta.y * s.acc < 0) Object.assign(s, { acc: 0, steps: 0 });
    s.at = now;
    s.acc += e.delta.y;
    const need = s.steps ? 60 : 20;
    if (Math.abs(s.acc) < need || now - s.last < 100) return;
    s.acc -= Math.sign(s.acc) * need;
    s.steps++;
    s.last = now;
    run(e.delta.y > 0 ? "tab.prev" : "tab.next");
  }

  // The side panel is remembered per space: switching shows that space's choice
  // (closed if it never had one), and opening or closing it records it.
  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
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
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  // --- tab groups: popups ------------------------------------------------

  menuItem(t, id, label, action, opts = {}) {
    return h_flex().id(id).h(30).px(8).gap(9).rounded(7).items_center().flex_none()
      .text_color(opts.danger ? "#f85149" : t.foreground).hover((el) => el.bg(t.hover)).cursor_pointer()
      .on_click(action)
      .child(div().size(10).flex_none().rounded(5).bg(opts.dot ?? "#00000000"))
      .child(div().flex_1().min_w(0).truncate().child(label));
  }

  separator(t) {
    return div().h(1).my(4).mx(4).flex_none().bg(t.border);
  }

  // Puts tabId next to the rest of its group, so Ctrl+Tab order matches the bar.
  moveNextToGroup(state, spaceId, tabId) {
    const index = moveIndex(tabsOf(spaceId), state[spaceId], tabId);
    if (index != null) run("tab.move", { id: tabId, index });
  }

  openNameEditor(spaceId, groupId) {
    openOverlay({ mod: "kitty-tabs", kind: "dialog", width: 340, height: 170, props: { groupName: { space: spaceId, group: groupId } } });
  }

  tabMenu(t, { tab, space }) {
    const state = groupsState();
    const sp = state[space] ?? { groups: [], tabs: {} };
    const mine = sp.tabs?.[tab];
    const close = () => closeOverlay(props().overlay); // last: closing first would cancel the rest
    const others = (sp.groups ?? []).filter((g) => g.id !== mine);
    const target = menuTarget(tab, space);
    const api = { run, shared, setShared, focusedTerminal: () => focused()?.terminal ?? null, now: () => Date.now() };
    return v_flex().w_full().p(5).bg(t.popover).text_size(12.8)
      .children(menuItems(target, shared("kitty.unread"), shared("kitty.readDone")).map((item) => item.sep
        ? this.separator(t)
        : this.menuItem(t, `tm-${item.id}`, item.label, () => { runItem(item.id, target, api); close(); })))
      .child(this.separator(t))
      .child(this.menuItem(t, "tm-newgroup", "Add to new group", () => {
        const r = addToNewGroup(state, space, tab, Date.now());
        setShared(GROUPS, r.state);
        this.moveNextToGroup(r.state, space, tab);
        this.openNameEditor(space, r.groupId);
        close();
      }))
      .children(others.map((g) => this.menuItem(t, `tm-add-${g.id}`, groupName(g) ? `Add to ${groupName(g)}` : "Add to group", () => {
        const next = addToGroup(state, space, tab, g.id);
        setShared(GROUPS, next);
        this.moveNextToGroup(next, space, tab);
        close();
      }, { dot: hexOf(g.color) })))
      .when(Boolean(mine), (el) => el.child(this.menuItem(t, "tm-remove", "Remove from group", () => {
        setShared(GROUPS, removeFromGroup(state, space, tab));
        close();
      })));
  }

  groupMenu(t, { space, group }, cx) {
    const state = groupsState();
    const sp = state[space] ?? { groups: [], tabs: {} };
    const g = (sp.groups ?? []).find((x) => x.id === group);
    if (!g) return div();
    const members = Object.keys(sp.tabs ?? {}).filter((id) => sp.tabs[id] === group);
    const close = () => closeOverlay(props().overlay);
    return v_flex().w_full().p(5).bg(t.popover).text_size(12.8)
      .child(this.menuItem(t, "gm-rename", "Rename group", () => { this.openNameEditor(space, group); close(); }, { dot: hexOf(g.color) }))
      .child(h_flex().px(8).py(6).gap(7).flex_none().children(COLORS.map((c) =>
        div().id(`gm-color-${c.id}`).size(18).rounded(9).bg(c.hex).cursor_pointer()
          .border_2().border_color(c.id === g.color ? t.foreground : "#00000000")
          .on_click(() => { setShared(GROUPS, recolorGroup(state, space, group, c.id)); close(); }))))
      .child(this.separator(t))
      .child(this.menuItem(t, "gm-ungroup", "Ungroup", () => { setShared(GROUPS, ungroup(state, space, group)); close(); }))
      .child(this.menuItem(t, "gm-close", this.confirmClose ? `Close ${members.length} ${members.length === 1 ? "tab" : "tabs"}?` : "Close group", (_e, ecx) => {
        if (!this.confirmClose) { this.confirmClose = true; ecx.notify(); return; }
        for (const id of members) run("tab.close", { id, confirmed: true });
        close();
      }, { danger: Boolean(this.confirmClose) }));
  }

  saveName() {
    const p = props().groupName;
    setShared(GROUPS, renameGroup(groupsState(), p.space, p.group, this.input.value()));
    closeOverlay(props().overlay);
  }

  nameEditor(t) {
    const button = (id, text, primary, action) => h_flex().id(id).h(30).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .hover((s) => s.opacity(0.88)).on_click(action).child(text);
    return v_flex().id("group-name").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); } })
      .w_full().p(16).gap(12).bg(t.popover).text_color(t.foreground)
      .child(div().text_size(14).font_semibold().child("Group name"))
      .child(Input.new(this.input).h(34).px(10).rounded(8).border_1().border_color(t.accent ?? t.input).bg(t.background).text_size(12.8).text_color(t.foreground))
      .child(h_flex().gap(8).justify_end()
        .child(button("gn-cancel", "Cancel", false, () => closeOverlay(props().overlay)))
        .child(button("gn-save", "Save", true, () => this.saveName())));
  }

  render(cx) {
    const t = theme();
    const p = props() ?? {};
    if (p.tabMenu) return this.tabMenu(t, p.tabMenu);
    if (p.groupMenu) return this.groupMenu(t, p.groupMenu, cx);
    if (p.groupName) return this.nameEditor(t);
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    // kitty: groups. Forget closed tabs (and emptied groups), then lay the bar out.
    const allGroups = groupsState();
    if (space) {
      const ids = shown.map((x) => x.id);
      // Recomputed when it runs, so a change made in between isn't overwritten.
      if (prune(allGroups, space.id, ids) !== allGroups) cx.spawn(async () => {
        const cur = groupsState(), next = prune(cur, space.id, ids);
        if (next !== cur) setShared(GROUPS, next);
      });
      // Keep the real order (Ctrl+Tab, drag) in step with the bar: one move per render,
      // never the same move twice within 2 s, so it can't fight a drag or loop.
      const move = this.drag?.moved ? null : normalizeMove(shown, allGroups[space.id]);
      const key = move && `${move.id}@${move.index}`;
      if (move && !(this.lastMove?.key === key && Date.now() - this.lastMove.at < 2000)) {
        this.lastMove = { key, at: Date.now() };
        cx.spawn(async () => run("tab.move", move));
      }
    }
    const spaceGroups = space ? allGroups[space.id] : null;
    const items = layoutBar(shown, spaceGroups);
    const active = items.findIndex((x) => x.kind === "tab" && x.tab.active);
    const selected = items[active]?.tab?.id;
    // Folding a group shortens the bar: start over from the left, then bring the active tab in.
    const shape = items.map((x) => (x.kind === "chip" ? `g:${x.group.id}` : x.tab.id)).join(",");
    if (this.shape !== undefined && shape !== this.shape) {
      this.scroll.scroll_to_item(0);
      if (active >= 0) this.scroll.scroll_to_item(active);
    }
    this.shape = shape;
    if (selected !== this.selected || active !== this.selectedIndex) {
      this.selected = selected;
      this.selectedIndex = active;
      if (active >= 0) this.scroll.scroll_to_item(active);
    }
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, label, action) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(action).child(label);
    // Dragging, Chrome style: the picked tab (or a group's label with its tabs) follows the
    // pointer on top of the bar; its place in the bar is an empty slot that moves live once
    // the pointer passes the middle of a neighbor (liveTarget).
    const keyOf = (x) => (x.kind === "chip" ? `g:${x.group.id}` : `t:${x.tab.id}`);
    const keys = items.map(keyOf);
    const d = this.drag;
    const inUnit = (x) => Boolean(d) && (d.kind === "tab"
      ? x.kind === "tab" && x.tab.id === d.id
      : (x.kind === "chip" ? x.group.id === d.id : x.group?.id === d.id));
    const unitKeys = d ? items.filter(inUnit).map(keyOf) : [];
    const firstOf = (groupId) => shown.find((x) => spaceGroups?.tabs?.[x.id] === groupId)?.id ?? null;
    const press = (kind, id, e) => {
      this.drag = { kind, id, x: e.position.x, grab: e.local_position?.x ?? 0, top: e.bounds?.y ?? null, moved: false, waitShape: null, waitAt: 0 };
    };
    // The dragged unit takes the target's place now (a tab pulled out of its group leaves it).
    const step = (targetKey) => {
      const dd = this.drag;
      const targetId = targetKey.startsWith("g:") ? firstOf(targetKey.slice(2)) : targetKey.slice(2);
      if (!targetId) return;
      if (dd.kind === "group") {
        const moves = groupMoves(shown, spaceGroups, dd.id, targetId);
        if (!moves.length) return;
        for (const m of moves) run("tab.move", m);
      } else {
        const r = tabMove(shown, spaceGroups, dd.id, targetId);
        if (!r) return;
        if (r.leave) setShared(GROUPS, removeFromGroup(groupsState(), space.id, dd.id));
        run("tab.move", r.move);
      }
      dd.waitShape = shape; dd.waitAt = Date.now();
    };
    const hover = (key) => (e, cx) => {
      const dd = this.drag;
      if (!dd) return;
      if (!dd.moved && Math.abs(e.position.x - dd.x) > 4) { dd.moved = true; cx.notify(); }
      if (!dd.moved) return;
      // One move at a time: wait until the last one shows in the bar.
      if (dd.waitShape === shape && Date.now() - dd.waitAt < 600) return;
      const b = e.bounds;
      const target = b && b.width > 0 ? liveTarget(keys, unitKeys, key, (e.position.x - b.x) / b.width) : null;
      if (target) step(target);
    };
    const end = (cx) => { this.drag = null; this.pointer = null; cx.notify(); };
    // The dragged unit's place in the bar: an empty slot of the same size.
    const slot = (el, x) => el.when(Boolean(d?.moved) && inUnit(x), (el) => el.opacity(0.15));
    // What follows the pointer: a copy of the tab, or of the group's label with its tab count.
    const ghost = () => {
      const dd = this.drag, rb = this.rootB;
      if (!dd?.moved || !this.pointer || !rb) return null;
      const left = this.pointer.x - dd.grab - rb.x;
      const top = (dd.top ?? rb.y + 6) - rb.y - 3;
      if (dd.kind === "tab") {
        const c = shown.find((x) => x.id === dd.id);
        if (!c) return null;
        const lead = panes().find(p => p.tab === c.id && p.program?.agent) ?? panes().find(p => p.tab === c.id);
        const program = lead?.program;
        return div().absolute().left(left).top(top).child(h_flex().h(29).px(10).gap(7).rounded(7).items_center().text_size(12.8)
          .bg(t.raised).border(1).border_color(t.border).text_color(t.foreground).shadow_lg()
          .when(Boolean(program?.icon), el => el.child(program.tint ? svg(program.icon).size(14).text_color(t.muted) : image(program.icon).size(14)))
          .child(div().max_w(170).truncate().child(label(c, lead))));
      }
      const g = spaceGroups?.groups?.find((x) => x.id === dd.id);
      if (!g) return null;
      const n = shown.filter((x) => spaceGroups.tabs[x.id] === g.id).length;
      return div().absolute().left(left).top(top).child(h_flex().h(22).px(8).gap(5).rounded(6).items_center()
        .bg(hexOf(g.color)).text_color(ON_COLOR).text_size(12).font_semibold().shadow_lg()
        .when(Boolean(g.name), el => el.child(div().max_w(140).truncate().child(g.name)))
        .child(div().text_size(11).opacity(0.75).child(`${n} ${n === 1 ? "tab" : "tabs"}`)));
    };
    // pos: place among the bar's items (for scrolling and drop lines).
    const item = (c, pos, group) => {
      const x = { kind: "tab", tab: c, group };
      const lead = panes().find(p => p.tab === c.id && p.program?.agent) ?? panes().find(p => p.tab === c.id);
      const program = lead?.program;
      const name = label(c, lead);
      return h_flex().id(`tab-${c.id}`).h(29).px(10).gap(7).rounded(7).items_center().flex_none().text_size(12.8)
        // A rename or status dot on this or an earlier tab can push the active one out.
        .when(pos <= active, el => el.on_size_change((_size, cx) => { this.scroll.scroll_to_item(active); cx.notify(); }))
        .border(1).border_color(c.active ? t.border : t.chrome).bg(c.active ? t.raised : t.chrome).text_color(c.active ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover))
        .relative()
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); press("tab", c.id, e); if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_move(hover(`t:${c.id}`))
        .on_mouse_up("left", (_e, cx) => {
          if (!this.drag?.moved) run("tab.select", { id: c.id });
          end(cx);
        })
        // Middle click closes the tab, like in a browser.
        .on_mouse_down("middle", (_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); })
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          const n = (spaceGroups?.groups ?? []).filter((g) => g.id !== spaceGroups?.tabs?.[c.id]).length + (spaceGroups?.tabs?.[c.id] ? 1 : 0);
          const common = menuHeight(menuItems(menuTarget(c.id, space.id), shared("kitty.unread"), shared("kitty.readDone")));
          openOverlay({ mod: "kitty-tabs", kind: "popup", width: 220, height: common + 9 + 30 * (1 + n), props: { tabMenu: { tab: c.id, space: space.id } } });
        })
        // A tab in a group carries the group's color underneath, like Chrome.
        .when(Boolean(group), el => el.child(div().absolute().left(6).right(6).bottom(-1).h(2).rounded(1).bg(hexOf(group.color))))
        .map((el) => slot(el, x))
        .when(Boolean(program?.icon), el => el.child(program.tint ? svg(program.icon).size(14).text_color(t.muted) : image(program.icon).size(14)))
        .child(div().max_w(170).truncate().child(c.zoomed ? `${name} Z` : name))
        .when(c.status === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
        .when(["blocked", "done", "unread"].includes(tabStatus(c)), el => el.child(div().size(6).rounded(3).bg(tabStatus(c) === "unread" ? UNREAD_DOT : t[c.status])))
        .when(c.active, el => el.child(div().id(`close-${c.id}`).text_color(t.dim).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/pane/close.svg").size(12))));
    };
    // A group's label: click folds or unfolds it, right click edits it.
    const chip = (x, pos) => {
      const { group: g, count, status } = x;
      return h_flex().id(`grp-${g.id}`).relative().h(22).px(8).gap(5).rounded(6).items_center().flex_none()
        .bg(hexOf(g.color)).text_color(ON_COLOR).text_size(12).font_semibold().cursor_pointer()
        .hover(s => s.opacity(0.85))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); press("group", g.id, e); })
        .on_mouse_move(hover(`g:${g.id}`))
        // A click folds or unfolds; dragging moves the whole group.
        .on_mouse_up("left", (_e, cx) => {
          const dd = this.drag;
          if (dd?.kind === "group" && dd.id === g.id && !dd.moved) setShared(GROUPS, toggleCollapsed(groupsState(), space.id, g.id));
          end(cx);
        })
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          openOverlay({ mod: "kitty-tabs", kind: "popup", width: 236, height: 10 + 9 + 30 * 3 + 30, props: { groupMenu: { space: space.id, group: g.id } } });
        })
        .when(Boolean(g.name), el => el.child(div().max_w(140).truncate().child(g.name)))
        .when(g.collapsed || !g.name, el => el.child(div().text_size(11).opacity(0.75).child(String(count))))
        .when(g.collapsed && status === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(11).flex_none().text_color(ON_COLOR).spin(900)))
        .when(g.collapsed && (status === "blocked" || status === "done"), el => el.child(div().size(7).rounded(4).bg(t[status]).border_1().border_color(ON_COLOR)))
        .map((el) => slot(el, x));
    };
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    // kitty: the Session, Simulator and Minesweeper panels are always offered, next to the shipped ones.
    const enabled = [...(shared("workspace.panels") ?? ["files", "changes"]), "session", "simulator", "mines"];
    this.syncPanel(space, panel, body, enabled);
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
    return h_flex().id("tab-bar").size_full().min_w(0).px(10).pl(lightsPadding).gap(3).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .relative()
      .on_mouse_up("left", (_e, cx) => { if (this.drag) end(cx); })
      // Released outside the bar can't be seen from here: leaving the bar drops the drag.
      .on_hover((hovered, cx) => { if (!hovered && this.drag) end(cx); })
      // The pointer, for the copy that follows it.
      .on_mouse_move((e, cx) => {
        if (!this.drag) return;
        this.rootB = e.bounds;
        if (this.drag.moved) { this.pointer = { x: e.position.x }; cx.notify(); }
      })
      .on_scroll_wheel(e => this.wheel(e))
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(3).overflow_x_scrollbar().track_scroll(this.scroll)
        .on_size_change((_size, cx) => { if (active >= 0) { this.scroll.scroll_to_item(active); cx.notify(); } })
        .children(items.map((x, pos) => (x.kind === "chip" ? chip(x, pos) : item(x.tab, pos, x.group)))))
      .child(button("tab-new", "+", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))
      .when(enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))
      .when(enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")))
      .child(panelButton("session", "Session", "mods/kitty-tabs/session.svg"))
      .child(panelButton("simulator", "Apple Simulator", "mods/kitty-tabs/simulator.svg"))
      .child(panelButton("mines", "Minesweeper", "mods/kitty-tabs/mines.svg"))
      .when(w?.buttons, el => el.child(button("minimize", w.platform === "windows" ? svg("mods/kitty-tabs/win-min.svg").size(16) : "−", () => run("window.minimize")))
        .child(button("maximize", w.platform === "windows" ? svg(`mods/kitty-tabs/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
        .child(button("close-window", w.platform === "windows" ? svg("mods/kitty-tabs/win-close.svg").size(16) : svg("mods/pane/close.svg").size(13), () => run("window.close"))))
      // Last child, so the dragged copy is drawn over the tabs.
      .map((el) => { const gh = ghost(); return gh ? el.child(gh) : el; });
  }
}
