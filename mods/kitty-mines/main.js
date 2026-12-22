// "Minesweeper" panel. The rules live in mines.js; here are the board, the clock and what is kept:
// one unfinished game per level and the best times (localStorage).
//
// The clock runs only while the panel can be seen, so a game waits when you go back to work.
//
// Animations are native: an element is drawn once at its start (`go` false), and FRAME ms later at
// its end, with a transition in between. The script draws only those two states and the clean-up.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { layout, theme, checking, settings, window } from "herdr";
import { LEVELS, newGame, neighbours, numbers, press, toggleFlag, minesLeft, over, restore, advance, clock, cellSize, cellAt } from "./mines.js";
import { palette, wave, sparks, confetti } from "./fx.js";

const NUMBERS = [null, "ansi4", "ansi2", "ansi1", "ansi5", "ansi3", "ansi6", "foreground", "muted"]; // theme colors, 1 to 8
const FRAME = 30; // long enough for the start to reach the screen
const TILE = 240, TRAY = 6; // ms a tile takes to go; the board's frame
const PARTY = 3400;
// What the board is drawn with, and how it is called. Kitty mode only changes the look.
const SKINS = {
  plain: { flag: "flag", mine: "mine", mines: "mines", left: "Mines left", hint: "Right click: flag. Click a number: open around it.", lost: "Boom! Click the cat to try again." },
  kitty: { flag: "fish", mine: "cat-hiss", mines: "sleeping cats", left: "Cats left", hint: "Right click: fish. Click a paw: open around it.", lost: "Hiss! You woke a cat. Click yours to try again." },
};
const art = (name) => `mods/kitty-mines/${name}.svg`;

const load = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const save = (key, value) => { try { localStorage.setItem(key, value); } catch { /* the game goes on, unsaved */ } };

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

function shown() {
  const root = layout(), panel = find(root, "panel");
  return Boolean(panel && !panel.hidden && find(root, "panel-body")?.active === "mines" && window()?.visible !== false);
}

export default class Mines extends View {
  init(_props, cx) {
    const level = load("level");
    this.kitty = load("kitty") === "1";
    this.size = { width: 0, height: 0 }; // room for the board
    this.last = null; // when the clock last moved; null while it stands
    this.down = null; // the cell the button went down on
    this.held = new Set(); // the closed cells it presses in
    this.fx = 0; // numbers the animations, so each one is a new element
    this.calm();
    this.record = false; // this win is the best time
    this.pick(LEVELS.some((l) => l.id === level) ? level : "easy");
    if (checking()) return;
    cx.timer.every(1000, (cx) => this.tick(cx));
  }

  // --- animations -------------------------------------------------------------

  calm() {
    this.waves = []; // { id, go, cells: Map(cell → delay) }: tiles still going away
    this.drops = new Map(); // cell → { id, go }: flags landing
    this.boom = null; // { id, go, at, sparks }
    this.party = null; // { id, go, paper }
    this.deal = null; // { id, go }: a new board coming in, row by row
    this.shake = 0;
  }

  // Shows `state` at its start, then lets it go, then calls `done` when it is over.
  animate(cx, state, ms, done) {
    Object.assign(state, { id: ++this.fx, go: false });
    cx.timer.after(FRAME, (cx) => { state.go = true; cx.notify(); });
    cx.timer.after(FRAME + ms, (cx) => { done(); cx.notify(); });
    return state;
  }

  sweep(cx, cells, origin, step, cap) {
    if (!cells.length) return;
    const w = { cells: wave(this.game, cells, origin, step, cap) };
    this.waves.push(this.animate(cx, w, Math.max(...w.cells.values()) + TILE + 60, () => { this.waves = this.waves.filter((x) => x !== w); }));
  }

  // What a move looks like; `was` is the game before it, `at` the cell pressed.
  show(was, at, cx) {
    const g = this.game, all = g.open.map((_, i) => i);
    if (g.status === "lost") {
      this.sweep(cx, all.filter((i) => !was.open[i] && (g.open[i] || (g.mine[i] && !g.flag[i]))), g.hit, 55, 900);
      const boom = this.animate(cx, { at: g.hit, sparks: sparks(22, 95) }, 950, () => { if (this.boom === boom) this.boom = null; });
      this.boom = boom;
      this.shake = 9;
      cx.timer.after(70, (cx) => { this.shake = 0; cx.notify(); });
    } else if (g.status === "won") {
      this.sweep(cx, all.filter((i) => !was.open[i]), at, 45, 900);
      const party = this.animate(cx, { paper: confetti(64, this.size.width + 24, this.size.height + 230) }, PARTY, () => { if (this.party === party) this.party = null; });
      this.party = party;
    } else {
      this.sweep(cx, all.filter((i) => g.open[i] && !was.open[i]), at, 32, 600);
      if (g.flag[at] && !was.flag[at]) {
        const drop = this.animate(cx, {}, 600, () => { if (this.drops.get(at) === drop) this.drops.delete(at); });
        this.drops.set(at, drop);
      }
    }
  }

  dealIn(cx) {
    this.calm();
    const deal = this.animate(cx, {}, this.game.rows * 20 + 300, () => { if (this.deal === deal) this.deal = null; });
    this.deal = deal;
  }

  // --- the game -----------------------------------------------------------------

  pick(level) {
    this.level = level;
    this.game = restore(load(`game.${level}`), level) ?? newGame(level);
    this.last = null;
    this.record = false;
  }

  best(level = this.level) {
    const ms = Number(load(`best.${level}`));
    return ms > 0 ? ms : null;
  }

  keep() {
    save(`game.${this.level}`, JSON.stringify(this.game));
  }

  // Adds the time since the last look at the clock.
  wind(run) {
    const now = Date.now();
    this.game = { ...this.game, elapsed: advance(this.game.elapsed, this.last, now) };
    this.last = run ? now : null;
  }

  tick(cx) {
    if (this.game.status !== "playing") return;
    if (shown()) { this.wind(true); cx.notify(); }
    else if (this.last != null) { this.last = null; this.keep(); }
  }

  close() {
    if (this.game.status === "playing") this.keep();
  }

  play(next, at, cx) {
    if (next === this.game) return;
    const was = this.game;
    this.game = next;
    if (next.status === "playing" || over(next)) this.wind(!over(next));
    if (next.status === "won") {
      const best = this.best();
      this.record = best == null || this.game.elapsed < best;
      if (this.record) save(`best.${this.level}`, String(Math.max(1, this.game.elapsed)));
    }
    this.keep();
    this.show(was, at, cx);
    cx.notify();
  }

  choose(level, cx) {
    if (level === this.level) return;
    if (this.game.status === "playing") { this.wind(false); this.keep(); }
    save("level", level);
    this.pick(level);
    this.dealIn(cx);
    cx.notify();
  }

  get skin() { return this.kitty ? SKINS.kitty : SKINS.plain; }

  setKitty(on, cx) {
    this.kitty = on;
    save("kitty", on ? "1" : "0");
    cx.notify();
  }

  restart(cx) {
    this.game = newGame(this.level);
    this.last = null;
    this.record = false;
    this.keep();
    this.dealIn(cx);
    cx.notify();
  }

  // --- look -----------------------------------------------------------------

  button(t, id, label, onClick) {
    return div().id(id).flex_none().h(24).px(9).flex().items_center().rounded(6).text_size(11.5).font_medium()
      .bg(t.background).text_color(t.foreground).border_1().border_color(t.border)
      .cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => onClick(cx)).child(label);
  }

  // Kitty mode's switch.
  kittySwitch(t) {
    const on = this.kitty;
    return h_flex().id("mines-kitty").flex_none().h(24).px(7).gap(6).items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover))
      .tooltip(on ? "Kitty mode is on: cats, fish and paws" : "Kitty mode: cats for mines, fish for flags, paws for numbers")
      .on_click((_e, cx) => this.setKitty(!this.kitty, cx))
      .child(div().text_size(11.5).font_medium().text_color(on ? t.foreground : t.muted).child("Kitty"))
      .child(div().relative().flex_none().w(28).h(16).rounded(8).bg(on ? t.accent : t.border)
        .child(div().id("mines-kitty-knob").absolute().top(2).left(on ? 14 : 2).size(12).rounded(6).bg(t.background)
          .spring("left", { response: 220, damping: 0.6 })));
  }

  levels(t) {
    return h_flex().flex_none().p(2).gap(2).rounded(8).bg(t.raised)
      .children(LEVELS.map((l) => {
        const on = l.id === this.level;
        return div().id(`level-${l.id}`).flex_1().h(24).flex().items_center().justify_center().rounded(6).text_size(12)
          .text_color(on ? t.foreground : t.muted).cursor_pointer()
          .when(on, (el) => el.bg(t.background).font_medium()).when(!on, (el) => el.hover((s) => s.bg(t.hover)))
          .tooltip(`${l.cols} × ${l.rows}, ${l.mines} ${this.skin.mines}`)
          .on_click((_e, cx) => this.choose(l.id, cx)).child(l.name);
      }));
  }

  colors(t) {
    const key = t.background + t.accent + t.ansi2 + t.blocked;
    if (this.colorsFor !== key) { this.colorsFor = key; this.pal = palette(t); }
    return this.pal;
  }

  number(t, icon, value, tip) {
    return h_flex().id(`mines-${tip}`).w(92).flex_none().gap(7).items_center().tooltip(tip)
      .child(icon).child(div().text_size(20).font_bold().text_color(t.foreground).child(value));
  }

  // The cat: watches you play, and starts a new game when clicked.
  cat(t, g) {
    const mood = g.status === "won" ? "cool" : g.status === "lost" ? "dead" : this.held.size ? "ooh" : "smile";
    return div().id("mines-cat").flex_none().size(56).rounded(16).flex().items_center().justify_center()
      .bg(t.background).border_1().border_color(t.border).cursor_pointer().hover((s) => s.bg(t.hover)).tooltip("New game")
      .on_click((_e, cx) => this.restart(cx))
      .child(div().id(this.party ? "cat-hop" : "cat").relative().size(42)
        .when(Boolean(this.party), (el) => el.loop("top", { from: 2, to: -6, period: 420 }))
        .when(!this.party, (el) => el.top(mood === "dead" ? 4 : mood === "ooh" ? 2 : 0).spring("top", { response: 220, damping: 0.4 }))
        .child(image(art(`cat-${mood}`)).size(42)));
  }

  scoreboard(t, g, p) {
    const safe = g.cols * g.rows - g.mines, open = g.open.reduce((a, b) => a + b, 0) - (g.status === "lost" ? 1 : 0);
    const width = Math.max(0, this.size.width - 24);
    const icon = (name) => svg(art(name)).size(18).flex_none().text_color(t.muted);
    return v_flex().flex_none().p(12).gap(10).rounded(14).bg(p.tray).border_1().border_color(p.line)
      .child(h_flex().items_center().justify_between()
        .child(this.number(t, image(art(this.skin.flag)).size(20).flex_none(), String(minesLeft(g)), this.skin.left))
        .child(this.cat(t, g))
        .child(this.number(t, icon("clock"), clock(g.elapsed), "Time").justify_end()))
      // How much of the board is open.
      .child(div().w(width).h(5).rounded(3).bg(p.line).overflow_hidden()
        .child(div().id("mines-progress").h(5).rounded(3).bg(g.status === "won" ? t.ansi2 : g.status === "lost" ? t.blocked : t.accent)
          .w(Math.round(width * Math.max(0, Math.min(1, open / safe)))).transition("width", { duration: 450, easing: "ease-out" })));
  }

  // A tile on its way out: shrinks to its center when its turn comes.
  leaving(w, i, face, s) {
    const ease = { duration: TILE, delay: w.cells.get(i), easing: "ease-in" };
    const el = div().id(`w${w.id}-${i}`).absolute().rounded(5).bg(face).opacity(w.go ? 0 : 1).transition("opacity", ease);
    if (w.cells.size > 160) return el.left(0).top(0).size(s); // a big area only fades: cheaper to draw
    const end = Math.round(s / 2);
    return el.left(w.go ? end : 0).top(w.go ? end : 0).w(w.go ? 0 : s).h(w.go ? 0 : s)
      .transition("left", ease).transition("top", ease).transition("width", ease).transition("height", ease);
  }

  // What a row shows: cells, and one spacer for each run of open cells with nothing to draw.
  // Hard has 480 of them, so a plain tile gets as few calls as it can.
  row(t, g, y, side, p) {
    const out = [], lost = g.status === "lost", counts = numbers(g), s = side - 1;
    const mark = Math.round(side * 0.82), size = Math.round(side * 0.64), paw = Math.round(side * 0.9), done = over(g), skin = this.skin, kitty = this.kitty;
    const tiles = (g.status === "won" ? p.won : p.tiles).map((c) => ({ ...c, lit: (h) => h.bg(c.hover) }));
    const held = this.held.size ? this.held : null, waves = this.waves.length ? this.waves : null;
    const box = () => div().size(s).rounded(5).flex().items_center().justify_center();
    let blank = 0;
    for (let x = 0, i = y * g.cols; x < g.cols; x++, i++) {
      const open = g.open[i], mine = g.mine[i], w = waves?.find((v) => v.cells.has(i));
      if (open && !w && !mine && counts[i] === 0) { blank++; continue; }
      if (blank) { out.push(div().w(blank * side - 1)); blank = 0; }
      const shade = (x + y) % 2;
      let el;
      if (mine && (open || (lost && !g.flag[i]))) {
        el = box().bg(g.hit === i ? t.blocked : p.mine).child(image(art(skin.mine)).size(mark));
      } else if (open) {
        el = box();
        if (counts[i] && kitty) el.child(svg(art(`paw-${counts[i]}`)).size(paw).text_color(t[NUMBERS[counts[i]]]));
        else if (counts[i]) el.text_size(size).font_bold().text_color(t[NUMBERS[counts[i]]]).child(String(counts[i]));
      } else {
        const c = tiles[shade];
        el = g.flag[i] ? box().child(this.flag(i, mark, lost && !mine)) : div().size(s).rounded(5);
        if (held?.has(i)) el.bg(c.held);
        else el.bg(c.face).border_b(2).border_color(c.edge);
        if (!done) el.hover(c.lit);
      }
      if (w) el.relative().child(this.leaving(w, i, p.tiles[shade].face, s));
      out.push(el);
    }
    const line = h_flex().h(s).gap(1).children(out), d = this.deal;
    if (!d) return line;
    const ease = { duration: 260, delay: y * 20, easing: "ease-out" };
    return line.id(`deal${d.id}-${y}`).relative().top(d.go ? 0 : -16).opacity(d.go ? 1 : 0).transition("top", ease).transition("opacity", ease);
  }

  // A flag; a new one drops in. After a loss, one with no mine under it is faded.
  flag(i, mark, wrong) {
    const pic = image(art(this.skin.flag)).size(mark), drop = this.drops.get(i);
    if (wrong) return pic.opacity(0.35);
    if (!drop) return pic;
    return div().id(`flag${drop.id}`).relative().size(mark).top(drop.go ? 0 : -12).opacity(drop.go ? 1 : 0)
      .spring("top", { response: 260, damping: 0.42 }).transition("opacity", 90).child(pic);
  }

  // The mine that went off: a flash, two rings and sparks.
  explosion(t, g, side) {
    const b = this.boom, cx = (b.at % g.cols + 0.5) * side, cy = (Math.floor(b.at / g.cols) + 0.5) * side;
    const hot = [t.blocked, t.working, t.ansi3];
    const ring = (k) => {
      const r = b.go ? side * (3.2 + k * 2) : 4, ease = { duration: 520 + k * 160, delay: k * 70, easing: "ease-out" };
      return div().id(`ring${b.id}-${k}`).absolute().left(cx - r).top(cy - r).w(r * 2).h(r * 2).rounded(999).border_2().border_color(hot[k]).opacity(b.go ? 0 : 0.9)
        .transition("left", ease).transition("top", ease).transition("width", ease).transition("height", ease).transition("opacity", ease);
    };
    return [
      div().id(`flash${b.id}`).absolute().left(0).top(0).w(g.cols * side).h(g.rows * side).rounded(8).bg(t.blocked).opacity(b.go ? 0 : 0.45).transition("opacity", 420),
      ring(0), ring(1),
      ...b.sparks.map((s, k) => {
        const ease = { duration: s.ms, easing: "ease-out" };
        return div().id(`spark${b.id}-${k}`).absolute().size(s.size).rounded(4).bg(hot[s.color])
          .left(cx + (b.go ? s.x : 0) - s.size / 2).top(cy + (b.go ? s.y : 0) - s.size / 2).opacity(b.go ? 0 : 1)
          .transition("left", ease).transition("top", ease).transition("opacity", { ...ease, easing: "ease-in" });
      }),
    ];
  }

  // Confetti over the whole panel.
  paper(t) {
    const { id, go, paper } = this.party, colors = [t.ansi1, t.ansi2, t.ansi3, t.ansi4, t.ansi5, t.ansi6];
    return paper.map((c, k) => div().id(`paper${id}-${k}`).absolute().w(c.w).h(c.h).rounded(1).bg(colors[c.color])
      .left(go ? c.to : c.x).top(go ? c.y : -16)
      .transition("top", { duration: c.ms, delay: c.delay, easing: "ease-in" }).transition("left", { duration: c.ms, delay: c.delay, easing: "ease-in-out" }));
  }

  // The closed cells a press on `i` pushes in: itself, or those around an open number.
  pressed(i) {
    const g = this.game;
    if (i == null || over(g) || g.flag[i]) return new Set();
    return new Set(g.open[i] ? neighbours(g, i).filter((c) => !g.open[c] && !g.flag[c]) : [i]);
  }

  letGo(cx) {
    this.down = null;
    if (this.held.size) { this.held = new Set(); cx.notify(); }
  }

  // One set of handlers for the whole board: they work out the cell from the pointer.
  board(t, g, side, p) {
    const at = (e) => {
      const zoom = Number(settings().zoom ?? 1), pos = e.local_position;
      return cellAt(g, side, pos && { x: pos.x / zoom, y: pos.y / zoom });
    };
    const rows = Array.from({ length: g.rows }, (_, y) => this.row(t, g, y, side, p));
    return v_flex().id("mines-board").relative().flex_none().w(side * g.cols).h(side * g.rows).gap(1)
      .when(!over(g), (el) => el.cursor_pointer())
      .on_mouse_down("left", (e, cx) => {
        cx.stop_propagation();
        this.down = at(e);
        this.held = this.pressed(this.down);
        if (this.held.size) cx.notify();
      })
      // Opens on release over the same cell, so sliding off takes a press back.
      .on_mouse_up("left", (e, cx) => {
        const i = at(e), down = this.down;
        this.letGo(cx);
        if (i != null && i === down) this.play(press(this.game, i), i, cx);
      })
      .on_hover((inside, cx) => { if (!inside) this.letGo(cx); })
      .on_mouse_down("right", (e, cx) => {
        cx.stop_propagation();
        const i = at(e);
        if (i != null) this.play(toggleFlag(this.game, i), i, cx);
      })
      .children(rows)
      .when(Boolean(this.boom), (el) => el.children(this.explosion(t, g, side)));
  }

  message(t, g) {
    if (g.status === "won") return [t.ansi2, this.record ? `Cleared in ${clock(g.elapsed)}. Best time!` : `Cleared in ${clock(g.elapsed)}!`];
    if (g.status === "lost") return [t.blocked, this.skin.lost];
    return [t.dim, this.skin.hint];
  }

  render(_cx) {
    const t = theme(), g = this.game, p = this.colors(t), best = this.best();
    const side = cellSize(g, this.size.width - 2 * TRAY - 2, this.size.height - 2 * TRAY - 2);
    const [color, text] = this.message(t, g);
    return v_flex().id("kitty-mines").relative().size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().min_w(0).truncate().font_semibold().child("Minesweeper"))
        .child(div().flex_1())
        .child(this.kittySwitch(t))
        .child(this.button(t, "mines-new", "New game", (cx) => this.restart(cx))))
      .child(v_flex().flex_1().min_h(0).p(12).gap(10)
        .child(this.levels(t))
        .child(this.scoreboard(t, g, p))
        .child(h_flex().flex_none().px(2).gap(8).items_center().text_size(11.5)
          .child(div().flex_1().min_w(0).truncate().text_color(color).when(over(g), (el) => el.font_semibold()).child(text))
          .when(best != null, (el) => el.child(h_flex().id("mines-best").flex_none().gap(4).items_center().text_color(t.muted).tooltip("Best time")
            .child(svg(art("best")).size(13).flex_none()).child(div().font_semibold().child(clock(best))))))
        .child(div().id("mines-room").flex_1().min_h(0).w_full().overflow_y_scroll()
          .on_size_change((s, cx) => {
            const zoom = Number(settings().zoom ?? 1);
            this.size = { width: s.width / zoom, height: s.height / zoom };
            cx.notify();
          })
          .child(h_flex().w_full().flex_none().justify_center()
            .child(div().id("mines-tray").relative().flex_none().p(TRAY).rounded(12).bg(p.tray).border_1().border_color(p.line)
              .left(this.shake).spring("left", { response: 110, damping: 0.16 })
              .child(this.board(t, g, side, p))))))
      .when(Boolean(this.party), (el) => el.children(this.paper(t)));
  }
}
